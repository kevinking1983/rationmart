-- Runs after the other tests (0102). The rules that still counted world-time days count India days.
-- The database's own day is world time (UTC): at 23:30 India time it is the same day there, at 00:30
-- India time it is still yesterday. now() cannot be moved inside a test, so each case sets the
-- session's own day (its time zone) to what world time shows at that India time; India's day
-- (core.ist_today()) stays the real one. Every rule must follow India's day in both cases:
-- A. Freshness: "fresh until" on the product page, the packer's pick list (a batch expiring today
--    breaks a 1-day promise), order lines take the batch that keeps the promise first and record a
--    breach when only the other is left (the stock trigger).
-- B. The basin's best-before date on the product page: a batch that expired yesterday is not shown.
-- C. Items to count first: "expiring" is within 7 days of India's date.
-- D. Batch labels: a delivery without a batch code is "Received <India date>".
-- E. The current FSSAI number and GSTIN on the company pages: the new ones from India's midnight.
-- F. Rider slot limits (the same answer whatever the day).
-- G. The monthly AI budget counts India months: a cost at 23:30 India time on the last day of last
--    month is not this month's, one at 00:30 on the 1st is (in world time both are last month's).
-- Everything rolled back.
\set ON_ERROR_STOP on
begin;
-- pricing build (0141): the stores keep the fees these tests were written for (Pricing and margins overrides).
select core.pricing_keep_store_fees(id) from public.stores where kind in ('dark_store', 'godown');
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_rider uuid := (select id from public.profiles where phone = '919999900012');
  v_addr uuid := (select id from public.addresses where user_id = (select id from public.profiles where phone = '919999900001') order by created_at limit 1);
  v_milk_cat uuid := (select id from public.categories where slug = 'dairy-bread-eggs-milk');
  v_dal_cat uuid := (select category_id from public.products where slug = 'toor-dal');
  v_entity uuid := (select legal_entity_id from core.brands where code = 'RATION');
  v_window uuid := (select id from public.delivery_slot_windows where start_time = '09:00' and end_time = '13:00' order by id limit 1);
  v_store uuid;
  v_case text;
  v_today date;
  v_mins integer;
  v_fresh uuid;
  v_kg uuid;
  v_half uuid;
  v_s7 uuid;
  v_s8 uuid;
  v_a uuid;
  v_b uuid;
  v_o1 uuid;
  v_o2 uuid;
  v_r jsonb;
  v_month timestamptz;
  v_ok boolean;
  l record;
begin
  select s.id into v_store from public.find_serving_store((select lat from public.addresses where id = v_addr), (select lng from public.addresses where id = v_addr)) s;
  if v_admin is null or v_user is null or v_rider is null or v_addr is null or v_store is null or v_milk_cat is null or v_dal_cat is null
     or v_entity is null or v_window is null then
    raise exception 'test data missing (run after smoke.sql)';
  end if;
  if (select kind from public.stores where id = v_store) not in ('dark_store', 'godown') then
    raise exception 'the test needs a dark store or godown (freshness promise)';
  end if;
  v_today := core.ist_today();

  -- E's registrations: last year's FSSAI number and GSTIN ended yesterday, the new ones start today (India).
  insert into core.registrations (legal_entity_id, kind, number, state_code, valid_from, valid_to) values
    (v_entity, 'fssai', 'IST-FSSAI-OLD', null, v_today - 365, v_today - 1),
    (v_entity, 'fssai', 'IST-FSSAI-NEW', null, v_today, null),
    (v_entity, 'gstin', 'IST-GSTIN-OLD', (select state_code from core.legal_entities where id = v_entity), v_today - 365, v_today - 1),
    (v_entity, 'gstin', 'IST-GSTIN-NEW', (select state_code from core.legal_entities where id = v_entity), v_today, null);

  foreach v_case in array array['23:30', '00:30'] loop
    -- The session's day as world time has it at this India time.
    if v_case = '23:30' then
      perform set_config('timezone', 'Asia/Kolkata', true);
    else
      -- An offset that puts the session's clock at 23:30 yesterday while India is today.
      -- (India is 330 minutes ahead of world time; v_mins is India's minutes since midnight.)
      v_mins := 330 - 30 - extract(epoch from (now() at time zone 'Asia/Kolkata')::time)::int / 60;
      -- Postgres takes offsets up to 15:59 only: late in India's evening the exact offset is out of range, so
      -- the nearest allowed one is used; from about 21:29 India time no offset gives yesterday, and this case
      -- is skipped (the 23:30 case above still ran).
      v_mins := greatest(least(v_mins, 959), -959);
      execute format('set local time zone interval %L hour to minute',
                     case when v_mins < 0 then '-' else '+' end || (abs(v_mins) / 60) || ':' || lpad((abs(v_mins) % 60)::text, 2, '0'));
      if current_date <> v_today - 1 then
        raise notice '00:30 skipped: no allowed time zone offset puts the session on yesterday at this hour';
        continue;
      end if;
    end if;
    if current_date <> (case v_case when '23:30' then v_today else v_today - 1 end) or core.ist_today() <> v_today then
      raise exception '%: the session''s day should be % (India %), is %', v_case, case v_case when '23:30' then v_today else v_today - 1 end, v_today, current_date;
    end if;
    perform set_config('request.jwt.claim.sub', v_admin::text, true);

    -- A. Freshness: milk promises 1 day. Batch A expires today (India): it breaks the promise. Batch B
    --    expires tomorrow: it keeps it. --------------------------------------------------------------
    insert into public.products (category_id, name, slug, unit_label, mrp, price)
    values (v_milk_cat, 'IST Test Milk ' || v_case, 'ist-test-milk-' || replace(v_case, ':', ''), '500 ml', 3000, 2800) returning id into v_fresh;
    update public.inventory set listed = true where store_id = v_store and product_id = v_fresh;
    if public.product_freshness_days(v_fresh) <> 1 then raise exception '%: the test milk should promise 1 day', v_case; end if;
    perform public.staff_record_stock(v_store, v_fresh, 'intake', 1, null, 'BILL-IST-A', 2000, false, 'IST-A', v_today, true);
    perform public.staff_record_stock(v_store, v_fresh, 'intake', 1, null, 'BILL-IST-B', 2000, false, 'IST-B', v_today + 1, true);
    v_a := (select id from public.stock_batches where store_id = v_store and product_id = v_fresh and batch_code = 'IST-A');
    v_b := (select id from public.stock_batches where store_id = v_store and product_id = v_fresh and batch_code = 'IST-B');
    v_r := public.product_freshness(v_store, v_fresh);
    if (v_r->>'days')::int <> 1 or (v_r->>'fresh_until')::date is distinct from v_today + 1 then
      raise exception '%: fresh until should be tomorrow (India), not today: %', v_case, v_r;
    end if;
    v_o1 := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_fresh, 'quantity', 1)), 'cod')->>'order_id')::uuid;
    v_r := (select x->'batches' from jsonb_array_elements(public.packer_pick_list(v_o1)->'lines') x where x->>'product_id' = v_fresh::text);
    if jsonb_array_length(v_r) <> 2 or v_r->0->>'batch_id' <> v_b::text or (v_r->0->>'breaks_freshness')::boolean
       or v_r->1->>'batch_id' <> v_a::text or not (v_r->1->>'breaks_freshness')::boolean then
      raise exception '%: the pick list should offer B first and mark A (expires today) as breaking the promise: %', v_case, v_r;
    end if;
    perform public.advance_order(v_o1, 'delivered', v_admin, null);
    if (select quantity_left from public.stock_batches where id = v_b) <> 0 or (select quantity_left from public.stock_batches where id = v_a) <> 1 then
      raise exception '%: the order should have taken B, not A (A left %, B left %)', v_case,
        (select quantity_left from public.stock_batches where id = v_a), (select quantity_left from public.stock_batches where id = v_b);
    end if;
    if exists (select 1 from public.freshness_breaches where product_id = v_fresh) then
      raise exception '%: no breach when the order kept the promise', v_case;
    end if;
    v_o2 := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_fresh, 'quantity', 1)), 'cod')->>'order_id')::uuid;
    perform public.advance_order(v_o2, 'delivered', v_admin, null);
    if not exists (select 1 from public.freshness_breaches where batch_id = v_a and promised_days = 1 and reference = (select order_number from public.orders where id = v_o2)) then
      raise exception '%: taking A (expires today) for an order is a breach', v_case;
    end if;
    raise notice '% A. freshness OK', v_case;

    -- B. The basin's best-before: a batch that expired yesterday (India) is not shown, today's is. ----
    insert into public.products (category_id, name, slug, unit_label, mrp, price)
    values (v_dal_cat, 'IST Test Moong (Loose)', 'ist-test-moong-500g-' || replace(v_case, ':', ''), '500 g', 6500, 6000) returning id into v_half;
    insert into public.products (category_id, name, slug, unit_label, mrp, price)
    values (v_dal_cat, 'IST Test Moong (Loose)', 'ist-test-moong-1kg-' || replace(v_case, ':', ''), '1 kg', 12000, 11000) returning id into v_kg;
    update public.inventory set listed = true where store_id = v_store and product_id in (v_half, v_kg);
    perform public.staff_record_stock(v_store, v_kg, 'intake', 1, null, 'BILL-IST-Y', 9000, false, 'IST-YESTERDAY', v_today - 1, true);
    perform public.staff_record_stock(v_store, v_kg, 'intake', 1, null, 'BILL-IST-T', 9000, false, 'IST-TODAY', v_today, true);
    perform public.staff_record_stock(v_store, v_half, 'intake', 2, null, 'BILL-IST-H', 5000, false, null, null, true);
    perform public.admin_size_make_loose('IST Test Moong ' || v_case, array[v_half, v_kg], 'dals');
    v_r := public.product_details(v_store, v_kg);
    if v_r->>'kind' <> 'loose' or (v_r->>'basin_best_before')::date is distinct from v_today then
      raise exception '%: the basin''s best-before should be today (India), not yesterday: %', v_case, v_r;
    end if;
    raise notice '% B. basin best-before OK', v_case;

    -- C and D. Items to count first, and batch labels: S7 expires in 7 days (India), S8 in 8. S7 came
    --    without a batch code: its label is today's India date. ----------------------------------------
    insert into public.products (category_id, name, slug, unit_label, mrp, price)
    values (v_dal_cat, 'IST Test Rajma 7', 'ist-test-rajma-7-' || replace(v_case, ':', ''), '1 kg', 15000, 14000) returning id into v_s7;
    insert into public.products (category_id, name, slug, unit_label, mrp, price)
    values (v_dal_cat, 'IST Test Rajma 8', 'ist-test-rajma-8-' || replace(v_case, ':', ''), '1 kg', 15000, 14000) returning id into v_s8;
    perform public.staff_record_stock(v_store, v_s7, 'intake', 5, null, 'BILL-IST-7', 12000, false, null, v_today + 7, true);
    perform public.staff_record_stock(v_store, v_s8, 'intake', 4, null, 'BILL-IST-8', 12000, false, 'IST-8', v_today + 8, true);
    v_ok := false;
    for l in select * from public.stock_check_priorities(v_store, 500) loop
      if l.product_id = v_s7 then
        if l.expiring <> 5 then raise exception '%: S7 expires within 7 days (India): %', v_case, to_jsonb(l); end if;
        v_ok := true;
      elsif l.product_id = v_s8 and l.expiring <> 0 then
        raise exception '%: S8 expires in 8 days, not within 7: %', v_case, to_jsonb(l);
      end if;
    end loop;
    if not v_ok then raise exception '%: S7 should be on the list to count', v_case; end if;
    raise notice '% C. stock check priorities OK', v_case;
    if (select batch_code from public.stock_batches where store_id = v_store and product_id = v_s7) is distinct from 'Received ' || to_char(v_today, 'YYYY-MM-DD') then
      raise exception '%: the batch label should carry India''s date %: %', v_case, v_today,
        (select batch_code from public.stock_batches where store_id = v_store and product_id = v_s7);
    end if;
    raise notice '% D. batch label OK', v_case;

    -- E. The company pages show the registrations valid on India's date. -----------------------------
    v_r := public.company_details('RATION');
    if v_r->>'fssai' is distinct from 'IST-FSSAI-NEW' or v_r->>'gstin' is distinct from 'IST-GSTIN-NEW' then
      raise exception '%: the new FSSAI number and GSTIN start today (India): %', v_case, v_r;
    end if;
    raise notice '% E. company details OK', v_case;

    -- F. Rider slot limits: a 4-hour slot on a bike. ----------------------------------------------------
    select to_jsonb(x) into v_r from core.rider_slot_limits(v_rider, v_window) x;
    if v_r->>'vehicle_type' <> 'bike' or (v_r->>'max_kg')::numeric <> core.vehicle_max_kg('bike')
       or (v_r->>'max_drops')::int <> core.vehicle_drops('bike', 4) then
      raise exception '%: rider slot limits wrong: %', v_case, v_r;
    end if;
    raise notice '% F. rider slot limits OK', v_case;
  end loop;

  -- G. The monthly AI budget: India months, in world time (the database's own) ------------------------
  perform set_config('timezone', 'UTC', true);
  perform set_config('request.jwt.claim.sub', '', true);
  v_month := core.ist_day_start(date_trunc('month', v_today)::date);
  if (v_month - interval '30 minutes') at time zone 'UTC' >= date_trunc('month', v_month at time zone 'UTC') + interval '1 month'
     or ((v_month + interval '30 minutes') at time zone 'UTC')::date <> ((v_month - interval '30 minutes') at time zone 'UTC')::date then
    raise exception 'G: in world time, 23:30 and 00:30 India time around the 1st are both on the last day of last month';
  end if;
  update public.ai_features set mode = 'on', monthly_budget_usd = 10 where key = 'smart_search';
  insert into public.ai_recommendations (feature, requested_by, status, cost_usd, created_at)
  values ('smart_search', v_admin, 'rejected', 10, v_month - interval '30 minutes');
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  perform public.ai_begin_checks('smart_search');  -- last month's cost (23:30 India time) does not count
  perform set_config('request.jwt.claim.sub', '', true);
  insert into public.ai_recommendations (feature, requested_by, status, cost_usd, created_at)
  values ('smart_search', v_admin, 'rejected', 10, v_month + interval '30 minutes');
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform public.ai_begin_checks('smart_search');
    raise exception 'G: a cost at 00:30 India time on the 1st is this month''s: the budget is used up';
  exception when others then
    if sqlerrm <> 'AI_BUDGET_REACHED' then raise; end if;
  end;
  raise notice 'G. monthly AI budget OK';
end $$;
rollback;
