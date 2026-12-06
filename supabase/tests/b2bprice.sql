-- Automatic B2B prices from authentic sources (0174, build b2bprice): Off by default and frozen while Off; the
-- formula per group (source price per kg + margin %, rounded) for the item's size; never above MRP (capped), never
-- below cost (raised); a move over 30% in one fetch held for a person (accept, reject: the old price stays, or a
-- typed price for that moment; the next fetch checked against the typed price); a source that has not updated
-- leaves the last price (even one a person set); an item whose cost is above MRP always held; every change
-- logged with the rule or the person; the backup line (items with no authentic source); the settings logged; only
-- admins, only the service key for the Edge Function's calls; the job's answers where pg_net is missing (CI).
-- Practice source prices only (no real key, no real fetch). Runs after smoke.sql and the seeds. Rolled back.
\set ON_ERROR_STOP on
begin;
create function pg_temp.ingest(p_quotes jsonb, p_key boolean default true) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  execute 'set local role service_role';
  v := public.b2b_auto_prices_ingest(null, 'hyderabad', p_quotes,
         jsonb_build_array(jsonb_build_object('name', 'Agmarknet mandi price', 'url', 'https://api.data.gov.in/resource/x', 'ok', true, 'quotes', jsonb_array_length(p_quotes))), p_key);
  execute 'reset role';
  return v;
end $$;
-- A practice quote: [source, commodity, days ago, paise per kg].
create function pg_temp.q(p_source text, p_commodity text, p_ago integer, p_price bigint, p_place text default 'Bowenpally') returns jsonb language sql as $$
  select jsonb_build_object('source', p_source, 'commodity', p_commodity, 'place', p_place, 'date', (core.ist_today() - p_ago)::text,
                            'price', p_price, 'source_url', case p_source when 'dca' then 'https://fcainfoweb.nic.in/x' else 'https://api.data.gov.in/resource/x' end)
$$;
create function pg_temp.expect_error(p_sql text, p_code text) returns void language plpgsql as $$
begin
  execute p_sql;
  raise exception 'expected % from %', p_code, p_sql;
exception when others then
  if sqlerrm not like p_code || '%' then raise; end if;
end $$;

do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_staff uuid := (select id from public.profiles where phone = '919999900098');
  v_cat uuid := (select category_id from public.products where owner_store_id is null and is_active and category_id is not null limit 1);
  v_shop uuid;
  tom uuid; oni uuid; pot uuid; sug uuid; dal uuid; rava uuid; ketchup uuid;
  v jsonb;
  v_hold bigint;
  v_log bigint := (select coalesce(max(id), 0) from public.admin_settings_log);
  v_changes bigint := (select coalesce(max(id), 0) from public.price_changes);
  n integer;
begin
  if v_admin is null or v_staff is null or v_cat is null then raise exception 'test people or the catalogue missing (run after smoke.sql and the seeds)'; end if;

  -- 1. Defaults: Off, once a day at 4 pm India time (money build, 0189), 30%; two groups.
  if (select enabled or every_hours <> 24 or at_hour <> 16 or hold_move_pct <> 30 from public.b2b_auto_price_settings) then raise exception 'defaults should be Off, daily at 4 pm, 30%%'; end if;
  if (select margin_pct from public.b2b_price_groups where key = 'vegetables') <> 25 or (select source from public.b2b_price_groups where key = 'staples') <> 'dca' then
    raise exception 'starting groups wrong';
  end if;

  -- A wholesale shop in Hyderabad and its items: five with a government source, two without.
  insert into public.stores (name, code, address, lat, lng, service_radius_m, kind, delivery_mode, order_mode, opens_at, closes_at, gstin)
  values ('Auto Price Wholesale', 'APW1', 'Begum Bazaar, Hyderabad', 17.385, 78.4867, 10000, 'retailer', 'ration', 'review', '00:00', '00:00', '36AAACL1234A1Z5')
  returning id into v_shop;
  if (select price_area from public.stores where id = v_shop) <> 'hyderabad' then raise exception 'the shop should be in Hyderabad''s price area'; end if;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, is_active, images) values
    (v_cat, 'Tomato (Loose)', 'bp-tomato', '1 kg', 8000, 3000, true, array['https://img.test/bp-1.jpg']) returning id into tom;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, is_active, images) values
    (v_cat, 'Onion', 'bp-onion', '1 kg', 3000, 2500, true, array['https://img.test/bp-2.jpg']) returning id into oni;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, is_active, images) values
    (v_cat, 'Potato', 'bp-potato', '1 kg', 6000, 3000, true, array['https://img.test/bp-3.jpg']) returning id into pot;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, is_active, images) values
    (v_cat, 'Sugar', 'bp-sugar', '1 kg', 6000, 4500, true, array['https://img.test/bp-4.jpg']) returning id into sug;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, is_active, images) values
    (v_cat, 'Toor Dal', 'bp-toor', '500 g', 12000, 8000, true, array['https://img.test/bp-5.jpg']) returning id into dal;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, is_active, images) values
    (v_cat, 'Idli Rava', 'bp-rava', '25 kg', 120000, 115000, true, array['https://img.test/bp-6.jpg']) returning id into rava;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, is_active, images) values
    (v_cat, 'Tomato Ketchup', 'bp-ketchup', '500 g', 15000, 14000, true, array['https://img.test/bp-7.jpg']) returning id into ketchup;
  insert into public.inventory (store_id, product_id, quantity, listed)
  select v_shop, x, 0, true from unnest(array[tom, oni, pot, sug, dal, rava, ketchup]) x
  on conflict (store_id, product_id) do update set listed = true, price_override = null;
  insert into public.inventory_costs (store_id, product_id, last_unit_cost) values (v_shop, pot, 2900), (v_shop, tom, 1000)
  on conflict (store_id, product_id) do update set last_unit_cost = excluded.last_unit_cost;

  -- Which items are automatic, which on the backup line.
  if (select count(*) from core.b2b_auto_lines('hyderabad') where store_id = v_shop and product_id in (tom, oni, pot, sug, dal)) <> 5 then
    raise exception 'the five items with a source should be automatic: %', (select jsonb_agg(l) from core.b2b_auto_lines('hyderabad') l where store_id = v_shop);
  end if;
  if exists (select 1 from core.b2b_auto_lines(null) where store_id = v_shop and product_id in (rava, ketchup)) then raise exception 'rava and ketchup have no source'; end if;

  -- 2. Only admins; the Edge Function's calls only with the service key; nothing for anon.
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  perform pg_temp.expect_error('select public.admin_b2b_auto_prices()', 'FORBIDDEN');
  perform pg_temp.expect_error('select public.admin_set_b2b_auto_prices(''{"enabled": true}'')', 'FORBIDDEN');
  perform pg_temp.expect_error('select public.admin_b2b_backup_line()', 'FORBIDDEN');
  if has_function_privilege('authenticated', 'public.b2b_auto_prices_ingest(bigint, text, jsonb, jsonb, boolean)', 'execute')
     or has_function_privilege('anon', 'public.b2b_auto_prices_context()', 'execute')
     or has_function_privilege('anon', 'public.admin_b2b_auto_prices()', 'execute')
     or has_function_privilege('service_role', 'public.run_b2b_auto_prices()', 'execute')
     or not has_function_privilege('service_role', 'public.b2b_auto_prices_ingest(bigint, text, jsonb, jsonb, boolean)', 'execute') then
    raise exception 'grants wrong';
  end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);

  -- 3. Off: the rates are kept, no price changes; the job does nothing.
  if public.run_b2b_auto_prices() <> 'off' then raise exception 'the job should do nothing while Off'; end if;
  v := pg_temp.ingest(jsonb_build_array(pg_temp.q('agmarknet', 'tomato', 9, 2000)));
  if (v->>'rule_on')::boolean or (v->>'quotes')::int <> 1 or (v->>'changed')::int <> 0 then raise exception 'Off should keep rates only: %', v; end if;
  if public.price_now(v_shop, null, tom) <> 3000 then raise exception 'a price changed while Off'; end if;
  if not exists (select 1 from public.market_prices where price_area = 'hyderabad' and commodity = 'tomato' and price_date = core.ist_today() - 9) then raise exception 'rate not kept'; end if;
  -- Bad lines are left out: a future date, an unknown source or commodity, no price.
  v := pg_temp.ingest(jsonb_build_array(pg_temp.q('agmarknet', 'tomato', -2, 2000), pg_temp.q('udaan', 'tomato', 1, 2000), pg_temp.q('agmarknet', 'mango', 1, 2000),
                                        pg_temp.q('agmarknet', 'tomato', 1, 0), jsonb_build_object('source', 'dca', 'commodity', 'sugar', 'date', 'soon', 'price', 100)));
  if (v->>'quotes')::int <> 0 then raise exception 'bad quotes should be left out: %', v; end if;

  -- 4. Settings: checked, logged.
  perform pg_temp.expect_error('select public.admin_set_b2b_auto_prices(''{"every_hours": 0}'')', 'BAD_REQUEST');
  perform pg_temp.expect_error('select public.admin_set_b2b_auto_prices(''{"hold_move_pct": "x"}'')', 'BAD_REQUEST');
  perform pg_temp.expect_error('select public.admin_set_b2b_price_group(''staples'', ''{"commodities": ["sugar", "tomato"]}'')', 'COMMODITY_IN_OTHER_GROUP:tomato');
  perform pg_temp.expect_error('select public.admin_set_b2b_price_group(''staples'', ''{"commodities": ["mango"]}'')', 'UNKNOWN_COMMODITY');
  perform pg_temp.expect_error('select public.admin_set_b2b_price_group(''staples'', ''{"round_to": 7}'')', 'BAD_REQUEST');
  perform pg_temp.expect_error('select public.admin_set_b2b_auto_prices(''{"at_hour": 24}'')', 'BAD_REQUEST');
  -- Every hour (from 4 pm), so the checks of the job below do not depend on the time of day they run at.
  v := public.admin_set_b2b_auto_prices('{"enabled": true, "every_hours": 1}');
  if not (v->>'enabled')::boolean then raise exception 'could not switch On'; end if;
  perform public.admin_set_b2b_price_group('vegetables', '{"margin_pct": 20}');
  perform public.admin_set_b2b_price_group('vegetables', '{"margin_pct": 25}');
  if (select count(*) from public.admin_settings_log where id > v_log and setting = 'b2b_auto_prices' and admin_id = v_admin) <> 1
     or (select count(*) from public.admin_settings_log where id > v_log and setting = 'b2b_price_groups' and admin_id = v_admin and after->>'key' = 'vegetables') <> 2 then
    raise exception 'settings changes should be logged under the admin';
  end if;
  -- On: a reading less than an hour ago is not due yet; one due, but no pg_net or Vault here: the job says so and asks nothing.
  if public.run_b2b_auto_prices() <> 'not due' then raise exception 'a reading within the hour is not due'; end if;
  update public.b2b_price_runs set asked_at = now() - interval '2 hours';
  if public.run_b2b_auto_prices() <> 'not available' then raise exception 'the job should say it cannot start the function here'; end if;
  perform pg_temp.expect_error('select public.admin_b2b_prices_run_now()', 'NOT_AVAILABLE');

  -- 5. The first fetch while On: the formula, MRP capped, cost raised; logged as the rule's.
  v := pg_temp.ingest(jsonb_build_array(
         pg_temp.q('agmarknet', 'tomato', 8, 2000),            -- 2000 x 1.25 = 2500 (from 3000: -16.7%)
         pg_temp.q('agmarknet', 'onion', 8, 2800), pg_temp.q('agmarknet', 'onion', 8, 3200, 'Gudimalkapur'),  -- middle 3000 x 1.25 = 3750 > MRP 3000
         pg_temp.q('agmarknet', 'potato', 8, 1600),            -- 2000 < cost 2900
         pg_temp.q('dca', 'sugar', 8, 4400),                   -- 4400 + 0%
         pg_temp.q('dca', 'tur_dal', 8, 15500)));              -- 15500 a kg, 500 g: 7750, rounded 7800
  if (v->>'quotes')::int <> 6 or not (v->>'rule_on')::boolean then raise exception 'first fetch: %', v; end if;
  if public.price_now(v_shop, null, tom) <> 2500 then raise exception 'tomato should follow the formula: %', public.price_now(v_shop, null, tom); end if;
  if public.price_now(v_shop, null, oni) <> 3000 or (select cap from public.b2b_auto_price_items where store_id = v_shop and product_id = oni) <> 'mrp' then raise exception 'onion should be capped at MRP'; end if;
  if (select formula_price from public.b2b_auto_price_items where store_id = v_shop and product_id = oni) <> 3800 then raise exception 'onion formula: the middle market price, rounded'; end if;
  if public.price_now(v_shop, null, pot) <> 2900 or (select cap from public.b2b_auto_price_items where store_id = v_shop and product_id = pot) <> 'cost' then raise exception 'potato should be raised to cost'; end if;
  if public.price_now(v_shop, null, sug) <> 4400 then raise exception 'sugar: retail + 0%%'; end if;
  if public.price_now(v_shop, null, dal) <> 7800 then raise exception 'dal: per size and rounded: %', public.price_now(v_shop, null, dal); end if;
  if (select count(*) from public.price_changes where id > v_changes and store_id = v_shop and product_id in (tom, oni, pot, sug, dal) and rule = 'b2b_auto_prices' and changed_by is null) <> 5 then
    raise exception 'five changes logged as the rules: %', (select jsonb_agg(jsonb_build_object('p', (select name from public.products where id = c.product_id), 't', c.target, 'b', c.price_before, 'a', c.price_after, 'r', c.rule)) from public.price_changes c where id > v_changes and store_id = v_shop);
  end if;
  if exists (select 1 from public.price_changes where id > v_changes and store_id = v_shop and product_id in (rava, ketchup)) then raise exception 'the backup line is never priced by the rule'; end if;

  -- A person's price on sugar between fetches.
  v := public.admin_b2b_set_price(v_shop, sug, 4600);
  if public.price_now(v_shop, null, sug) <> 4600 or not exists (select 1 from public.price_changes where store_id = v_shop and product_id = sug and changed_by = v_admin and rule is null) then
    raise exception 'a person''s price should be logged under them';
  end if;
  perform pg_temp.expect_error(format('select public.admin_b2b_set_price(%L, %L, 99999)', v_shop, sug), 'PRICE_ABOVE_MRP');
  perform pg_temp.expect_error(format('select public.admin_b2b_set_price(%L, %L, 100)', (select id from public.stores where code = 'RC01'), sug), 'NOT_FOUND');

  -- 6. The second fetch: tomato doubles (held), sugar's source has not updated (the person's price stays).
  v := pg_temp.ingest(jsonb_build_array(pg_temp.q('agmarknet', 'tomato', 7, 4000), pg_temp.q('dca', 'sugar', 8, 4400)));
  if (v->>'held')::int < 1 or (v->>'not_updated')::int < 1 then raise exception 'second fetch: %', v; end if;
  if public.price_now(v_shop, null, tom) <> 2500 then raise exception 'a held move should not change the price'; end if;
  select id into v_hold from public.b2b_price_holds where store_id = v_shop and product_id = tom and status = 'pending';
  if v_hold is null or (select proposed_price <> 5000 or price_before <> 2500 or move_pct <> 100 or reason <> 'move' from public.b2b_price_holds where id = v_hold) then
    raise exception 'the hold: %', (select to_jsonb(h) from public.b2b_price_holds h where id = v_hold);
  end if;
  if public.price_now(v_shop, null, sug) <> 4600 then raise exception 'a source that has not updated keeps the last price'; end if;
  if (select source_date from public.b2b_auto_price_items where store_id = v_shop and product_id = sug) <> core.ist_today() - 8 then raise exception 'the source''s date is kept'; end if;
  -- The same fetch again: no second hold.
  v := pg_temp.ingest(jsonb_build_array(pg_temp.q('agmarknet', 'tomato', 7, 4000)));
  if (select count(*) from public.b2b_price_holds where store_id = v_shop and product_id = tom) <> 1 then raise exception 'the same fetch should not hold again'; end if;

  -- 7. Typing the real price: within cost and MRP; logged under the admin with the hold.
  perform pg_temp.expect_error(format('select public.admin_b2b_price_hold_decide(%s, ''type'', 900)', v_hold), 'BELOW_COST');
  perform pg_temp.expect_error(format('select public.admin_b2b_price_hold_decide(%s, ''type'', 9000)', v_hold), 'PRICE_ABOVE_MRP');
  perform pg_temp.expect_error(format('select public.admin_b2b_price_hold_decide(%s, ''maybe'')', v_hold), 'BAD_REQUEST');
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  perform pg_temp.expect_error(format('select public.admin_b2b_price_hold_decide(%s, ''accept'')', v_hold), 'FORBIDDEN');
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v := public.admin_b2b_price_hold_decide(v_hold, 'type', 3500, 'Bowenpally rate checked by phone');
  if v->>'status' <> 'typed' or public.price_now(v_shop, null, tom) <> 3500 then raise exception 'typed price: %', v; end if;
  if not exists (select 1 from public.price_changes where store_id = v_shop and product_id = tom and changed_by = v_admin and b2b_hold_id = v_hold and price_after = 3500) then
    raise exception 'the typed price should be logged under the admin with the hold';
  end if;
  perform pg_temp.expect_error(format('select public.admin_b2b_price_hold_decide(%s, ''accept'')', v_hold), 'INVALID_TRANSITION');
  -- The same fetch again: the typed price stays (for that moment).
  v := pg_temp.ingest(jsonb_build_array(pg_temp.q('agmarknet', 'tomato', 7, 4000)));
  if public.price_now(v_shop, null, tom) <> 3500 then raise exception 'the typed price should stay until a newer fetch'; end if;
  -- The next fetch carries on, checked against the typed price: 3000 x 1.25 = 3750, +7% from 3500.
  v := pg_temp.ingest(jsonb_build_array(pg_temp.q('agmarknet', 'tomato', 6, 3000)));
  if public.price_now(v_shop, null, tom) <> 3800 or (v->>'changed')::int < 1 then raise exception 'the next fetch should carry on from the typed price: % %', public.price_now(v_shop, null, tom), v; end if;

  -- 8. Reject: the old price stays, also on the same fetch again.
  v := pg_temp.ingest(jsonb_build_array(pg_temp.q('agmarknet', 'tomato', 5, 8000)));   -- 10000, capped at MRP 8000: +110%
  select id into v_hold from public.b2b_price_holds where store_id = v_shop and product_id = tom and status = 'pending';
  if (select proposed_price <> 8000 or cap <> 'mrp' from public.b2b_price_holds where id = v_hold) then raise exception 'held at MRP'; end if;
  v := public.admin_b2b_price_hold_decide(v_hold, 'reject');
  if public.price_now(v_shop, null, tom) <> 3800 then raise exception 'reject keeps the old price'; end if;
  v := pg_temp.ingest(jsonb_build_array(pg_temp.q('agmarknet', 'tomato', 5, 8000)));
  if exists (select 1 from public.b2b_price_holds where store_id = v_shop and product_id = tom and status = 'pending') then raise exception 'a rejected fetch should not be held again'; end if;

  -- 9. A newer fetch replaces a held one; one within the limit is applied and the hold is closed.
  v := pg_temp.ingest(jsonb_build_array(pg_temp.q('agmarknet', 'tomato', 4, 6000)));   -- 7500: held
  v := pg_temp.ingest(jsonb_build_array(pg_temp.q('agmarknet', 'tomato', 3, 7000)));   -- 8000 (MRP): held, the older one superseded
  if (select count(*) from public.b2b_price_holds where store_id = v_shop and product_id = tom and status = 'superseded') <> 1
     or (select proposed_price from public.b2b_price_holds where store_id = v_shop and product_id = tom and status = 'pending') <> 8000 then
    raise exception 'a newer fetch should replace the held one';
  end if;
  v := pg_temp.ingest(jsonb_build_array(pg_temp.q('agmarknet', 'tomato', 2, 3200)));   -- 4000: +5%, applied
  if public.price_now(v_shop, null, tom) <> 4000 or exists (select 1 from public.b2b_price_holds where store_id = v_shop and product_id = tom and status = 'pending') then
    raise exception 'a fetch within the limit should apply and close the hold';
  end if;

  -- 10. Accept: dal jumps over 30% (capped at MRP), accepted at the held price under the admin.
  v := pg_temp.ingest(jsonb_build_array(pg_temp.q('dca', 'tur_dal', 2, 25000)));
  select id into v_hold from public.b2b_price_holds where store_id = v_shop and product_id = dal and status = 'pending';
  if v_hold is null then raise exception 'the dal jump should be held'; end if;
  v := public.admin_b2b_price_hold_decide(v_hold, 'accept');
  if public.price_now(v_shop, null, dal) <> 12000 or not exists (select 1 from public.price_changes where store_id = v_shop and product_id = dal and changed_by = v_admin and b2b_hold_id = v_hold) then
    raise exception 'accept should set the held price under the admin';
  end if;

  -- 11. Cost above MRP: always held, whatever the move.
  update public.inventory_costs set last_unit_cost = 7000 where store_id = v_shop and product_id = pot;
  v := pg_temp.ingest(jsonb_build_array(pg_temp.q('agmarknet', 'potato', 2, 2400)));
  if not exists (select 1 from public.b2b_price_holds where store_id = v_shop and product_id = pot and status = 'pending' and reason = 'cost_above_mrp' and proposed_price = 3000) then
    raise exception 'cost above MRP should be held: %', (select jsonb_agg(h) from public.b2b_price_holds h where product_id = pot);
  end if;
  if public.price_now(v_shop, null, pot) <> 2900 then raise exception 'held: the price stays'; end if;

  -- 12. The Console page, the backup line.
  v := public.admin_b2b_auto_prices();
  if v->>'key' <> 'present' or (select count(*) from jsonb_array_elements(v->'items') x where (x->>'store_id')::uuid = v_shop and (x->>'product_id')::uuid in (tom, oni, pot, sug, dal)) <> 5
     or not exists (select 1 from jsonb_array_elements(v->'holds') x where (x->>'product_id')::uuid = pot and x->>'status' = 'pending')
     or not exists (select 1 from jsonb_array_elements(v->'rates') x where x->>'commodity' = 'tomato' and x->>'source' = 'agmarknet' and (x->>'price_date')::date = core.ist_today() - 2)
     or not exists (select 1 from jsonb_array_elements(v->'changes') x where x->>'rule' = 'b2b_auto_prices') then
    raise exception 'the page: %', left(v::text, 2000);
  end if;
  v := public.admin_b2b_backup_line(null, v_shop);
  if (v->>'total')::int < 2 or jsonb_array_length(v->'items') > 100 then raise exception 'the backup line, 100 at a time: %', v->'total'; end if;
  if (public.admin_b2b_backup_line('Idli Rava', v_shop)->'items'->0->>'product_id')::uuid is distinct from rava then raise exception 'rava is on the backup line'; end if;
  v := public.admin_b2b_backup_line('Tomato', v_shop);
  if not exists (select 1 from jsonb_array_elements(v->'items') x where (x->>'product_id')::uuid = ketchup)
     or exists (select 1 from jsonb_array_elements(v->'items') x where (x->>'product_id')::uuid = tom) then
    raise exception 'the backup line holds ketchup, not the automatic tomato: %', left(v::text, 2000);
  end if;
  -- The key: Missing after a run without it (Present or Missing only).
  v := pg_temp.ingest('[]'::jsonb, false);
  if public.admin_b2b_auto_prices()->>'key' <> 'missing' then raise exception 'the key should show Missing'; end if;

  -- 13. Off again: frozen, only a person changes prices.
  perform public.admin_set_b2b_auto_prices('{"enabled": false}');
  v := pg_temp.ingest(jsonb_build_array(pg_temp.q('agmarknet', 'tomato', 1, 3000), pg_temp.q('dca', 'sugar', 1, 4000)));
  if public.price_now(v_shop, null, tom) <> 4000 or public.price_now(v_shop, null, sug) <> 4600 or (v->>'rule_on')::boolean then raise exception 'Off: frozen'; end if;
  v := public.admin_b2b_price_hold_decide((select id from public.b2b_price_holds where store_id = v_shop and product_id = pot and status = 'pending'), 'reject');
  if v->>'status' <> 'rejected' then raise exception 'a person still decides while Off'; end if;

  -- 14. The job's schedule here (no pg_cron in CI) says what to do.
  if to_regnamespace('cron') is null and public.schedule_b2b_prices_job() not like 'pg_cron is not enabled%' then raise exception 'schedule answer'; end if;
end $$;
rollback;
