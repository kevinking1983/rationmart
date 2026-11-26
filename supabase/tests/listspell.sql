-- Runs after the other tests (0104). Shopping lists read misspellings and everyday Indian words by
-- fixed rules, against the seed catalogue at RC01:
-- A. The corrector: the owner's examples are corrected; short words, brand names, words already right
--    and words with two equally close corrections are not; the customer words steer it.
-- B. The list matcher: each example line finds the right product without AI, says when a word was
--    corrected, and reads quantities and units as before.
-- C. The new helpers are not callable from the apps.
-- Everything here is rolled back.
\set ON_ERROR_STOP on
begin;

-- A. The corrector
do $$
declare
  v_store uuid := (select id from public.stores where code = 'RC01');
  v_in text[] := array['gralic -', 'lady fingrs', 'breaad', 'mlik', 'bron bread', 'cheese slicces', 'gheee', 'snflower oil', 'waer',
                       'toomato', 'red chilil powder', 'btiter gourd', 'cottage chese', 'kandhi pappu'];
  v_want text[] := array['garlic -', 'lady fingers', 'bread', 'milk', 'brown bread', 'cheese slices', 'ghee', 'sunflower oil', 'water',
                         'tomato', 'red chilli powder', 'bitter gourd', 'cottage cheese', 'kandi pappu'];
  -- Not changed: shorter than 4 letters, brand names (right or misspelt), words RATION knows
  -- (product, shelf, customer and description words, plurals), and "brad" (bread and urad are as close).
  v_same text[] := array['ghe', 'dal', 'rai', 'tel', 'amul', 'haldiram''s', 'britannia', 'britania', 'aashirwad', 'tata sampann',
                         'garlic', 'coriander leaves', 'tomatoes', 'cumin', 'imli', 'jeera', 'hari mirch', 'bhindi', 'brad', '2 milk'];
  v_got text[];
  i integer;
begin
  if public.spelling_distance('gralic', 'garlic') <> 1 or public.spelling_distance('mlik', 'milk') <> 1
     or public.spelling_distance('kitten', 'sitting') <> 3 or public.spelling_distance('snflower', 'sunflower') <> 1
     or public.spelling_distance('ghee', 'ghee') <> 0 then
    raise exception 'spelling_distance wrong';
  end if;

  v_got := public.spelling_fix(v_store, v_in);
  for i in 1 .. array_length(v_in, 1) loop
    if v_got[i] is distinct from v_want[i] then
      raise exception 'A: "%" corrected to "%", expected "%"', v_in[i], v_got[i], v_want[i];
    end if;
  end loop;

  v_got := public.spelling_fix(v_store, v_same);
  for i in 1 .. array_length(v_same, 1) loop
    if v_got[i] is not null then
      raise exception 'A: "%" should stay as written, got "%"', v_same[i], v_got[i];
    end if;
  end loop;
  if public.spelling_fix(v_store, '{}'::text[]) <> '{}'::text[] or (public.spelling_fix(v_store, array[null::text]))[1] is not null then
    raise exception 'A: empty input wrong';
  end if;

  -- The customer words steer it: without the words that make "water" a customer word, "waer" is as
  -- close to wafer as to water, so it stays; a new customer word is used straight away.
  delete from public.search_words where lower(term || ' ' || means) ~ '\mwater\M';
  if (public.spelling_fix(v_store, array['waer']))[1] is not null then
    raise exception 'A: "waer" corrected although water and wafer are as close';
  end if;
  insert into public.search_words (term, lang, means) values ('kanda', 'hi', 'onion') on conflict do nothing;
  if (public.spelling_fix(v_store, array['kandaa']))[1] is distinct from 'kanda' then
    raise exception 'A: a new customer word not used: %', (public.spelling_fix(v_store, array['kandaa']))[1];
  end if;
end;
$$;
rollback;

-- B. The list matcher
begin;
do $$
declare
  v_store uuid := (select id from public.stores where code = 'RC01');
  -- line, a word the first product's name has, "Showing results for" (null: none)
  v_cases text[][] := array[
    array['Gralic - 10 kgs', 'garlic', 'Garlic'], array['lady fingrs - 2 kg', 'lady finger', 'Lady fingers'],
    array['breaad 4', 'bread', 'Bread'], array['mlik 1ltr', 'milk', 'Milk'], array['Bron bread', 'brown bread', 'Brown bread'],
    array['cheese slicces', 'cheese slices', 'Cheese slices'], array['gheee', 'ghee', 'Ghee'],
    array['Snflower oil 2ltr', 'sunflower oil', 'Sunflower oil'], array['waer 2 pkt', 'water', 'Water'],
    array['coriander leaves 500gms', 'coriander', null], array['imli 2 pkt', 'tamarind', null], array['Cumin', 'cumin', null],
    array['jeera', 'cumin', null], array['haldi', 'turmeric', null], array['dhania', 'coriander', null], array['pyaz', 'onion', null],
    array['aloo', 'potato', null], array['bhindi', 'lady finger', null], array['lauki', 'bottle gourd', null], array['palak', 'spinach', null],
    array['methi', 'fenugreek', null], array['rai', 'mustard', null], array['elaichi', 'cardamom', null], array['kaju', 'cashew', null],
    array['badam', 'almond', null], array['kishmish', 'raisin', null], array['besan', 'besan', null], array['maida', 'maida', null],
    array['sooji', 'sooji', null], array['rava', 'sooji', null], array['poha', 'poha', null], array['chana', 'chana', null],
    array['rajma', 'rajma', null], array['moong', 'moong', null], array['masoor', 'masoor', null], array['urad', 'urad', null],
    array['toor', 'toor', null], array['arhar', 'toor dal', null], array['gud', 'jaggery', null], array['chawal', 'rice', null],
    array['atta', 'atta', null], array['dahi', 'curd', null], array['makhan', 'butter', null], array['namak', 'salt', null],
    array['cheeni', 'sugar', null], array['chai patti', 'tea', null], array['kandi pappu', 'toor dal', null],
    array['pesara pappu', 'moong dal', null], array['chintapandu', 'tamarind', null], array['uppu', 'salt', null], array['nune', 'oil', null],
    array['Amul butter', 'amul butter', null], array['kandhi pappu 1 kg', 'toor dal', 'Kandi pappu']];
  v_text text := (select string_agg(c, E'\n') from generate_subscripts(v_cases, 1) i, lateral (select v_cases[i][1] as c) x);
  v jsonb;
  l jsonb;
  i integer;
begin
  -- This part checks the words, not the photo rule (0108: customers see only products with a
  -- photo; visibility.sql tests that): every seed product gets one here (rolled back).
  update public.products set images = array['https://img.test/' || slug || '.jpg'] where not core.has_photo(images);
  v := public.match_shopping_list(v_store, v_text);
  if jsonb_array_length(v -> 'lines') <> array_length(v_cases, 1) then
    raise exception 'B: % lines for % written', jsonb_array_length(v -> 'lines'), array_length(v_cases, 1);
  end if;
  for i in 1 .. array_length(v_cases, 1) loop
    l := v -> 'lines' -> (i - 1);
    if l ->> 'as_written' <> v_cases[i][1] then
      raise exception 'B: line % is "%", expected "%"', i, l ->> 'as_written', v_cases[i][1];
    end if;
    if jsonb_array_length(l -> 'candidates') = 0 or lower(l -> 'candidates' -> 0 ->> 'name') not like '%' || v_cases[i][2] || '%' then
      raise exception 'B: "%" matched %, expected %', v_cases[i][1], (select jsonb_agg(c -> 'name') from jsonb_array_elements(l -> 'candidates') c), v_cases[i][2];
    end if;
    if not exists (select 1 from jsonb_array_elements(l -> 'candidates') c where lower(c ->> 'name') ~ ('\m' || v_cases[i][2])) then
      raise exception 'B: "%" has no product named %: %', v_cases[i][1], v_cases[i][2], l -> 'candidates';
    end if;
    if (l ->> 'corrected') is distinct from v_cases[i][3] then
      raise exception 'B: "%" says "Showing results for %", expected %', v_cases[i][1], l ->> 'corrected', coalesce(v_cases[i][3], 'nothing');
    end if;
  end loop;
  -- "haldi" is turmeric, not Haldiram's.
  if exists (select 1 from jsonb_array_elements(v -> 'lines' -> 13 -> 'candidates') c where c ->> 'name' ilike 'haldiram%') then
    raise exception 'B: haldi still finds Haldiram''s';
  end if;

  -- Quantities, units and packs are read as before.
  l := v -> 'lines' -> 0;
  if (l ->> 'quantity')::numeric <> 10 or l ->> 'unit' <> 'kgs' or (l ->> 'packs')::int <> 1 then raise exception 'B: Gralic amount wrong: %', l; end if;
  l := v -> 'lines' -> 2;
  if (l ->> 'quantity')::numeric <> 4 or l ->> 'unit' is not null or (l ->> 'packs')::int <> 4 then raise exception 'B: breaad 4 amount wrong: %', l; end if;
  l := v -> 'lines' -> 8;
  if (l ->> 'quantity')::numeric <> 2 or (l ->> 'packs')::int <> 2 or l -> 'search_terms' ->> 0 <> 'water' then raise exception 'B: waer 2 pkt wrong: %', l; end if;
  l := v -> 'lines' -> 3;
  if (l ->> 'quantity')::numeric <> 1 or l ->> 'unit' <> 'ltr' then raise exception 'B: mlik 1ltr amount wrong: %', l; end if;

  -- A line nothing matches is left for search (or the AI), as written, with nothing corrected.
  v := public.match_shopping_list(v_store, E'qwrtzz\nbrad');
  if jsonb_array_length(v -> 'lines' -> 0 -> 'candidates') <> 0 or v -> 'lines' -> 0 ->> 'corrected' is not null
     or v -> 'lines' -> 0 -> 'search_terms' ->> 0 <> 'qwrtzz' or v -> 'lines' -> 1 ->> 'corrected' is not null then
    raise exception 'B: unmatched or unclear lines wrong: %', v;
  end if;
  -- Telugu and Hindi script read as before (0041's test).
  v := public.match_shopping_list(v_store, E'1 kg kandi pappu\n- doodh x2\n\nకందిపప్పు');
  if jsonb_array_length(v -> 'lines') <> 3 or (v -> 'lines' -> 1 ->> 'packs')::int <> 2
     or not exists (select 1 from jsonb_array_elements(v -> 'lines' -> 2 -> 'candidates') c where c ->> 'name' ilike '%toor dal%') then
    raise exception 'B: customer words wrong: %', v;
  end if;
end;
$$;
rollback;

-- C. Only the list matcher is open; its helpers are not.
do $$
begin
  if has_function_privilege('authenticated', 'public.spelling_fix(uuid, text[])', 'execute')
     or has_function_privilege('anon', 'public.customer_words_read(uuid, text)', 'execute')
     or has_function_privilege('authenticated', 'public.list_line_candidates(uuid, text, text, numeric)', 'execute')
     or has_function_privilege('authenticated', 'public.spelling_distance(text, text)', 'execute')
     or not has_function_privilege('authenticated', 'public.match_shopping_list(uuid, text)', 'execute') then
    raise exception 'C: function access wrong';
  end if;
end;
$$;
