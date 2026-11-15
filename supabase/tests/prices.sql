-- Real prices and market-price recommendations (0078): price areas from the map, the owner's guard
-- limits (each refused or clamped), the price review file (export and import), grouping, Accept for
-- all through the normal price functions logged under the admin, default-list following on accept,
-- customised stores getting the change to review, the AI role's market rates, and staffing rates
-- learned from order times. Runs after the other tests. Rolled back.
\set ON_ERROR_STOP on
begin;
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_staff uuid := (select id from public.profiles where phone = '919999900098');
  v_customer uuid := (select id from public.profiles where phone = '919999900001');
  v_rc01 uuid := (select id from public.stores where code = 'RC01');
  s1 uuid; s2 uuid; s3 uuid; s4 uuid; sv uuid;
  a uuid; b uuid; c uuid; st uuid;
  v_now bigint; v_mrp bigint; v_price bigint;
  v jsonb; g jsonb; v_rows jsonb;
  v_rec uuid; v_line bigint; v_line2 bigint;
  v_ids bigint[];
  n integer;
  v_order uuid;
  i integer;
begin
  if v_admin is null or v_staff is null or v_rc01 is null then raise exception 'test people missing (run after smoke.sql)'; end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);

  -- 1. Price areas: from the map location, the default (Hyderabad) when no circle holds it.
  if (select price_area from public.stores where id = v_rc01) <> 'hyderabad' then raise exception 'a store outside every area should take the default area'; end if;
  perform public.admin_save_price_area('vizag', '{"name": "Visakhapatnam", "state": "Andhra Pradesh", "dca_centre": "Vijayawada", "lat": 17.6868, "lng": 83.2185, "radius_km": 40}');
  insert into public.stores (name, code, address, kind, lat, lng)
  select 'Price test ' || x, 'PRT0' || x, address, 'dark_store', lat, lng from public.stores, generate_series(1, 4) x where id = v_rc01;
  s1 := (select id from public.stores where code = 'PRT01');
  s2 := (select id from public.stores where code = 'PRT02');
  s3 := (select id from public.stores where code = 'PRT03');
  s4 := (select id from public.stores where code = 'PRT04');
  insert into public.stores (name, code, address, kind, lat, lng) values ('Price test Vizag', 'PRTV1', 'Vizag', 'dark_store', 17.70, 83.25) returning id into sv;
  if (select price_area from public.stores where id = sv) <> 'vizag' then raise exception 'a store inside an area''s circle should take that area'; end if;
  if (select price_area from public.stores where id = s1) <> 'hyderabad' then raise exception 'new store should be in the default area'; end if;
  -- An admin's choice stays when the store moves; clearing it goes back to the map.
  if public.admin_set_store_price_area(s3, 'vizag') <> 'vizag' then raise exception 'admin could not set the area'; end if;
  update public.stores set lat = lat + 0.001 where id = s3;
  if (select price_area from public.stores where id = s3) <> 'vizag' then raise exception 'the admin''s area choice should stay when the store moves'; end if;
  if (public.admin_store_price_area(s3)->>'set_by_admin')::boolean is not true then raise exception 'store area should say an admin chose it'; end if;
  perform public.admin_set_store_price_area(s3, null);
  if (select price_area from public.stores where id = s3) <> 'hyderabad' then raise exception 'clearing the choice should go back to the map location'; end if;
  perform public.admin_set_store_price_area(s3, 'vizag');

  -- Products: a and b on the 10-minute list (offered), c not a staple, st a staple on the list.
  select l.product_id into a from public.active_default_list('dark_store') l join public.products p on p.id = l.product_id
   where l.listed and p.price >= 2000 and p.mrp >= p.price * 1.3 and not public.product_is_staple(p.id) and p.owner_store_id is null order by p.id limit 1;
  select l.product_id into b from public.active_default_list('dark_store') l join public.products p on p.id = l.product_id
   where l.listed and p.price >= 2000 and p.mrp >= p.price * 1.3 and not public.product_is_staple(p.id) and p.id <> a order by p.id limit 1;
  if a is null or b is null then
    -- (the seed has these; make room under MRP if a later seed tightens it)
    raise exception 'no list products with room under MRP';
  end if;
  update public.products set mrp = greatest(mrp, price * 2) where id in (a, b);
  -- The test stores' prices are the list's (they follow it).
  update public.default_list_items set price_override = null where section = 'dark_store' and slot = 'active' and product_id in (a, b);
  if public.price_now(s1, null, a) <> (select price from public.products where id = a) then raise exception 'a following store should have the list price'; end if;

  -- 2. Settings: admins only, checked values.
  begin
    perform public.admin_set_pricing_settings('{"max_step_pct": 80}');
    raise exception 'expected BAD_REQUEST';
  exception when others then if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;
  perform public.admin_set_pricing_settings('{"max_step_pct": 10, "min_days_between": 7, "profit_floor_pct": 8, "clearing_days": 7, "staples_never_surged": true}');
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  begin
    perform public.admin_set_pricing_settings('{"max_step_pct": 20}');
    raise exception 'expected FORBIDDEN';
  exception when others then if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  begin
    perform public.admin_price_suggestions();
    raise exception 'expected FORBIDDEN';
  exception when others then if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);

  -- 3. Guard limits clamp a suggestion.
  v_now := public.price_now(s1, null, a);
  v_mrp := (select mrp from public.products where id = a);
  g := public.price_guard_clamp(s1, null, a, v_now * 2);
  if (g->>'price')::bigint > floor(v_now * 1.10) or (g->>'price')::bigint <= v_now then raise exception 'a raise should be clamped to 10%%: %', g; end if;
  if not (g->'notes') ? 'At most 10% a step' then raise exception 'the step note is missing: %', g; end if;
  g := public.price_guard_clamp(s1, null, a, v_now / 2);
  if (g->>'price')::bigint < ceil(v_now * 0.90) then raise exception 'a cut should be clamped to 10%%: %', g; end if;
  -- Never above MRP (the store priced just under it).
  update public.products set mrp = public.price_now(s1, null, b) + 100 where id = b;
  g := public.price_guard_clamp(s1, null, b, public.price_now(s1, null, b) + 1000);
  if (g->>'price')::bigint > public.price_now(s1, null, b) + 100 or not (g->'notes') ? 'Never above MRP' then raise exception 'a suggestion above MRP should be clamped: %', g; end if;
  update public.products set mrp = greatest(price * 2, v_now * 2) where id = b;
  -- The profit floor: cost 95% of the price, so 8% over cost is above any cut; clearing stock is excepted.
  insert into public.inventory_costs (store_id, product_id, last_unit_cost) values (s1, a, round(v_now * 0.95)::bigint)
  on conflict (store_id, product_id) do update set last_unit_cost = excluded.last_unit_cost;
  g := public.price_guard_clamp(s1, null, a, round(v_now * 0.92)::bigint);
  if (g->>'price')::bigint <> v_now and (g->>'price')::bigint < ceil(round(v_now * 0.95)::bigint * 1.08) then raise exception 'a cut below the profit floor should be held: %', g; end if;
  if not exists (select 1 from jsonb_array_elements_text(g->'notes') x where x like 'Kept at the 8% profit floor%') then raise exception 'the floor note is missing: %', g; end if;
  g := public.price_guard_clamp(s1, null, a, round(v_now * 0.92)::bigint, false, true);
  if (g->>'price')::bigint >= v_now then raise exception 'clearing expiring stock may go below the floor: %', g; end if;
  delete from public.inventory_costs where store_id = s1 and product_id = a;
  -- A staple is never raised for a surge.
  select l.product_id into st from public.active_default_list('dark_store') l where public.product_is_staple(l.product_id) order by l.product_id limit 1;
  if st is null then
    select p.id into st from public.products p where public.product_is_staple(p.id) and p.owner_store_id is null and p.is_active order by p.id limit 1;
    perform public.admin_update_default_list('dark_store', 'active', array[st], 'add');
  end if;
  update public.products set mrp = greatest(mrp, price * 2) where id = st;
  g := public.price_guard_clamp(s1, null, st, public.price_now(s1, null, st) * 105 / 100, true);
  if (g->>'price')::bigint <> public.price_now(s1, null, st) then raise exception 'a staple should not be raised for a surge: %', g; end if;
  g := public.price_guard_clamp(s1, null, a, v_now * 105 / 100, true);
  if (g->>'price')::bigint <= v_now then raise exception 'a non-staple may rise in a surge (up to MRP): %', g; end if;

  -- 4. Import price recommendations: off until the owner switches it on.
  v_rows := jsonb_build_array(
    jsonb_build_object('line', 2, 'target', 'DEFAULT-dark_store', 'product_id', a, 'price', round(v_now * 0.95)::bigint, 'source', 'Survey of Hyderabad kirana shops', 'source_date', current_date),
    jsonb_build_object('line', 3, 'target', 'PRT01', 'product_id', a, 'price', round(v_now * 0.95)::bigint, 'source', 'Survey of Hyderabad kirana shops', 'source_date', current_date),
    jsonb_build_object('line', 4, 'target', 'PRT02', 'product_id', a, 'price', round(v_now * 0.95)::bigint, 'source', 'Survey of Hyderabad kirana shops', 'source_date', current_date),
    jsonb_build_object('line', 5, 'target', 'PRT03', 'product_id', a, 'price', round(v_now * 0.95)::bigint, 'source', 'Survey of Hyderabad kirana shops', 'source_date', current_date),
    jsonb_build_object('line', 6, 'target', 'PRT04', 'product_id', b, 'price', round(public.price_now(s4, null, b) * 1.05)::bigint, 'source', 'Brand site MRP list', 'source_date', current_date),
    jsonb_build_object('line', 7, 'target', 'PRT01', 'product_id', b, 'price', round(public.price_now(s1, null, b) * 0.97)::bigint, 'source', 'Survey', 'source_date', current_date - 1),
    jsonb_build_object('line', 8, 'target', 'NOPE', 'product_id', a, 'price', 1000, 'source', 'x', 'source_date', current_date),
    jsonb_build_object('line', 9, 'target', 'PRT01', 'product_id', a, 'price', 1000, 'source', '', 'source_date', current_date),
    jsonb_build_object('line', 10, 'target', 'PRT01', 'product_id', a, 'price', 1000, 'source', 'x', 'source_date', 'soon'),
    jsonb_build_object('line', 11, 'target', 'PRT01', 'product_id', a, 'price', '', 'source', 'x', 'source_date', current_date));
  begin
    perform public.admin_import_price_recommendations('review.csv', v_rows);
    raise exception 'expected AI_OFF';
  exception when others then if sqlerrm <> 'AI_OFF' then raise; end if;
  end;
  perform public.admin_update_ai_feature('price_review', '{"mode": "admins_only", "owner": "Owner"}');
  v := public.admin_import_price_recommendations('review.csv', v_rows);
  if (v->>'stored')::int <> 6 or (v->>'blank')::int <> 1 or jsonb_array_length(v->'errors') <> 3 then raise exception 'import should store 6, skip 1 blank and report 3 errors: %', v; end if;
  if not (v->'errors') @> '[{"line": 8, "error": "UNKNOWN_STORE"}, {"line": 9, "error": "SOURCE_REQUIRED"}, {"line": 10, "error": "BAD_DATE"}]' then raise exception 'import errors wrong: %', v; end if;
  v_rec := (v->>'recommendation_id')::uuid;
  if (select feature || '/' || status || '/' || requested_by::text from public.ai_recommendations where id = v_rec) <> 'price_review/pending/' || v_admin::text then
    raise exception 'the import should be one pending price_review recommendation by the admin';
  end if;

  -- 5. Grouping: same item, area, current price, suggested price, source and date in one row.
  v := public.admin_price_suggestions();
  select x into g from jsonb_array_elements(v) x where x->>'product_id' = a::text and x->>'price_area' = 'hyderabad';
  if g is null or jsonb_array_length(g->'targets') <> 3 then raise exception 'the default list and PRT01, PRT02 should group: %', g; end if;
  if not exists (select 1 from jsonb_array_elements(v) x where x->>'product_id' = a::text and x->>'price_area' = 'vizag' and jsonb_array_length(x->'targets') = 1) then
    raise exception 'a store in another area should get its own row';
  end if;
  if (select count(*) from jsonb_array_elements(v) x where x->>'product_id' = b::text) <> 2 then raise exception 'different prices for b should be separate rows'; end if;
  -- The price beside the price field: the store's own, else one in the same area.
  if (public.admin_price_suggestion_for(s1, a)->>'for_this_store')::boolean is not true then raise exception 'store suggestion beside the price field missing'; end if;
  if public.admin_price_suggestion_for(s3, b) is not null then raise exception 'no suggestion for b in the vizag area'; end if;
  if (public.admin_price_suggestion_for(s2, b)->>'for_this_store')::boolean is not false then raise exception 'an area suggestion should show for another store'; end if;

  -- 6. Edits beyond the limits are refused; the line stays pending.
  v_line := (select id from public.price_suggestions where recommendation_id = v_rec and store_id = s1 and product_id = a);
  begin
    perform public.admin_decide_price_suggestion(v_line, 'accept', v_now * 2);
    raise exception 'expected PRICE_ABOVE_MRP or PRICE_STEP_TOO_BIG';
  exception when others then if split_part(sqlerrm, ':', 1) not in ('PRICE_STEP_TOO_BIG', 'PRICE_ABOVE_MRP') then raise; end if;
  end;
  begin
    perform public.admin_decide_price_suggestion(v_line, 'accept', v_mrp + 100);
    raise exception 'expected PRICE_ABOVE_MRP';
  exception when others then if sqlerrm <> 'PRICE_ABOVE_MRP' then raise; end if;
  end;
  begin
    perform public.admin_decide_price_suggestion(v_line, 'accept', round(v_now * 0.8)::bigint);
    raise exception 'expected PRICE_STEP_TOO_BIG';
  exception when others then if split_part(sqlerrm, ':', 1) <> 'PRICE_STEP_TOO_BIG' then raise; end if;
  end;
  if (select status from public.price_suggestions where id = v_line) <> 'pending' then raise exception 'a refused accept should leave the line pending'; end if;

  -- 7. Accept for all: the default list first; following stores take it with the list; logged under the admin.
  v_ids := array(select (x::text)::bigint from jsonb_array_elements(g->'ids') x);
  v_price := (g->>'suggested_price')::bigint;
  v := public.admin_decide_price_group(v_ids, 'accept');
  if jsonb_array_length(v->'errors') <> 0 then raise exception 'accept for all failed: %', v; end if;
  if (select coalesce(price_override, (select price from public.products where id = a)) from public.default_list_items where section = 'dark_store' and slot = 'active' and product_id = a) <> v_price then
    raise exception 'the default list should have the accepted price';
  end if;
  if public.price_now(s1, null, a) <> v_price or public.price_now(s2, null, a) <> v_price then raise exception 'following stores should take the list price'; end if;
  if exists (select 1 from public.store_list_customised where store_id in (s1, s2)) then raise exception 'accepting the list price should not customise following stores'; end if;
  if (select count(*) from public.price_suggestions where id = any (v_ids) and status = 'accepted' and decided_by = v_admin) <> 3 then raise exception 'all three lines should be accepted by the admin'; end if;
  if (select decision_note from public.price_suggestions where store_id = s1 and product_id = a and id = any (v_ids)) <> 'Taken with the default list' then
    raise exception 'a following store''s line should be taken with the list';
  end if;
  if not exists (select 1 from public.price_changes where target = 'default_list' and section = 'dark_store' and product_id = a and changed_by = v_admin
                   and price_after = v_price and suggestion_id = any (v_ids)) then
    raise exception 'the list price change should be logged under the admin with the suggestion';
  end if;
  if not exists (select 1 from public.price_changes where target = 'store' and store_id = s1 and product_id = a and with_list and changed_by = v_admin) then
    raise exception 'the following store''s change should be logged as taken with the list';
  end if;

  -- A customised store gets the list change to review (0069), not applied.
  perform public.admin_decide_price_suggestion((select id from public.price_suggestions where recommendation_id = v_rec and store_id = s4 and product_id = b), 'accept');
  if not exists (select 1 from public.store_list_customised where store_id = s4) then raise exception 'its own price should customise PRT04'; end if;
  if not exists (select 1 from public.price_changes where target = 'store' and store_id = s4 and product_id = b and changed_by = v_admin and not with_list and suggestion_id is not null) then
    raise exception 'the store price change should be logged under the admin';
  end if;
  -- (PRT04 is customised now: the list change for a reached it only if it was customised before; check through a second list change.)
  v_now := public.price_now(null, 'dark_store', a);
  perform public.admin_update_ai_feature('price_review', '{"mode": "admins_only"}');
  update public.price_changes set changed_at = changed_at - interval '8 days' where product_id = a and target = 'default_list';
  v := public.admin_import_price_recommendations('review2.csv', jsonb_build_array(
    jsonb_build_object('line', 2, 'target', 'DEFAULT-dark_store', 'product_id', a, 'price', round(v_now * 1.05)::bigint, 'source', 'Survey', 'source_date', current_date)));
  v_line := (select id from public.price_suggestions where recommendation_id = (v->>'recommendation_id')::uuid);
  perform public.admin_decide_price_suggestion(v_line, 'accept');
  if public.price_now(s4, null, a) = public.price_now(null, 'dark_store', a) and public.price_now(s4, null, a) <> v_now then
    raise exception 'a customised store should not take a list price on its own';
  end if;
  if not exists (select 1 from public.pending_list_changes(s4) x where x.product_id = a) then raise exception 'a customised store should get the list price to review'; end if;
  if public.price_now(s1, null, a) <> public.price_now(null, 'dark_store', a) then raise exception 'following stores should take the second list price'; end if;

  -- 8. One change per item per week: the same store and item again is refused (and flagged when suggested).
  v := public.admin_import_price_recommendations('review3.csv', jsonb_build_array(
    jsonb_build_object('line', 2, 'target', 'PRT04', 'product_id', b, 'price', round(public.price_now(s4, null, b) * 1.03)::bigint, 'source', 'Survey', 'source_date', current_date)));
  v_line := (select id from public.price_suggestions where recommendation_id = (v->>'recommendation_id')::uuid);
  if (select wait_until from public.price_suggestions where id = v_line) is null then raise exception 'a suggestion for an item changed this week should say when it can change'; end if;
  begin
    perform public.admin_decide_price_suggestion(v_line, 'accept');
    raise exception 'expected PRICE_CHANGED_RECENTLY';
  exception when others then if split_part(sqlerrm, ':', 1) <> 'PRICE_CHANGED_RECENTLY' then raise; end if;
  end;

  -- 9. The profit floor and staples on accept.
  v_line := (select id from public.price_suggestions where recommendation_id = v_rec and store_id = s1 and product_id = b and status = 'pending');
  insert into public.inventory_costs (store_id, product_id, last_unit_cost) values (s1, b, round(public.price_now(s1, null, b) * 0.95)::bigint)
  on conflict (store_id, product_id) do update set last_unit_cost = excluded.last_unit_cost;
  begin
    perform public.admin_decide_price_suggestion(v_line, 'accept', round(public.price_now(s1, null, b) * 0.97)::bigint);
    raise exception 'expected BELOW_PROFIT_FLOOR';
  exception when others then if split_part(sqlerrm, ':', 1) <> 'BELOW_PROFIT_FLOOR' then raise; end if;
  end;
  begin
    perform public.price_guard_check(s1, null, st, public.price_now(s1, null, st) + 100, true, false);
    raise exception 'expected STAPLE_NOT_SURGED';
  exception when others then if sqlerrm <> 'STAPLE_NOT_SURGED' then raise; end if;
  end;
  -- Edit within the limits: recorded as edited with the person's price.
  v_price := public.price_now(s1, null, b) + 100;
  v := public.admin_decide_price_suggestion(v_line, 'accept', v_price, 'Rounded up');
  if v->>'status' <> 'edited' or public.price_now(s1, null, b) <> v_price then raise exception 'an edit should set the edited price: %', v; end if;
  if (select decided_price from public.price_suggestions where id = v_line) <> v_price then raise exception 'the edited price should be recorded'; end if;
  if not exists (select 1 from public.store_list_customised where store_id = s1) then raise exception 'a store price different from the list customises the store (0069)'; end if;

  -- 10. PRT03 (Vizag) follows the 10-minute list, so it took the list's price with it too; with every
  -- line decided the recommendation is decided, under the admin.
  if (select decision_note from public.price_suggestions where recommendation_id = v_rec and store_id = s3 and product_id = a) <> 'Taken with the default list' then
    raise exception 'a following store in another area still takes its list''s price';
  end if;
  if (select status from public.ai_recommendations where id = v_rec) <> 'edited' or (select decided_by from public.ai_recommendations where id = v_rec) <> v_admin then
    raise exception 'with every line decided the recommendation should be decided by the admin (edited): %', (select status from public.ai_recommendations where id = v_rec);
  end if;
  -- Reject: nothing changes, and it cannot be accepted afterwards.
  update public.price_changes set changed_at = changed_at - interval '8 days' where store_id = s2 and product_id = b;
  v := public.admin_import_price_recommendations('r.csv', jsonb_build_array(
    jsonb_build_object('line', 2, 'target', 'PRT02', 'product_id', b, 'price', round(public.price_now(s2, null, b) * 0.95)::bigint, 'source', 'Survey', 'source_date', current_date)));
  v_line := (select id from public.price_suggestions where recommendation_id = (v->>'recommendation_id')::uuid);
  v_now := public.price_now(s2, null, b);
  perform public.admin_decide_price_suggestion(v_line, 'reject', null, 'Not now');
  if public.price_now(s2, null, b) <> v_now then raise exception 'reject should change nothing'; end if;
  if (select status from public.ai_recommendations where id = (v->>'recommendation_id')::uuid) <> 'rejected' then raise exception 'the rejected recommendation should be rejected'; end if;
  begin
    perform public.admin_decide_price_suggestion(v_line, 'accept');
    raise exception 'expected INVALID_TRANSITION';
  exception when others then if sqlerrm <> 'INVALID_TRANSITION' then raise; end if;
  end;

  -- 11. A newer suggestion replaces a pending older one for the same store and item (both clearly off the
  -- price now, so neither rounds back to it: products differ between seeds).
  v := public.admin_import_price_recommendations('a.csv', jsonb_build_array(
    jsonb_build_object('line', 2, 'target', 'PRT02', 'product_id', b, 'price', round(public.price_now(s2, null, b) * 0.96)::bigint, 'source', 'Survey A', 'source_date', current_date)));
  v_line := (select id from public.price_suggestions where recommendation_id = (v->>'recommendation_id')::uuid);
  v := public.admin_import_price_recommendations('b.csv', jsonb_build_array(
    jsonb_build_object('line', 2, 'target', 'PRT02', 'product_id', b, 'price', round(public.price_now(s2, null, b) * 0.93)::bigint, 'source', 'Survey B', 'source_date', current_date)));
  if (select status from public.price_suggestions where id = v_line) <> 'superseded' then raise exception 'the older suggestion should be replaced'; end if;

  -- 12. The AI role: market rates and price lines only through ai_record_recommendation.
  perform public.admin_update_ai_feature('market_prices', '{"mode": "admins_only", "owner": "Owner"}');
  select p.id into c from public.inventory i join public.products p on p.id = i.product_id
   where i.store_id = s2 and p.brand_id is null and not p.is_basin and p.is_active and p.mrp >= p.price * 1.2 order by p.id limit 1;
  v_price := (select price - 100 from public.products where id = c);
  -- The assistant's context per item (read-only, admins): the guard limits and each item's figures.
  execute 'set local role ai_service';
  v := public.ai_admin_price_context(v_rc01, null, 5);
  execute 'reset role';
  if (v->'guard'->>'max_step_pct')::numeric <> 10 or jsonb_array_length(v->'items') = 0 or not (v->'items'->0 ? 'similar_per_unit') then
    raise exception 'the assistant''s price context is missing figures: %', v;
  end if;
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  execute 'set local role ai_service';
  begin
    perform public.ai_admin_price_context(v_rc01, null, 5);
    raise exception 'expected FORBIDDEN';
  exception when others then if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  execute 'set local role ai_service';
  v := public.ai_market_price_context(s2);
  execute 'reset role';
  if v->'area'->>'state' <> 'Telangana' then raise exception 'market context should carry the area''s state'; end if;
  if exists (select 1 from jsonb_array_elements(v->'items') x join public.products p on p.id = (x->>'product_id')::uuid
              left join public.product_groups pg on pg.id = p.group_id where p.brand_id is not null and coalesce(pg.kind, '') <> 'loose') then
    raise exception 'branded items must not get market-rate prices';
  end if;
  execute 'set local role ai_service';
  v_rec := public.ai_record_recommendation('market_prices', 'price_suggestions', s2::text, '{}'::jsonb,
    jsonb_build_object('price_area', 'hyderabad',
      'quotes', jsonb_build_array(jsonb_build_object('source', 'dca', 'commodity', 'onion', 'place', 'Hyderabad', 'date', current_date, 'price', 4000)),
      'price_lines', case when c is null then '[]'::jsonb else jsonb_build_array(jsonb_build_object('store_id', s2, 'product_id', c, 'price', v_price,
                                                         'source', 'DCA retail price, Hyderabad', 'source_date', current_date)) end),
    null, 'test', 'pending', null, null, null, null, 0, 'rules', '[]'::jsonb);
  begin
    perform public.admin_decide_price_suggestion(1, 'reject');
    raise exception 'expected permission denied';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';
  if not exists (select 1 from public.market_prices where recommendation_id = v_rec and commodity = 'onion' and price = 4000) then raise exception 'the fetched rate should be kept'; end if;
  if c is null or not exists (select 1 from public.price_suggestions where recommendation_id = v_rec and status = 'pending') then raise exception 'the market line should be stored'; end if;
  if jsonb_array_length(public.admin_market_prices('hyderabad')) < 1 then raise exception 'the kept rates should show'; end if;

  -- 13. Staffing: the fixed rates until enough orders are measured, then learned ones.
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  execute 'set local role ai_service';
  v := public.ai_admin_staffing_rates(s2);
  execute 'reset role';
  if (v->>'learned')::boolean or (v->>'packer')::numeric <> 12 or (v->>'rider')::numeric <> 4 then raise exception 'with no orders the fixed 12 / 4 should be in use: %', v; end if;
  perform public.admin_set_staffing_settings('{"min_orders": 5}');
  for i in 1 .. 6 loop
    insert into public.orders (user_id, store_id, address_snapshot, status, payment_method, subtotal, total, created_at, delivered_at)
    values (v_customer, s2, jsonb_build_object('pincode', '500001', 'city', 'Test'), 'delivered', 'cod', 10000, 10000, now() - interval '2 days', now() - interval '2 days' + interval '30 minutes')
    returning id into v_order;
    insert into public.order_events (order_id, status, created_at) values
      (v_order, 'packing', now() - interval '2 days' + interval '2 minutes'), (v_order, 'ready', now() - interval '2 days' + interval '7 minutes'),
      (v_order, 'picked_up', now() - interval '2 days' + interval '10 minutes'), (v_order, 'delivered', now() - interval '2 days' + interval '25 minutes');
  end loop;
  execute 'set local role ai_service';
  v := public.ai_admin_staffing_rates(s2);
  execute 'reset role';
  if not (v->>'learned')::boolean or (v->>'packer')::numeric <> 12 or (v->>'rider')::numeric <> 2 then
    raise exception 'learned rates: 5-minute picks give 12 an hour, 15-minute rides (and back) 2 an hour: %', v;
  end if;

  -- 14. Export: every store and the default list (as Hyderabad), sizes with their product.
  v := public.admin_price_review_export();
  if not exists (select 1 from jsonb_array_elements(v) x where x->>'target' = 'DEFAULT-dark_store' and x->>'price_area' = 'hyderabad' and x->>'product_id' = a::text) then
    raise exception 'the default list should be exported as Hyderabad';
  end if;
  if not exists (select 1 from jsonb_array_elements(v) x where x->>'target' = 'PRTV1' and x->>'price_area' = 'vizag') then raise exception 'each store should be exported with its area'; end if;
end $$;
rollback;
