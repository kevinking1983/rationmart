-- Runs after the other tests (0105). The customer words from the owner's English AI measurement (26 Nov 2026),
-- by fixed rules, against the seed catalogue at RC01:
-- A. The new words are there, as ordinary customer words (not shown as names).
-- B. A shopping list finds the right product without AI: kanda is onion, kothimbir coriander, avakaya mango
--    pickle, sevai vermicelli; a brand not in the catalogue is searched as its kind (Coke, Frooti), a brand in
--    it is kept (Dairy Milk, English Oven, Surf Excel).
-- C. Search: a stocked brand stays first (Harpic before Domex), a brand that is not in the catalogue shows its
--    kind (Frooti: mango drinks), and the Indian words find their products.
-- Everything here is rolled back.
\set ON_ERROR_STOP on
begin;

-- A. The words
do $$
declare
  v_want text[][] := array[array['kanda', 'onion'], array['kothmir', 'coriander'], array['kothimbir', 'coriander'], array['avakaya', 'mango pickle'],
                           array['semiya', 'vermicelli'], array['sevai', 'vermicelli'], array['lux', 'soap'], array['dairy milk', 'chocolate'],
                           array['english oven', 'bread'], array['frooti', 'mango drink'], array['harpic', 'toilet cleaner'], array['handwash', 'hand wash']];
  i integer;
begin
  for i in 1 .. array_length(v_want, 1) loop
    if not exists (select 1 from public.search_words w where lower(w.term) = v_want[i][1] and w.means = v_want[i][2] and not w.show_as_name) then
      raise exception 'A: customer word "%" (%) missing', v_want[i][1], v_want[i][2];
    end if;
  end loop;
  -- Words that were there before keep their meaning (kali mirch came with 0104), and nothing is there twice.
  if (select count(*) from public.search_words where lower(term) = 'kali mirch') <> 1 then
    raise exception 'A: kali mirch twice';
  end if;
  if exists (select lower(term), lang from public.search_words group by 1, 2 having count(*) > 1) then
    raise exception 'A: a customer word twice';
  end if;
end;
$$;

-- B. A shopping list
-- No photo, never seen (0108): give every seed product a photo inside this rolled-back test, so B and C
-- test word matching, not which seed products happen to have a photo.
update public.products set images = array['https://x.example/test.jpg'] where not core.has_photo(images);
do $$
declare
  v_store uuid := (select id from public.stores where code = 'RC01');
  v_lines jsonb := public.match_shopping_list(v_store,
    E'kanda 2 kg\nkothimbir\navakaya 1 bottle\nsevai\nCoke 2\nFrooti\nDairy Milk\nEnglish Oven\nSurf Excel 1 kg\nkaali mirch') -> 'lines';
  -- Per line: the first candidate's name has this word.
  v_want text[] := array['onion', 'coriander', 'mango pickle', 'vermicelli', 'soft drink', 'mango drink', 'dairy milk', 'english oven', 'surf excel', 'black pepper'];
  v_name text;
  i integer;
begin
  if jsonb_array_length(v_lines) <> array_length(v_want, 1) then
    raise exception 'B: % lines, expected %', jsonb_array_length(v_lines), array_length(v_want, 1);
  end if;
  for i in 1 .. array_length(v_want, 1) loop
    v_name := v_lines -> (i - 1) -> 'candidates' -> 0 ->> 'name';
    if v_name is null or lower(v_name) not like '%' || v_want[i] || '%' then
      raise exception 'B: "%" found "%" first, expected a %', v_lines -> (i - 1) ->> 'as_written', v_name, v_want[i];
    end if;
  end loop;
  -- Quantities are read as before.
  if (v_lines -> 0 ->> 'quantity')::numeric <> 2 or v_lines -> 0 ->> 'unit' <> 'kg' then
    raise exception 'B: kanda 2 kg read as % %', v_lines -> 0 ->> 'quantity', v_lines -> 0 ->> 'unit';
  end if;
end;
$$;

-- C. Search
do $$
declare
  v_store uuid := (select id from public.stores where code = 'RC01');
  v_first text;
begin
  select s.name into v_first from public.search_products(v_store, 'Harpic', 5) s limit 1;
  if v_first not ilike 'harpic%' then
    raise exception 'C: Harpic found % first', v_first;
  end if;
  -- A brand's own products before the kind it is (the meaning of a catalogue brand counts less); other words as before.
  if (select weight from public.search_terms('Harpic') where raw = 'toilet cleaner') <> 0.5::real then
    raise exception 'C: Harpic''s meaning should count 0.5';
  end if;
  if (select weight from public.search_terms('kanda') where raw = 'onion') <> 0.9::real
     or (select weight from public.search_terms('rava') where raw = 'sooji') <> 0.9::real then
    raise exception 'C: kanda''s and rava''s meanings should count 0.9, as before';
  end if;
  if not exists (select 1 from public.search_products(v_store, 'Frooti', 5) s where s.name ilike '%mango drink%') then
    raise exception 'C: Frooti finds no mango drink';
  end if;
  if not exists (select 1 from public.search_products(v_store, 'Lux', 5) s where s.name ilike 'lux%')
     or not exists (select 1 from public.search_products(v_store, 'Lux', 5) s where s.name ilike '%soap%' and s.name not ilike 'lux%') then
    raise exception 'C: Lux should find Lux Soap first and other soaps after';
  end if;
  select s.name into v_first from public.search_products(v_store, 'kothmir', 5) s limit 1;
  if v_first not ilike '%coriander%' then
    raise exception 'C: kothmir found % first', v_first;
  end if;
  select s.name into v_first from public.search_products(v_store, 'avakaya', 5) s limit 1;
  if v_first not ilike '%mango pickle%' then
    raise exception 'C: avakaya found % first', v_first;
  end if;
  -- An ordinary search is as before.
  select s.name into v_first from public.search_products(v_store, 'onion', 5) s limit 1;
  if v_first is distinct from 'Onion' then
    raise exception 'C: onion found % first', v_first;
  end if;
end;
$$;

rollback;
