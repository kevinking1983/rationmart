-- Runs after reports-next.sql and b2b-bill.sql (whatif build, 0177; review points 131 and 212). Reports > What-if's
-- database side: each assumption's "how sure" (saved, refused, logged, cleared by "Back to the test set's
-- patterns"), the seven new assumptions and their checks, and the values the simulation now reads from Pricing
-- and margins (the 2-day van minimum, each store's carry-bag price, the morning delivery prices with a store's
-- own, the morning items' margin from costs, the bookings running), and the grants. Everything here is rolled back.
\set ON_ERROR_STOP on
begin;
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_staff uuid := (select id from public.profiles where phone = '919999900001');
  v_dark uuid;
  v_godown uuid;
  v_prod uuid;
  v_price bigint;
  v_tax numeric;
  r jsonb;
  v_err text;
  v_rate numeric;
begin
  if v_admin is null or v_staff is null then
    raise exception 'the seed''s admin and staff are needed';
  end if;
  insert into public.stores (name, code, address, lat, lng, service_radius_m, opens_at, closes_at)
  values ('Whatif Dark', 'WIFD', 'Test', 17.44, 78.38, 3000, '06:00', '23:00') returning id into v_dark;
  insert into public.stores (name, code, address, lat, lng, service_radius_m, kind, promised_minutes, opens_at, closes_at)
  values ('Whatif Godown', 'WIFG', 'Test', 17.45, 78.39, 15000, 'godown', 2880, '06:00', '23:00') returning id into v_godown;
  update public.morning_settings set store_ids = array[v_dark] where id;

  -- ============================================================ 1. Who may
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  begin
    perform public.admin_whatif_set_sure('{"fee_sensitivity": {"from": 1, "to": 5}}');
    raise exception 'expected FORBIDDEN';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);

  -- ============================================================ 2. The inputs (point 212)
  r := public.admin_whatif_inputs();
  if jsonb_array_length(r->'assumptions') <> 32 then
    raise exception 'assumptions: %', jsonb_array_length(r->'assumptions');
  end if;
  if exists (select 1 from jsonb_array_elements(r->'assumptions') e where not (e ? 'sure') or e->'sure' <> 'null'::jsonb) then
    raise exception 'every assumption starts taken as exact';
  end if;
  if (select count(*) from jsonb_array_elements(r->'assumptions') e
       where e->>'key' in ('van_nearby_share', 'bag_price_sensitivity', 'morning_households', 'morning_days_per_week', 'morning_value',
                           'morning_booking_mix', 'morning_stop_real')) <> 7 then
    raise exception 'the seven new assumptions';
  end if;
  if (r->'real'->'fees'->'two_day'->>'van_min_order')::bigint <> 29900
     or (r->'real'->'morning'->>'stop_cost')::bigint <> 2000 or (r->'real'->'morning'->>'margin_pct')::numeric <> 25
     or (r->'real'->'morning'->>'free_from_deliveries')::int <> 30 or r->'real'->'morning'->'break_even_override' <> 'null'::jsonb
     or (r->'real'->'morning'->>'unknown_cost_margin_pct')::numeric <> 20 or not (r->'real'->'morning' ? 'bookings') then
    raise exception 'real: %', r->'real';
  end if;
  -- A store's own values (Pricing and margins' overrides) reach the simulation.
  perform public.admin_set_pricing_value('two_day.van_min_order', 24900, v_godown, 'console', null);
  perform public.admin_set_pricing_value('shared.bag_fee', 700, v_dark, 'console', null);
  perform public.admin_set_pricing_value('morning.free_from_deliveries', 14, v_dark, 'console', null);
  r := public.admin_whatif_inputs();
  if (select (e->'fees'->>'van_min_order')::bigint from jsonb_array_elements(r->'stores') e where (e->>'id')::uuid = v_godown) <> 24900
     or (select e->'morning' from jsonb_array_elements(r->'stores') e where (e->>'id')::uuid = v_godown) <> 'null'::jsonb
     or (select e->'fees'->'van_min_order' from jsonb_array_elements(r->'stores') e where (e->>'id')::uuid = v_dark) <> 'null'::jsonb
     or (select (e->>'bag_fee')::bigint from jsonb_array_elements(r->'stores') e where (e->>'id')::uuid = v_dark) <> 700
     or (select (e->>'bag_fee')::bigint from jsonb_array_elements(r->'stores') e where (e->>'id')::uuid = v_godown) <> 500
     or (select (e->'morning'->>'free_from_deliveries')::int from jsonb_array_elements(r->'stores') e where (e->>'id')::uuid = v_dark) <> 14
     or not (select (e->'morning'->>'on')::boolean from jsonb_array_elements(r->'stores') e where (e->>'id')::uuid = v_dark)
     or (r->'real'->'fees'->'two_day'->>'van_min_order')::bigint <> 29900 then
    raise exception 'store values: %', r->'stores';
  end if;
  -- The margin on the morning items from real costs (without GST), as core.morning_break_even works it out.
  if (r->'real'->'morning'->'cost_rate') <> 'null'::jsonb and not exists (select 1 from public.morning_items) then
    raise exception 'no morning items, no cost rate';
  end if;
  select p.id, p.price, coalesce(p.tax_rate, 0) into v_prod, v_price, v_tax from public.products p where p.price > 1000 order by p.name limit 1;
  delete from public.morning_items;
  insert into public.morning_items (product_id, name, sort) select v_prod, 'Milk', 1;
  insert into public.inventory_costs (store_id, product_id, last_unit_cost) values (v_dark, v_prod, v_price / 2)
  on conflict (store_id, product_id) do update set last_unit_cost = excluded.last_unit_cost, updated_at = now();
  v_rate := round((v_price - v_price / 2) * 100.0 / (100 + v_tax) / v_price, 4);
  r := public.admin_whatif_inputs();
  if (r->'real'->'morning'->>'cost_rate')::numeric is distinct from v_rate
     or (r->'real'->'morning'->>'cost_rate')::numeric is distinct from ((core.morning_break_even(null))->>'rate')::numeric then
    raise exception 'cost rate % (expected %, the break-even says %)', r->'real'->'morning'->'cost_rate', v_rate, core.morning_break_even(null);
  end if;

  -- ============================================================ 3. The new assumptions' checks
  r := public.admin_whatif_set_assumptions('{"van_nearby_share": 45, "morning_value": {"low": 9000, "high": 20000}, "morning_booking_mix": {"7": 10, "10": 20, "14": 30, "30": 40}}');
  if (select value from public.whatif_assumptions where key = 'van_nearby_share') <> '45'::jsonb
     or (select source from public.whatif_assumptions where key = 'morning_booking_mix') <> 'owner' then
    raise exception 'new assumptions not saved';
  end if;
  foreach v_err in array array['{"van_nearby_share": 120}', '{"morning_households": 101}', '{"morning_days_per_week": 8}',
                               '{"morning_value": {"low": 20000, "high": 9000}}', '{"morning_booking_mix": {"7": 0, "10": 0, "14": 0, "30": 0}}',
                               '{"morning_booking_mix": {"7": 50, "60": 50}}', '{"bag_price_sensitivity": 150}', '{"morning_stop_real": "a lot"}'] loop
    begin
      perform public.admin_whatif_set_assumptions(v_err::jsonb);
      raise exception 'expected BAD_VALUE for %', v_err;
    exception when others then
      if sqlerrm not like 'BAD_VALUE:%' then raise; end if;
    end;
  end loop;

  -- ============================================================ 4. How sure (point 131)
  r := public.admin_whatif_set_sure('{"fee_sensitivity": {"from": 1, "to": 6}, "customers_per_area": {"from": 70, "to": 150}, "morning_stop_real": {"from": 1500, "to": 3500}}');
  if (select sure from public.whatif_assumptions where key = 'fee_sensitivity') <> '{"from": 1, "to": 6}'::jsonb
     or (select e->'sure' from jsonb_array_elements(r->'assumptions') e where e->>'key' = 'customers_per_area') <> '{"from": 70, "to": 150}'::jsonb then
    raise exception 'how sure not saved: %', r->'assumptions';
  end if;
  -- The range is not the value: its source stays.
  if (select source from public.whatif_assumptions where key = 'fee_sensitivity') <> 'judgement' then
    raise exception 'a range leaves the value''s source as it was';
  end if;
  -- (The log spells an object column out field by field: from, to.)
  if not exists (select 1 from public.admin_settings_log where setting = 'what_if_assumptions' and after->>'key' = 'fee_sensitivity'
                  and (after->>'from')::numeric = 1 and (after->>'to')::numeric = 6) then
    raise exception 'a "how sure" change must be in the settings log';
  end if;
  foreach v_err in array array['{"order_hours": {"from": 1, "to": 2}}', '{"morning_booking_mix": {"from": 80, "to": 120}}',
                               '{"fee_sensitivity": {"from": 6, "to": 1}}', '{"fee_sensitivity": {"from": -1, "to": 1}}',
                               '{"bag_share": {"from": 50, "to": 120}}', '{"morning_days_per_week": {"from": 3, "to": 9}}',
                               '{"basket_ten_min": {"from": 50, "to": 1200}}', '{"fee_sensitivity": {"from": 1}}',
                               '{"fee_sensitivity": {"from": 1, "to": 2, "most": 1}}', '{"fee_sensitivity": [1, 2]}'] loop
    begin
      perform public.admin_whatif_set_sure(v_err::jsonb);
      raise exception 'expected BAD_VALUE for %', v_err;
    exception when others then
      if sqlerrm not like 'BAD_VALUE:%' then raise; end if;
    end;
  end loop;
  begin
    perform public.admin_whatif_set_sure('{"nonsense": {"from": 1, "to": 2}}');
    raise exception 'expected UNKNOWN_VALUE';
  exception when others then
    if sqlerrm <> 'UNKNOWN_VALUE' then raise; end if;
  end;
  begin
    perform public.admin_whatif_set_sure('[1]');
    raise exception 'expected BAD_REQUEST';
  exception when others then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;
  -- Null: taken as exact again.
  perform public.admin_whatif_set_sure('{"morning_stop_real": null}');
  if (select sure from public.whatif_assumptions where key = 'morning_stop_real') is not null then
    raise exception 'null clears how sure';
  end if;
  -- "Back to the test set's patterns": the seeds, taken as exact.
  perform public.admin_whatif_reset_assumptions();
  if exists (select 1 from public.whatif_assumptions where value is distinct from seed or source <> seed_source or sure is not null) then
    raise exception 'back to the test set''s patterns clears how sure';
  end if;

  -- ============================================================ 5. Grants
  if has_function_privilege('anon', 'public.admin_whatif_set_sure(jsonb)', 'execute')
     or not has_function_privilege('authenticated', 'public.admin_whatif_set_sure(jsonb)', 'execute')
     or has_function_privilege('anon', 'public.admin_whatif_inputs()', 'execute')
     or has_function_privilege('anon', 'public.admin_whatif_reset_assumptions()', 'execute')
     or (exists (select 1 from pg_roles where rolname = 'ai_service')
         and (has_function_privilege('ai_service', 'public.admin_whatif_set_sure(jsonb)', 'execute')
              or has_function_privilege('ai_service', 'public.admin_whatif_set_assumptions(jsonb)', 'execute')
              or not has_function_privilege('ai_service', 'public.admin_whatif_inputs()', 'execute'))) then
    raise exception 'grants';
  end if;
  raise notice 'whatif OK';
end $$;
rollback;
