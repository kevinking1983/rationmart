-- One list of AI suggestions waiting for a person (0196, aiwait build; next-level review point 149): Console > AI >
-- Waiting for you lists every pending suggestion a staff member decides on a Console page, by feature, oldest
-- first, each with that page (customer-side ones, served answers, ones decided at once and What-if tries left
-- out); Needs you today has its line in Checks; a suggestion nobody decided within the days in Settings (14) is
-- marked Expired by the nightly job (a fixed rule), with the page's own pending rows of it, kept in the record and
-- counted on the AI scorecard; expired is final. Everything is rolled back.
\set ON_ERROR_STOP on
begin;

create function pg_temp.act(p_sub uuid, p_role text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', case when p_role is null then '' else json_build_object('role', p_role)::text end, true);
  perform set_config('request.jwt.claim.role', coalesce(p_role, ''), true);
  perform set_config('request.jwt.claim.sub', coalesce(p_sub::text, ''), true);
end;
$$;

create function pg_temp.refusal(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'ok';
exception when others then
  return sqlerrm;
end;
$$;

create function pg_temp.rec(p_feature text, p_age interval, p_output jsonb default '{}'::jsonb, p_by uuid default null, p_input jsonb default '{}'::jsonb)
returns uuid language sql as $$
  insert into public.ai_recommendations (feature, subject_type, requested_by, input_summary, output, service_version, status, created_at)
  values (p_feature, 'test', p_by, p_input, p_output, 'aiwait-test', 'pending', now() - p_age) returning id;
$$;

do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_prod uuid := (select id from public.products where is_active order by name limit 1);
  v_cust uuid; v_store uuid;
  r_words uuid; r_words_old uuid; r_login uuid; r_login_old uuid; r_assist uuid; r_assist_plain uuid; r_notify uuid; r_price uuid; r_price_old uuid;
  r_shelf uuid; r_list uuid; r_draft uuid; r_whatif uuid; r_failed uuid;
  v_guide uuid; v_line bigint; v_line_old bigint;
  v jsonb; v_groups jsonb; v_g jsonb; v_hrefs jsonb; v_line_json jsonb;
  n integer;
begin
  if v_admin is null or v_prod is null then
    raise exception 'test people or the catalogue missing (run after smoke.sql and the seeds)';
  end if;
  insert into public.stores (name, code, address, lat, lng, service_radius_m, kind, opens_at, closes_at)
  values ('AI Waiting Store', 'AIW1', 'Market', 23.6, 88.6, 5000, 'dark_store', '00:00', '00:00') returning id into v_store;
  insert into auth.users (phone) values ('919999919601') returning id into v_cust;
  -- Only these suggestions count in this test: the earlier tests' are closed and moved out of the scorecard's 30 days.
  update public.ai_recommendations set status = case when status = 'pending' then 'rejected' else status end,
                                       created_at = least(created_at, now() - interval '400 days');

  -- ============================================================ A. Who may call what
  if has_function_privilege('anon', 'public.admin_ai_waiting()', 'execute')
     or has_function_privilege('anon', 'public.admin_set_ai_waiting_settings(integer)', 'execute')
     or has_function_privilege('anon', 'public.admin_ai_scorecard(integer)', 'execute') then
    raise exception 'anon may call the waiting list, its setting or the scorecard';
  end if;
  if has_function_privilege('authenticated', 'core.expire_ai_suggestions()', 'execute')
     or has_function_privilege('authenticated', 'core.ai_waiting_rows()', 'execute')
     or has_function_privilege('service_role', 'core.expire_ai_suggestions()', 'execute')
     or has_function_privilege('authenticated', 'core.ai_waiting_page(public.ai_recommendations)', 'execute') then
    raise exception 'the cores are callable from outside the database';
  end if;
  perform pg_temp.act(v_cust, 'authenticated');
  if pg_temp.refusal('select public.admin_ai_waiting()') <> 'FORBIDDEN' then raise exception 'a customer reads the waiting list'; end if;
  if pg_temp.refusal('select public.admin_set_ai_waiting_settings(10)') <> 'FORBIDDEN' then raise exception 'a customer changes the days'; end if;
  perform pg_temp.act(null, null);

  -- ============================================================ B. Suggestions of several features
  -- Waiting on a page:
  r_words := pg_temp.rec('search_words', interval '2 days', '{"word": {"term": "biyyam", "lang": "te", "means": "rice"}}', null, '{"query": "biyyam"}');
  r_words_old := pg_temp.rec('search_words', interval '20 days', '{"word": null}', null, '{"query": "kandi"}');
  r_login := pg_temp.rec('login_code_advice', interval '2 hours', '{"kind": "raise", "suggested": 120}', v_admin);
  r_assist := pg_temp.rec('admin_reorder', interval '3 days', '{"kind": "recommendation", "title": "Purchase order for HYD01", "recommendation": {"type": "reorder"}}', v_admin);
  r_notify := pg_temp.rec('notify_suggest', interval '1 day',
    '{"suggestions": [{"kind": "topic", "topic": {"name": "Diwali sweets", "date_from": "2026-10-01", "date_to": "2026-11-01"}, "phrase": "Sweets for Diwali are in."}]}', v_admin);
  r_price := pg_temp.rec('market_prices', interval '5 days', '{}', v_admin);
  r_price_old := pg_temp.rec('price_review', interval '30 days', '{}', v_admin);
  r_shelf := pg_temp.rec('shelf_guide', interval '4 days');
  -- Not waiting for a staff decision on a page:
  r_login_old := pg_temp.rec('login_code_advice', interval '3 days', '{"kind": "raise"}', v_admin);    -- the page shows the last day's only
  r_assist_plain := pg_temp.rec('admin_assistant', interval '1 day', '{"kind": "answer", "reply": "Sales were up"}', v_admin);  -- an answer
  r_list := pg_temp.rec('list_to_cart', interval '1 day', '{"lines": []}', v_cust);                    -- the customer decides
  r_draft := pg_temp.rec('support_reply_draft', interval '30 days', '{"reply": "Sorry"}', v_admin);     -- decided at once on the ticket
  r_whatif := pg_temp.rec('what_if', interval '40 days', '{"weeks": 500}', v_admin);                    -- an estimate
  r_failed := pg_temp.rec('market_prices', interval '30 days', '{}', v_admin);
  update public.ai_recommendations set status = 'failed' where id = r_failed;

  if (select count(*) from public.notify_suggestions where recommendation_id = r_notify and status = 'pending') <> 1 then
    raise exception 'the notifier idea was not split';
  end if;
  insert into public.price_suggestions (recommendation_id, feature, store_id, product_id, price_area, price_now, suggested_price, source, source_date)
  values (r_price, 'market_prices', v_store, v_prod, 'default', 5000, 4800, 'Test source', current_date) returning id into v_line;
  insert into public.price_suggestions (recommendation_id, feature, section, product_id, price_area, price_now, suggested_price, source, source_date)
  values (r_price_old, 'price_review', 'dark_store', v_prod, 'default', 5000, 5200, 'Test file', current_date - 30) returning id into v_line_old;
  insert into public.shelf_guides (store_id, week_start, recommendation_id, basis, orders_counted, weeks)
  values (v_store, date_trunc('week', current_date)::date, r_shelf, 'own', 10, 4) returning id into v_guide;

  -- ============================================================ C. Waiting for you
  perform pg_temp.act(v_admin, 'authenticated');
  v := public.admin_ai_waiting();
  if (v->>'expire_days')::int <> 14 or (v->'settings'->>'expire_days')::int <> 14 then raise exception 'the days start at 14: %', v->'settings'; end if;
  if (v->>'total')::int <> 8 then raise exception 'eight suggestions wait: %', v; end if;
  v_groups := v->'groups';
  if (select array_agg(g->>'feature' order by o) from jsonb_array_elements(v_groups) with ordinality x(g, o))
     <> array['price_review', 'search_words', 'market_prices', 'shelf_guide', 'admin_reorder', 'notify_suggest', 'login_code_advice'] then
    raise exception 'grouped by feature, the oldest waiting first: %', (select jsonb_agg(g->>'feature') from jsonb_array_elements(v_groups) g);
  end if;
  select g into v_g from jsonb_array_elements(v_groups) g where g->>'feature' = 'search_words';
  if (v_g->>'count')::int <> 2 or v_g->'items'->0->>'id' <> r_words_old::text or v_g->'items'->1->>'id' <> r_words::text then
    raise exception 'a feature''s suggestions, oldest first: %', v_g;
  end if;
  if v_g->>'name' <> (select name from public.ai_features where key = 'search_words') then raise exception 'the feature''s name: %', v_g->>'name'; end if;
  if v_g->'items'->1->'about'->>'search' <> 'biyyam' then raise exception 'what it is about: %', v_g->'items'->1; end if;
  if (v_g->'items'->0->>'expires_at')::timestamptz <> (select created_at + interval '14 days' from public.ai_recommendations where id = r_words_old) then
    raise exception 'when it expires: %', v_g->'items'->0;
  end if;
  select jsonb_object_agg(i->>'id', i->>'href') into v_hrefs from jsonb_array_elements(v_groups) g, jsonb_array_elements(g->'items') i;
  if v_hrefs->>r_words::text <> '/rules#word-suggestions'
     or v_hrefs->>r_login::text <> '/reports/login-codes'
     or v_hrefs->>r_assist::text <> '/assistant'
     or v_hrefs->>r_notify::text <> '/notifications?view=add'
     or v_hrefs->>r_price::text <> '/inventory?store=' || v_store || '#prices'
     or v_hrefs->>r_price_old::text <> '/inventory#prices'
     or v_hrefs->>r_shelf::text <> '/ops/shelves?store=' || v_store then
    raise exception 'each opens the page where a person decides it: %', v_hrefs;
  end if;
  for v_g in select i from jsonb_array_elements(v_groups) g, jsonb_array_elements(g->'items') i loop
    if (v_g->>'id')::uuid in (r_login_old, r_assist_plain, r_list, r_draft, r_whatif, r_failed) then
      raise exception 'listed but not waiting for a staff decision on a page: %', v_g;
    end if;
  end loop;
  select i into v_g from jsonb_array_elements(v_groups) g, jsonb_array_elements(g->'items') i where i->>'id' = r_assist::text;
  if v_g->>'asked_by' is distinct from (select full_name from public.profiles where id = v_admin) or v_g->'about'->>'kind' <> 'reorder' then
    raise exception 'the assistant''s suggestion says who asked: %', v_g;
  end if;
  if (select (i->'about'->>'prices')::int from jsonb_array_elements(v_groups) g, jsonb_array_elements(g->'items') i where i->>'id' = r_price::text) <> 1
     or (select (i->'about'->>'ideas')::int from jsonb_array_elements(v_groups) g, jsonb_array_elements(g->'items') i where i->>'id' = r_notify::text) <> 1
     or (select i->'about'->>'store' from jsonb_array_elements(v_groups) g, jsonb_array_elements(g->'items') i where i->>'id' = r_shelf::text) <> 'AIW1' then
    raise exception 'what each is about (prices, ideas, the store)';
  end if;

  -- Decided on its page: off the list.
  update public.shelf_guides set status = 'accepted', decided_by = v_admin, decided_at = now() where id = v_guide;
  if (public.admin_ai_waiting()->>'total')::int <> 7 then raise exception 'a guide decided still waits'; end if;
  update public.shelf_guides set status = 'pending', decided_by = null, decided_at = null where id = v_guide;

  -- ============================================================ D. Needs you today (Checks)
  v_line_json := (select l from jsonb_array_elements(public.admin_needs_you_today(null)->'lines') l where l->>'key' = 'ai_waiting');
  if v_line_json is null or v_line_json->>'group' <> 'checks' or (v_line_json->>'count')::int <> 8 or v_line_json->>'href' <> '/ai/waiting'
     or (v_line_json->>'oldest_at')::timestamptz <> (select created_at from public.ai_recommendations where id = r_price_old) then
    raise exception 'Needs you today''s line: %', v_line_json;
  end if;
  if exists (select 1 from jsonb_array_elements(public.admin_needs_you_today(v_store)->'lines') l where l->>'key' = 'ai_waiting') then
    raise exception 'the line belongs to no store (Checks)';
  end if;

  -- ============================================================ E. The setting
  if pg_temp.refusal('select public.admin_set_ai_waiting_settings(2)') not like 'BAD_DAYS%' then raise exception '2 days is refused'; end if;
  if pg_temp.refusal('select public.admin_set_ai_waiting_settings(91)') not like 'BAD_DAYS%' then raise exception '91 days is refused'; end if;
  if (public.admin_set_ai_waiting_settings(10)->>'expire_days')::int <> 10 then raise exception 'the days are saved'; end if;
  if not exists (select 1 from public.admin_settings_log where setting = 'ai_waiting' and admin_id = v_admin and after->>'expire_days' = '10') then
    raise exception 'the change is not in the settings log';
  end if;
  if (public.admin_ai_waiting()->>'expire_days')::int <> 10 then raise exception 'the list reads the setting'; end if;
  perform public.admin_set_ai_waiting_settings(14);

  -- ============================================================ F. Expired by the nightly job (a fixed rule)
  perform pg_temp.act(null, null);
  perform public.purge_housekeeping();
  -- (An earlier test's nightly run may have expired its own old ones: only this test's are compared.)
  if (select array_agg(id order by id) from public.ai_recommendations where status = 'expired' and service_version = 'aiwait-test')
     <> (select array_agg(x order by x) from unnest(array[r_words_old, r_price_old, r_draft]) x) then
    raise exception 'the ones older than 14 days expire (not What-if, not failed): %',
      (select jsonb_agg(feature) from public.ai_recommendations where status = 'expired' and service_version = 'aiwait-test');
  end if;
  if exists (select 1 from public.ai_recommendations where id in (r_words_old, r_price_old, r_draft)
              and (decided_by is not null or decided_at is null or decision_note <> 'Expired: nobody decided within 14 days')) then
    raise exception 'expired: nobody decided it, with when and why';
  end if;
  if (select status from public.ai_recommendations where id = r_whatif) <> 'pending' then raise exception 'a What-if try does not expire'; end if;
  if (select status from public.ai_recommendations where id = r_failed) <> 'failed' then raise exception 'a failed one stays failed'; end if;
  if (select status from public.price_suggestions where id = v_line_old) <> 'expired' then raise exception 'its price line expires with it'; end if;
  if (select status from public.price_suggestions where id = v_line) <> 'pending' then raise exception 'a newer price line stays'; end if;
  if (select count(*) from public.ai_recommendations where id in (r_words, r_login, r_assist, r_notify, r_price, r_shelf, r_list) and status = 'pending') <> 7 then
    raise exception 'the newer ones stay pending';
  end if;
  -- The notifier's idea and the shelf guide expire with their suggestion.
  update public.ai_recommendations set created_at = now() - interval '15 days' where id in (r_notify, r_shelf);
  if core.expire_ai_suggestions() <> 2 then raise exception 'two more expire'; end if;
  if (select status from public.notify_suggestions where recommendation_id = r_notify) <> 'expired'
     or (select status from public.shelf_guides where id = v_guide) <> 'expired' then
    raise exception 'the page''s own rows expire with the suggestion';
  end if;
  if core.expire_ai_suggestions() <> 0 then raise exception 'nothing more to expire'; end if;

  perform pg_temp.act(v_admin, 'authenticated');
  v := public.admin_ai_waiting();
  if (v->>'total')::int <> 4 or exists (select 1 from jsonb_array_elements(v->'groups') g where g->>'feature' in ('price_review', 'notify_suggest', 'shelf_guide')) then
    raise exception 'expired ones leave the list: %', v;
  end if;
  -- Expired is final: nobody can decide it any more.
  if pg_temp.refusal(format('select public.ai_decide(%L, %L)', r_words_old, 'accepted')) not like 'INVALID_TRANSITION%' then
    raise exception 'an expired suggestion was decided';
  end if;

  -- ============================================================ G. The AI scorecard counts them
  if (select x.expired from public.admin_ai_scorecard(30) x where x.feature = 'search_words') <> 0.5 then
    raise exception 'search words: 1 of 2 expired: %', (select jsonb_agg(to_jsonb(x)) from public.admin_ai_scorecard(30) x);
  end if;
  if (select x.decided from public.admin_ai_scorecard(30) x where x.feature = 'search_words') <> 0 then
    raise exception 'expired is not decided';
  end if;
  if (select x.expired from public.admin_ai_scorecard(30) x where x.feature = 'list_to_cart') <> 0 then
    raise exception 'none of the list''s expired';
  end if;
  perform pg_temp.act(null, null);
end $$;

rollback;
