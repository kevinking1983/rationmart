-- Runs after the other tests. Search measured, and AI words for searches that find nothing (0191, review point 148):
-- Reports > Search quality on planted searches and adds from each source; Customer words through admin_save_word,
-- logged under the admin; the AI's suggestions (Off: nothing; On: a suggestion for each top no-result search with
-- the planted right answer, personal details taken out, once every N days), made as the AI role, which cannot write
-- words; Accept / Edit / Reject through the human path. Everything here is rolled back.
\set ON_ERROR_STOP on
begin;

-- p_n searches of p_query that found p_results, each in its own visit, p_mins_ago minutes ago.
create function pg_temp.sq_search(p_query text, p_n integer, p_results integer default 0, p_section text default 'ten_min', p_prefix text default 'sq')
returns void language sql as $$
  insert into public.analytics_events (session_id, app, event, section, query, results, available, created_at)
  select p_prefix || '-' || md5(p_query) || '-' || g, 'app', 'search', p_section, p_query, p_results, p_results, now() - interval '1 day'
    from generate_series(1, p_n) g;
$$;

create function pg_temp.sq_add(p_session text, p_at timestamptz, p_source jsonb, p_section text default 'ten_min')
returns void language sql as $$
  insert into public.analytics_events (session_id, app, event, section, product_id, quantity, payload, created_at)
  values (p_session, 'web', 'add_to_cart', p_section, (select id from public.products where is_active order by slug limit 1), 1,
          case when p_source is null then null else jsonb_build_object('source', p_source) end, p_at);
$$;

-- 1. The register, the settings, the job's place on "Built, waiting for you"
do $$
begin
  if (select mode from public.ai_features where key = 'search_words') <> 'off' or (select route from public.ai_features where key = 'search_words') <> '{local}' then
    raise exception 'search_words must start Off and run in the database';
  end if;
  if (select every_days || '/' || look_back_days || '/' || top_searches || '/' || min_searches || '/' || min_closeness from public.search_word_settings) <> '7/28/20/3/40' then
    raise exception 'settings defaults wrong';
  end if;
  if not exists (select 1 from core.setup_jobs() where jobname = 'ration-search-words') then
    raise exception 'the job is not on the Built, waiting for you list';
  end if;
  if core.search_word_clean('Call 9876543210 kandi papu') <> 'call kandi papu' or core.search_word_clean('9876543210') is not null
     or core.search_word_clean('me@x.com') is not null then
    raise exception 'personal details not taken out: %', core.search_word_clean('Call 9876543210 kandi papu');
  end if;
end $$;

-- 2. Planted searches and adds, then Reports > Search quality
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_customer uuid := (select id from public.profiles where phone = '919999900001');
  v_t timestamptz := now() - interval '2 hours';
  r jsonb;
begin
  delete from public.analytics_events;
  -- 10 searches: 3 found nothing, 1 found only out-of-stock items.
  insert into public.analytics_events (session_id, app, event, section, query, results, available, created_at) values
    ('sq-visit-a', 'app', 'search', 'ten_min', 'tomoto', 0, 0, v_t),
    ('sq-visit-a', 'app', 'search', 'ten_min', 'tomato', 6, 4, v_t + interval '30 seconds'),        -- typed again (a's first)
    ('sq-visit-b', 'app', 'search', 'ten_min', 'milk', 12, 10, v_t),
    ('sq-visit-b', 'app', 'search', 'ten_min', 'curd', 8, 8, v_t + interval '1 minute'),             -- not typed again: milk was added first
    ('sq-visit-c', 'web', 'search', 'two_day', 'paneer', 3, 0, v_t),
    ('sq-visit-d', 'web', 'search', 'ten_min', 'biyam', 0, 0, v_t),
    ('sq-visit-d', 'web', 'search', 'ten_min', 'rice', 20, 20, v_t + interval '10 minutes'),          -- too late to count as typed again
    ('sq-visit-e', 'app', 'search', 'ten_min', 'zzqx', 0, 0, v_t),
    ('sq-visit-f', 'app', 'search', 'ten_min', 'atta', 9, 9, v_t),
    ('sq-visit-g', 'app', 'search', 'ten_min', 'ghee', 5, 5, v_t),
    -- B2B is kept apart: not in the customer report.
    ('sq-visit-h', 'app', 'search', 'b2b', 'toor dal 30 kg', 0, 0, v_t);
  -- Adds: 3 from search (positions 1, 2 and 7), 2 from Home, 1 from Mira, 1 dish, 1 list, 1 without a source.
  perform pg_temp.sq_add('sq-visit-a', v_t + interval '40 seconds', '{"from": "search", "query": "tomato", "position": 1}');
  perform pg_temp.sq_add('sq-visit-b', v_t + interval '20 seconds', '{"from": "search", "query": "milk", "position": 2}');
  perform pg_temp.sq_add('sq-visit-d', v_t + interval '11 minutes', '{"from": "search", "query": "rice", "position": 7}');
  perform pg_temp.sq_add('sq-visit-x', v_t, '{"from": "home", "place": "deals"}');
  perform pg_temp.sq_add('sq-visit-x', v_t, '{"from": "home", "place": "deals"}');
  perform pg_temp.sq_add('sq-visit-y', v_t, '{"from": "mira"}');
  perform pg_temp.sq_add('sq-visit-y', v_t, '{"from": "dish", "dish": "sambar"}');
  perform pg_temp.sq_add('sq-visit-y', v_t, '{"from": "list", "list": "monthly"}');
  perform pg_temp.sq_add('sq-visit-z', v_t, null);
  perform pg_temp.sq_add('sq-visit-h', v_t, '{"from": "search", "query": "toor dal", "position": 1}', 'b2b');

  -- Customers are refused.
  perform set_config('request.jwt.claim.sub', v_customer::text, true);
  begin
    perform public.admin_search_quality(7);
    raise exception 'a customer read the search report';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;

  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  r := public.admin_search_quality(7);
  if (r->>'searches')::int <> 10 or (r->>'nothing')::int <> 3 or (r->>'nothing_pct')::numeric <> 30.0 or (r->>'out_only')::int <> 1 then
    raise exception 'searches counted wrong: %', r;
  end if;
  if (r->>'typed_again')::int <> 1 or r->'top_again'->0->>'from' <> 'tomoto' or r->'top_again'->0->>'to' <> 'tomato' then
    raise exception 'typed again wrong: %', r;
  end if;
  -- Led to an add: tomato, milk, rice (of 7 that found something).
  if (r->>'led_to_add')::int <> 3 or (r->>'led_to_add_pct')::numeric <> 42.9 then
    raise exception 'searches that led to an add wrong: %', r;
  end if;
  if r->'adds_by_source' <> '{"search": 3, "home": 2, "mira": 1, "dish": 1, "list": 1, "other": 1}'::jsonb or (r->>'adds')::int <> 9 then
    raise exception 'adds by source wrong: %', r->'adds_by_source';
  end if;
  if (select jsonb_object_agg(x->>'position', (x->>'adds')::int) from jsonb_array_elements(r->'adds_by_position') x)
     <> '{"1": 1, "2": 1, "3": 0, "4 to 5": 0, "6 to 10": 1, "11 to 20": 0, "21 and after": 0}'::jsonb then
    raise exception 'adds by position wrong: %', r->'adds_by_position';
  end if;
  if r->'home_places'->0->>'place' <> 'deals' or (r->'home_places'->0->>'adds')::int <> 2 then
    raise exception 'Home places wrong: %', r->'home_places';
  end if;
  if jsonb_array_length(r->'top_nothing') <> 3 then
    raise exception 'top no-result searches wrong: %', r->'top_nothing';
  end if;
  -- The B2B view has only B2B.
  r := public.admin_search_quality(7, null, 'b2b');
  if (r->>'searches')::int <> 1 or (r->>'nothing')::int <> 1 or (r->'adds_by_source'->>'search')::int <> 1 or (r->>'adds')::int <> 1 then
    raise exception 'the B2B view mixes sections: %', r;
  end if;
  begin
    perform public.admin_search_quality(7, null, 'all');
    raise exception 'an unknown section was accepted';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;
end $$;

-- 3. Customer words through the person's function, logged under the admin
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_id uuid;
begin
  perform set_config('request.jwt.claim.sub', (select id from public.profiles where phone = '919999900001')::text, true);
  begin
    perform public.admin_save_word('sq word', 'en', 'rice');
    raise exception 'a customer added a word';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v_id := public.admin_save_word('  Sq   Word ', 'en', ' RICE ');
  if (select term || '|' || means || '|' || lang from public.search_words where id = v_id) <> 'Sq Word|rice|en' then
    raise exception 'word not saved as typed and tidied';
  end if;
  if not exists (select 1 from public.admin_settings_log where setting = 'customer_words' and admin_id = v_admin and after->>'term' = 'Sq Word') then
    raise exception 'the new word is not in the settings log under the admin';
  end if;
  begin
    perform public.admin_save_word('sq word', 'en', 'atta');
    raise exception 'the same word was added twice';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'WORD_EXISTS' then raise; end if;
  end;
  perform public.admin_save_word('Sq Word', 'en', 'atta', false, v_id);
  if (select means from public.search_words where id = v_id) <> 'atta' then
    raise exception 'a word could not be changed';
  end if;
  begin
    perform public.admin_save_word('x', 'en', 'atta');
    raise exception 'a one-letter word was accepted';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;
  delete from public.search_words where id = v_id;
end $$;

-- 4. The AI's suggestions: Off, then On with planted right answers
do $$
declare
  v_tomato text := (select w from public.products p cross join lateral regexp_split_to_table(lower(p.name), '[^a-z]+') w
                     where p.is_active and w = 'tomato' limit 1);
  v_words integer := (select count(*) from public.search_words);
  v_recs integer;
  r jsonb;
begin
  if v_tomato is null then
    raise exception 'the catalogue has no tomato to plant against';
  end if;
  if not exists (select 1 from public.search_words where term = 'kandi pappu' and means = 'toor dal') then
    raise exception 'the customer word kandi pappu is missing';
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
  delete from public.analytics_events;
  delete from public.ai_recommendations where feature = 'search_words';
  -- Planted: a Telugu word typed with a letter missing (right answer: toor dal, Telugu), a misspelt catalogue word
  -- (right answer: tomato), one with a phone number in it, one that is only a phone number, nonsense (no word), one
  -- searched too few times, one already a customer word, and a B2B search (not the customer words' business).
  perform pg_temp.sq_search('kandi papu', 6);
  perform pg_temp.sq_search('tomoto', 5);
  perform pg_temp.sq_search('9876543210 tomatoo', 4);
  perform pg_temp.sq_search('9876543210', 9);
  perform pg_temp.sq_search('zzqxv', 4);
  perform pg_temp.sq_search('kandipapu oil', 2);
  perform pg_temp.sq_search('biyyam', 5);
  perform pg_temp.sq_search('tomoto paste', 8, 0, 'b2b');

  -- Off: nothing is made.
  if public.run_search_words() <> '{"off": true}'::jsonb or exists (select 1 from public.ai_recommendations where feature = 'search_words') then
    raise exception 'the AI made suggestions while Off';
  end if;

  update public.ai_features set mode = 'admins_only' where key = 'search_words';
  r := public.run_search_words();
  if (r->>'made')::int <> 4 then
    raise exception 'expected 4 suggestions: %, %', r, (select jsonb_agg(subject_id) from public.ai_recommendations where feature = 'search_words');
  end if;
  if (select current_user) <> 'postgres' and (select current_user) not like 'supabase%' then
    raise exception 'the AI role was not given back after the job: %', current_user;
  end if;
  -- The planted right answers.
  if (select output->'word' from public.ai_recommendations where feature = 'search_words' and subject_id = 'kandi papu')
     <> '{"term": "kandi papu", "lang": "te", "means": "toor dal", "show_as_name": false}'::jsonb then
    raise exception 'kandi papu: %', (select output from public.ai_recommendations where feature = 'search_words' and subject_id = 'kandi papu');
  end if;
  if (select output->'word'->>'means' from public.ai_recommendations where feature = 'search_words' and subject_id = 'tomoto') <> 'tomato'
     or (select output->'word'->>'means' from public.ai_recommendations where feature = 'search_words' and subject_id = 'tomatoo') <> 'tomato' then
    raise exception 'tomoto: %', (select jsonb_agg(output) from public.ai_recommendations where feature = 'search_words');
  end if;
  if (select output->'word' from public.ai_recommendations where feature = 'search_words' and subject_id = 'zzqxv') <> 'null'::jsonb then
    raise exception 'nonsense got a word: %', (select output from public.ai_recommendations where feature = 'search_words' and subject_id = 'zzqxv');
  end if;
  -- Recorded as the AI's, waiting, with its service and version and why; no personal detail anywhere.
  if exists (select 1 from public.ai_recommendations where feature = 'search_words'
              and (status <> 'pending' or requested_by is not null or service_version <> 'customer_word_v1' or coalesce(output->>'why', '') = ''
                   or (input_summary || output)::text ~ '98765')) then
    raise exception 'suggestion recorded wrong: %', (select jsonb_agg(to_jsonb(x)) from public.ai_recommendations x where feature = 'search_words');
  end if;
  if (select input_summary->>'searches' from public.ai_recommendations where feature = 'search_words' and subject_id = 'kandi papu') <> '6' then
    raise exception 'the search''s count is missing';
  end if;
  if (select count(*) from public.search_words) <> v_words then
    raise exception 'the AI added a word itself';
  end if;

  -- Once every N days: not due again tonight; forced, nothing doubles up.
  v_recs := (select count(*) from public.ai_recommendations where feature = 'search_words');
  if public.run_search_words()->>'due' <> 'false' then
    raise exception 'the job ran again before its N days';
  end if;
  if (public.run_search_words(true)->>'made')::int <> 0 or (select count(*) from public.ai_recommendations where feature = 'search_words') <> v_recs then
    raise exception 'a suggestion waiting was made again';
  end if;
  update public.search_word_runs set ran_at = ran_at - interval '7 days';
  if public.run_search_words()->>'due' <> 'true' then
    raise exception 'the job did not run after N days';
  end if;
end $$;

-- 5. The AI role can only read its inputs and write its suggestions
do $$
begin
  set local role ai_service;
  begin
    insert into public.search_words (term, lang, means) values ('sq ai', 'en', 'rice');
    raise exception 'the AI role wrote a customer word';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.admin_save_word('sq ai', 'en', 'rice');
    raise exception 'the AI role ran the person''s function';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.ai_recommendations set status = 'accepted' where feature = 'search_words';
    raise exception 'the AI role decided its own suggestion';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.ai_search_word_inputs();
  exception when others then
    raise exception 'the AI role cannot read its inputs: %', sqlerrm;
  end;
  -- The AI's own step runs as the AI role and only hands its suggestions back: the planted searches, each cleaned.
  if not exists (select 1 from jsonb_array_elements(public.ai_search_words_make()) x where x->>'query' = 'tomoto' and x->'word'->>'means' = 'tomato')
     or exists (select 1 from jsonb_array_elements(public.ai_search_words_make()) x where x->>'query' ~ '\d{5}') then
    raise exception 'the AI''s suggestions as the AI role: %', public.ai_search_words_make();
  end if;
  -- It cannot write them itself: only the job's own login runs the recorder.
  begin
    perform public.ai_search_word_record('[{"query": "made up"}]', 'x');
    raise exception 'the AI role recorded its own suggestion';
  exception when insufficient_privilege then null;
  end;
  reset role;
  -- Through the API (a request with the AI header but without the AI functions' key) it is refused.
  perform set_config('request.method', 'POST', true);
  perform set_config('request.headers', '{"x-ration-service": "ai"}', true);
  begin
    perform public.ai_search_word_record('[{"query": "made up"}]', 'x');
    raise exception 'a suggestion was recorded through the API without the key';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.method', '', true);
  perform set_config('request.headers', '', true);
  -- Nobody logged in, customers and admins cannot run the job or record suggestions.
  if has_function_privilege('authenticated', 'public.run_search_words(boolean)', 'execute')
     or has_function_privilege('authenticated', 'public.ai_search_word_record(jsonb, text)', 'execute')
     or has_function_privilege('anon', 'public.admin_search_quality(integer, uuid, text)', 'execute') then
    raise exception 'grants too wide';
  end if;
end $$;

-- 6. Accept / Edit / Reject through the human path, logged under the admin
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_kandi uuid := (select id from public.ai_recommendations where feature = 'search_words' and subject_id = 'kandi papu');
  v_tom uuid := (select id from public.ai_recommendations where feature = 'search_words' and subject_id = 'tomoto');
  v_none uuid := (select id from public.ai_recommendations where feature = 'search_words' and subject_id = 'zzqxv');
  v_tom2 uuid := (select id from public.ai_recommendations where feature = 'search_words' and subject_id = 'tomatoo');
  r jsonb;
begin
  perform set_config('request.jwt.claim.sub', (select id from public.profiles where phone = '919999900001')::text, true);
  begin
    perform public.admin_search_word_decide(v_kandi, 'accept');
    raise exception 'a customer accepted a suggestion';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  r := public.admin_search_word_suggestions();
  if jsonb_array_length(r->'waiting') <> 4 or r->>'mode' <> 'admins_only' or r->'last_run' is null then
    raise exception 'suggestions list wrong: %', r;
  end if;

  -- Accept: the word as suggested.
  r := public.admin_search_word_decide(v_kandi, 'accept');
  if r->>'status' <> 'accepted' or not exists (select 1 from public.search_words where term = 'kandi papu' and lang = 'te' and means = 'toor dal') then
    raise exception 'accept did not add the word: %', r;
  end if;
  if (select decided_by from public.ai_recommendations where id = v_kandi) <> v_admin
     or (select applied->>'means' from public.ai_recommendations where id = v_kandi) <> 'toor dal' then
    raise exception 'the decision is not recorded under the admin';
  end if;
  if not exists (select 1 from public.admin_settings_log where setting = 'customer_words' and admin_id = v_admin and after->>'term' = 'kandi papu') then
    raise exception 'the accepted word is not logged under the admin';
  end if;
  begin
    perform public.admin_search_word_decide(v_kandi, 'reject');
    raise exception 'a decided suggestion was decided again';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'INVALID_TRANSITION' then raise; end if;
  end;

  -- Edit: the admin's word.
  r := public.admin_search_word_decide(v_tom, 'edit', '{"lang": "en", "means": "tomato", "show_as_name": false, "term": "tomoto"}');
  if r->>'status' <> 'accepted' then  -- edited to the same word is the AI's word accepted
    raise exception 'an unchanged edit: %', r;
  end if;
  r := public.admin_search_word_decide(v_none, 'edit', '{"lang": "hi", "means": "rice"}');
  if r->>'status' <> 'edited' or not exists (select 1 from public.search_words where term = 'zzqxv' and lang = 'hi' and means = 'rice') then
    raise exception 'edit did not add the admin''s word: %', r;
  end if;

  -- Nothing to accept where the AI found no word.
  update public.ai_recommendations set status = 'pending', decided_by = null, decided_at = null, applied = null where id = v_none;
  delete from public.search_words where term = 'zzqxv';
  begin
    perform public.admin_search_word_decide(v_none, 'accept');
    raise exception 'accepted a suggestion with no word';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'NO_SUGGESTION' then raise; end if;
  end;

  -- Reject: nothing added; not suggested again for 90 days.
  r := public.admin_search_word_decide(v_tom2, 'reject', null, 'a typo of a typo');
  if r->>'status' <> 'rejected' or exists (select 1 from public.search_words where term = 'tomatoo') then
    raise exception 'reject added a word';
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
  perform public.run_search_words(true);
  if (select count(*) from public.ai_recommendations where feature = 'search_words' and subject_id = 'tomatoo') <> 1 then
    raise exception 'a rejected search was suggested again';
  end if;
end $$;

-- 7. The settings: admins only, checked, logged
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
begin
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  if (public.admin_set_search_word_settings('{"every_days": 14}')->>'every_days')::int <> 14 then
    raise exception 'setting not saved';
  end if;
  if not exists (select 1 from public.admin_settings_log where setting = 'search_word_ai' and admin_id = v_admin and after->>'every_days' = '14') then
    raise exception 'the setting change is not logged';
  end if;
  begin
    perform public.admin_set_search_word_settings('{"every_days": 0}');
    raise exception 'every 0 days was accepted';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'INVALID_SETTING' then raise; end if;
  end;
  begin
    perform public.admin_set_search_word_settings('{"mode": "on"}');
    raise exception 'an unknown setting was accepted';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;
end $$;

rollback;
