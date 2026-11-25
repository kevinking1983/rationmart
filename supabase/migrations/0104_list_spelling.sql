-- 0104: shopping lists read misspellings and more everyday Indian words, by fixed rules (no AI).
--
-- Measured on the local AI (26 Nov 2026), almost every shopping-list failure was a misspelling
-- ("Gralic", "mlik", "waer") or an everyday Indian word the fixed rules did not know, so the line
-- went to a weak AI. Now match_shopping_list (website /list, the app's list screen, list photos and
-- the AI path, which sends the AI only the lines the rules could not match) does this first:
--
-- 1. More customer words (search_words, Admin > Words, plan and freshness): jeera, palak, elaichi,
--    kaju, bendakaya, kismis, flattened rice ... Inserted only where the word is not there yet, as
--    ordinary rows the owner edits or removes like the others.
-- 2. Spelling: a word of 4 letters or more that RATION does not know is changed to a close word it
--    does know: one letter wrong, missing, extra or two letters swapped for words of 4-6 letters, up
--    to two such changes for 7 or more. Never for shorter words. The words RATION knows: customer
--    words (first choice), then the words of the store's product and shelf names. Brand names are
--    never corrected and nothing is corrected into a brand name (a product's own brand is left out
--    of its words). Only when one word is closest (fewest changes, customer words before product
--    words); with other words on the line, only to a word that goes with them in a product name or a
--    customer word ("Bron bread": Brown Bread, not Rice Bran Oil). Otherwise the word stays.
--    The customer sees it on the line ("Showing results for Garlic") and still picks the item.
-- 3. A line written with customer words in Latin letters is searched as the catalogue words they
--    mean ("haldi" is searched as turmeric, so Haldiram's does not come first), unless the store's
--    own product names use that word ("Kesar Mango"). Telugu and Hindi script reads as before.
-- 4. Pack words left without a number ("waer 2 pkt", "1 kilo chicken") and stray dashes are not
--    searched for. Quantities and units are read exactly as before.
-- If a corrected or reworded line finds nothing, the line as written is searched as before.

-- ---------------------------------------------------------------------------------------------
-- 1. More customer words (only those not there yet, in any language)
-- ---------------------------------------------------------------------------------------------
insert into public.search_words (term, lang, means, show_as_name)
select distinct on (lower(v.term)) v.term, v.lang, v.means, false
  from (values
  -- Hindi in Latin letters
  ('jeera', 'hi', 'cumin'), ('zeera', 'hi', 'cumin'), ('dhania', 'hi', 'coriander'), ('dhaniya patta', 'hi', 'coriander leaves'),
  ('bhindi', 'hi', 'lady finger'), ('lauki', 'hi', 'bottle gourd'), ('ghiya', 'hi', 'bottle gourd'), ('palak', 'hi', 'spinach'),
  ('methi', 'hi', 'fenugreek'), ('rai', 'hi', 'mustard seeds'), ('sarson', 'hi', 'mustard'), ('sarson ke dane', 'hi', 'mustard seeds'),
  ('saunf', 'hi', 'fennel'), ('ajwain', 'hi', 'carom seeds'), ('elaichi', 'hi', 'cardamom'), ('ilaichi', 'hi', 'cardamom'),
  ('kaju', 'hi', 'cashew'), ('badam', 'hi', 'almonds'), ('kishmish', 'hi', 'raisins'), ('kismis', 'hi', 'raisins'),
  ('makhan', 'hi', 'butter'), ('makkhan', 'hi', 'butter'), ('rava', 'hi', 'sooji'), ('rawa', 'hi', 'sooji'),
  ('arhar', 'hi', 'toor dal'), ('tur dal', 'hi', 'toor dal'), ('tuvar dal', 'hi', 'toor dal'), ('toovar dal', 'hi', 'toor dal'),
  ('gobi', 'hi', 'cauliflower'), ('phool gobi', 'hi', 'cauliflower'), ('patta gobi', 'hi', 'cabbage'), ('band gobi', 'hi', 'cabbage'),
  ('baingan', 'hi', 'brinjal'), ('mooli', 'hi', 'radish'), ('gajar', 'hi', 'carrot'), ('matar', 'hi', 'green peas'),
  ('mirchi', 'hi', 'chilli'), ('hari mirch', 'hi', 'green chilli'), ('lal mirch', 'hi', 'red chilli'), ('shimla mirch', 'hi', 'capsicum'),
  ('nimbu', 'hi', 'lemon'), ('kela', 'hi', 'banana'), ('seb', 'hi', 'apple'), ('aam', 'hi', 'mango'),
  ('dalchini', 'hi', 'cinnamon'), ('laung', 'hi', 'cloves'), ('kali mirch', 'hi', 'black pepper'), ('hing', 'hi', 'asafoetida'),
  ('kesar', 'hi', 'saffron'), ('gehun', 'hi', 'wheat'), ('gehun ka aata', 'hi', 'wheat atta'), ('gehun ka atta', 'hi', 'wheat atta'),
  ('chai', 'hi', 'tea'), ('paani', 'hi', 'water'), ('moongfali', 'hi', 'peanuts'), ('mungfali', 'hi', 'peanuts'),
  ('moongfali ka tel', 'hi', 'groundnut oil'), ('kaddu', 'hi', 'pumpkin'), ('karela', 'hi', 'bitter gourd'), ('tori', 'hi', 'ridge gourd'),
  ('turai', 'hi', 'ridge gourd'), ('lahsun', 'hi', 'garlic'), ('lasun', 'hi', 'garlic'), ('machli', 'hi', 'fish'),
  ('machhli', 'hi', 'fish'), ('murga', 'hi', 'chicken'), ('murgi', 'hi', 'chicken'), ('khajoor', 'hi', 'dates'),
  ('khajur', 'hi', 'dates'), ('akhrot', 'hi', 'walnuts'), ('anjeer', 'hi', 'figs'), ('malai', 'hi', 'fresh cream'),
  ('shakarkandi', 'hi', 'sweet potato'), ('chukandar', 'hi', 'beetroot'), ('kheera', 'hi', 'cucumber'), ('khira', 'hi', 'cucumber'),
  ('sahjan', 'hi', 'drumstick'), ('arbi', 'hi', 'colocasia'), ('kadi patta', 'hi', 'curry leaves'), ('kadhi patta', 'hi', 'curry leaves'),
  ('tej patta', 'hi', 'bay leaf'), ('sendha namak', 'hi', 'rock salt'), ('anar', 'hi', 'pomegranate'), ('angoor', 'hi', 'grapes'),
  ('santra', 'hi', 'orange'), ('papita', 'hi', 'papaya'), ('amrud', 'hi', 'guava'), ('nariyal', 'hi', 'coconut'),
  ('til', 'hi', 'sesame'), ('sabudana', 'hi', 'sago'), ('sewai', 'hi', 'vermicelli'),
  -- Telugu in Latin letters
  ('bendakaya', 'te', 'lady finger'), ('bendakayalu', 'te', 'lady finger'), ('vankaya', 'te', 'brinjal'), ('vankayalu', 'te', 'brinjal'),
  ('beerakaya', 'te', 'ridge gourd'), ('sorakaya', 'te', 'bottle gourd'), ('anapakaya', 'te', 'bottle gourd'), ('kakarakaya', 'te', 'bitter gourd'),
  ('dondakaya', 'te', 'tindora'), ('palakura', 'te', 'spinach'), ('menthi kura', 'te', 'fenugreek leaves'), ('menthulu', 'te', 'fenugreek seeds'),
  ('miriyalu', 'te', 'black pepper'), ('yalakulu', 'te', 'cardamom'), ('elakulu', 'te', 'cardamom'), ('lavangalu', 'te', 'cloves'),
  ('dalchina chekka', 'te', 'cinnamon'), ('pachi mirchi', 'te', 'green chilli'), ('pachimirchi', 'te', 'green chilli'), ('endu mirchi', 'te', 'dry red chilli'),
  ('nimmakaya', 'te', 'lemon'), ('nimmakayalu', 'te', 'lemon'), ('arati pandu', 'te', 'banana'), ('aratipandu', 'te', 'banana'),
  ('kamala pandu', 'te', 'orange'), ('kamalapandu', 'te', 'orange'), ('mamidi pandu', 'te', 'mango'), ('kobbari', 'te', 'coconut'),
  ('kobbari kaya', 'te', 'coconut'), ('nuvvulu', 'te', 'sesame'), ('nuvvula nune', 'te', 'sesame oil'), ('palli', 'te', 'peanuts'),
  ('pallilu', 'te', 'peanuts'), ('verusenagalu', 'te', 'peanuts'), ('senagalu', 'te', 'chana'), ('pesalu', 'te', 'moong'),
  ('kandipappu', 'te', 'toor dal'), ('pesarapappu', 'te', 'moong dal'), ('minapappu', 'te', 'urad dal'), ('minappappu', 'te', 'urad dal'),
  ('senagapappu', 'te', 'chana dal'), ('pappu', 'te', 'dal'), ('karivepaku', 'te', 'curry leaves'), ('kodi', 'te', 'chicken'),
  ('kodi guddu', 'te', 'eggs'), ('kodi gudlu', 'te', 'eggs'), ('chepa', 'te', 'fish'), ('chepalu', 'te', 'fish'),
  ('royyalu', 'te', 'prawns'), ('mamsam', 'te', 'mutton'), ('majjiga', 'te', 'buttermilk'), ('venna', 'te', 'butter'),
  ('neellu', 'te', 'water'), ('mullangi', 'te', 'radish'), ('bangala dumpa', 'te', 'potato'), ('chilakada dumpa', 'te', 'sweet potato'),
  ('dosakaya', 'te', 'cucumber'), ('munagakaya', 'te', 'drumstick'), ('chamadumpa', 'te', 'colocasia'), ('gobi puvvu', 'te', 'cauliflower'),
  ('kothimeera', 'te', 'coriander'), ('jilakarra', 'te', 'cumin'), ('jeelakarra podi', 'te', 'cumin powder'), ('inguva', 'te', 'asafoetida'),
  ('sompu', 'te', 'fennel'), ('vamu', 'te', 'carom seeds'), ('saggubiyyam', 'te', 'sago'), ('upma ravva', 'te', 'sooji'),
  ('bombay ravva', 'te', 'sooji'), ('godhumalu', 'te', 'wheat'), ('danimma', 'te', 'pomegranate'), ('draksha', 'te', 'grapes'),
  ('jama pandu', 'te', 'guava'), ('boppayi', 'te', 'papaya'), ('karjuram', 'te', 'dates'), ('jeedipappu', 'te', 'cashew'),
  ('badam pappu', 'te', 'almonds'), ('endu draksha', 'te', 'raisins'),
  -- English words people use for what the catalogue names otherwise
  ('okra', 'en', 'lady finger'), ('ladyfinger', 'en', 'lady finger'), ('lady fingers', 'en', 'lady finger'), ('ladies finger', 'en', 'lady finger'),
  ('ladies fingers', 'en', 'lady finger'), ('eggplant', 'en', 'brinjal'), ('aubergine', 'en', 'brinjal'), ('cilantro', 'en', 'coriander'),
  ('yogurt', 'en', 'curd'), ('yoghurt', 'en', 'curd'), ('cottage cheese', 'en', 'paneer'), ('gram flour', 'en', 'besan'),
  ('semolina', 'en', 'sooji'), ('flattened rice', 'en', 'poha'), ('beaten rice', 'en', 'poha'), ('refined flour', 'en', 'maida'),
  ('all purpose flour', 'en', 'maida'), ('wheat flour', 'en', 'wheat atta'), ('pigeon peas', 'en', 'toor dal'), ('red lentils', 'en', 'masoor dal'),
  ('black gram', 'en', 'urad dal'), ('green gram', 'en', 'moong dal'), ('bengal gram', 'en', 'chana dal'), ('kidney beans', 'en', 'rajma'),
  ('peanut oil', 'en', 'groundnut oil'), ('bell pepper', 'en', 'capsicum'), ('scallion', 'en', 'spring onion'), ('drinking water', 'en', 'water'),
  ('chickpeas', 'en', 'kabuli chana'),
  -- Telugu and Hindi script seen in customers' lists
  ('వంకాయ', 'te', 'brinjal'), ('బెండకాయ', 'te', 'lady finger'), ('కమలాపండు', 'te', 'orange'), ('బఠాణీలు', 'te', 'green peas'),
  ('నిమ్మకాయ', 'te', 'lemon'), ('కరివేపాకు', 'te', 'curry leaves'), ('పచ్చిమిర్చి', 'te', 'green chilli'), ('జీలకర్ర', 'te', 'cumin'),
  ('हरी मिर्च', 'hi', 'green chilli'), ('शिमला मिर्च', 'hi', 'capsicum'), ('मछली', 'hi', 'fish'), ('भिंडी', 'hi', 'lady finger'),
  ('पालक', 'hi', 'spinach'), ('मेथी', 'hi', 'fenugreek'), ('इलायची', 'hi', 'cardamom'), ('काजू', 'hi', 'cashew'), ('बादाम', 'hi', 'almonds'),
  ('किशमिश', 'hi', 'raisins'), ('मक्खन', 'hi', 'butter'), ('राई', 'hi', 'mustard seeds'), ('सौंफ', 'hi', 'fennel'), ('अजवाइन', 'hi', 'carom seeds')
  ) as v(term, lang, means)
 where not exists (select 1 from public.search_words w where lower(w.term) = lower(v.term))
 order by lower(v.term), v.lang;

-- ---------------------------------------------------------------------------------------------
-- 2. Spelling
-- ---------------------------------------------------------------------------------------------
-- How many single-letter changes turn one word into the other: a letter wrong, missing or extra, or
-- two neighbouring letters swapped ("gralic" and "garlic" are 1 apart).
create or replace function public.spelling_distance(a text, b text)
returns integer language plpgsql immutable strict parallel safe as $$
declare
  la integer := length(a);
  lb integer := length(b);
  w integer := length(b) + 1;
  d integer[];
  v integer;
  i integer;
  j integer;
begin
  if a = b then return 0; end if;
  if la = 0 then return lb; end if;
  if lb = 0 then return la; end if;
  -- Cell (i, j) is d[i * w + j + 1]: the distance between a's first i letters and b's first j.
  d := array_fill(0, array[(la + 1) * w]);
  for i in 0 .. la loop d[i * w + 1] := i; end loop;
  for j in 0 .. lb loop d[j + 1] := j; end loop;
  for i in 1 .. la loop
    for j in 1 .. lb loop
      v := least(d[(i - 1) * w + j + 1] + 1, d[i * w + j] + 1,
                 d[(i - 1) * w + j] + case when substr(a, i, 1) = substr(b, j, 1) then 0 else 1 end);
      if i > 1 and j > 1 and substr(a, i, 1) = substr(b, j - 1, 1) and substr(a, i - 1, 1) = substr(b, j, 1) then
        v := least(v, d[(i - 2) * w + j - 1] + 1);
      end if;
      d[i * w + j + 1] := v;
    end loop;
  end loop;
  return d[la * w + lb + 1];
end;
$$;

-- A word with up to p_depth letters taken out, in every way (repeats possible). Two words within p_depth changes of each
-- other always share one of these, so the close words are found by an equal join, not by measuring
-- the distance to every word RATION knows.
create or replace function public.spelling_variants(p_word text, p_depth integer)
returns setof text language sql immutable parallel safe as $$
  select p_word
  union all
  select overlay(p_word placing '' from i for 1) from generate_series(1, length(p_word)) i where p_depth >= 1
  union all
  select overlay(overlay(p_word placing '' from i for 1) placing '' from j for 1)
    from generate_series(1, length(p_word)) i, generate_series(1, length(p_word) - 1) j where p_depth >= 2;
$$;

-- The items of a list (lower case) with their misspelt words corrected: one entry per item, null
-- where nothing was corrected. Fixed rules (see the top of this file); one pass for the whole list.
create or replace function public.spelling_fix(p_store_id uuid, p_items text[])
returns text[] language plpgsql stable
-- (JIT compiling this one query costs far more than running it.)
set search_path = public set jit = off as $$
declare
  -- Pack and amount words: never corrected, and not counted as the item's other words.
  v_noise constant text[] := array['pkt', 'pkts', 'pack', 'packs', 'packet', 'packets', 'packetlu', 'packetu', 'kilo', 'kilos', 'kilolu',
                                   'kgs', 'gms', 'gram', 'grams', 'gramulu', 'ltr', 'ltrs', 'litre', 'litres', 'liter', 'liters', 'dozen',
                                   'piece', 'pieces', 'pcs', 'nos'];
  v_out text[] := array_fill(null::text, array[coalesce(array_length(p_items, 1), 0)]);
  r record;
begin
  if coalesce(array_length(p_items, 1), 0) = 0 then
    return v_out;
  end if;
  for r in
    with items as (
      select u.i::integer as i, lower(u.t) as item from unnest(p_items) with ordinality as u(t, i) where u.t is not null
    ),
    toks as (
      select distinct it.i, m[1] as w from items it cross join lateral regexp_matches(it.item, '[a-z]+', 'g') as m
    ),
    -- The words RATION knows and corrects to: customer words first (tier 1), then the store's
    -- product names without each product's own brand, and shelf names (tier 2).
    vocab as (
      select x.w, min(x.tier) as tier from (
        select s.w, 1 as tier from public.search_words sw cross join lateral regexp_split_to_table(lower(sw.term || ' ' || sw.means), '[^a-z]+') as s(w)
        union all
        select s.w, 2 from public.products p left join public.brands b on b.id = p.brand_id
               cross join lateral regexp_split_to_table(lower(p.name), '[^a-z]+') as s(w)
         where p.is_active and (p.owner_store_id is null or p.owner_store_id = p_store_id)
           and not (s.w = any (regexp_split_to_array(lower(coalesce(b.name, '')), '[^a-z]+')))
        union all
        select s.w, 2 from public.categories c cross join lateral regexp_split_to_table(lower(c.name), '[^a-z]+') as s(w)
         where c.is_active and (c.owner_store_id is null or c.owner_store_id = p_store_id)
      ) x
      where length(x.w) >= 3
      group by x.w
    ),
    -- Brand names are known words (never corrected) but never a correction.
    brand_words as (
      select distinct s.w from public.brands b cross join lateral regexp_split_to_table(lower(b.name), '[^a-z]+') as s(w) where length(s.w) >= 3
    ),
    known as (
      select t.i, t.w from toks t
       where length(t.w) >= 3 and not (t.w = any (v_noise))
         and (exists (select 1 from vocab v where v.w = t.w) or exists (select 1 from brand_words b where b.w = t.w))
    ),
    -- Words of 4 letters or more that RATION does not know: not a customer, product, shelf or brand
    -- word (nor its singular), and not in any product's description or tags.
    unknown as (
      select distinct t.w, case when length(t.w) >= 7 then 2 else 1 end as maxd
        from toks t
       where length(t.w) >= 4 and not (t.w = any (v_noise))
         and not exists (select 1 from unnest(array[t.w, regexp_replace(t.w, 's$', ''), regexp_replace(t.w, 'es$', ''), regexp_replace(t.w, 'ies$', 'y')]) as f(x)
                          where exists (select 1 from vocab v where v.w = f.x) or exists (select 1 from brand_words b where b.w = f.x))
         and not exists (select 1 from public.products p where p.search_text @@ to_tsquery('simple', t.w))
    ),
    qkeys as materialized (select u.w, k.k from unknown u cross join lateral public.spelling_variants(u.w, u.maxd) as k(k)),
    -- Only the known words as long as an unknown one, give or take its changes.
    vkeys as materialized (
      select v.w, k.k from vocab v
       cross join lateral (select max(u.maxd) as d from unknown u where abs(length(u.w) - length(v.w)) <= u.maxd) n
       cross join lateral public.spelling_variants(v.w, n.d) as k(k)
       where n.d is not null
    ),
    close as (
      select c.w, c.fix, vo.tier, public.spelling_distance(c.w, c.fix) as dist, u.maxd
        from (select distinct q.w, v.w as fix from qkeys q join vkeys v on v.k = q.k) c
        join unknown u on u.w = c.w
        join vocab vo on vo.w = c.fix
       where c.fix <> c.w and abs(length(c.fix) - length(c.w)) <= u.maxd
    ),
    -- Per item: with other known words on the line, only a correction that goes with one of them in a
    -- product name (with its brand) or a customer word.
    fits as (
      select t.i, c.w, c.fix, c.dist, c.tier
        from toks t
        join close c on c.w = t.w and c.dist <= c.maxd
        cross join lateral (select array_agg(k.w) as words from known k where k.i = t.i and k.w <> t.w) o
       where o.words is null
          or exists (select 1 from public.products p left join public.brands b on b.id = p.brand_id
                      where p.is_active and (p.owner_store_id is null or p.owner_store_id = p_store_id)
                        and lower(p.name || ' ' || coalesce(b.name, '')) like '%' || c.fix || '%'
                        and exists (select 1 from unnest(o.words) ow where lower(p.name || ' ' || coalesce(b.name, '')) like '%' || ow || '%'))
          or exists (select 1 from public.search_words sw
                      where lower(sw.term || ' ' || sw.means) like '%' || c.fix || '%'
                        and exists (select 1 from unnest(o.words) ow where lower(sw.term || ' ' || sw.means) like '%' || ow || '%'))
    ),
    ranked as (
      select f.*, rank() over (partition by f.i, f.w order by f.dist, f.tier) as rk,
             count(*) over (partition by f.i, f.w, f.dist, f.tier) as same
        from fits f
    )
    -- Only when one word is closest.
    select rk.i, rk.w, rk.fix from ranked rk where rk.rk = 1 and rk.same = 1 order by rk.i, rk.w
  loop
    v_out[r.i] := regexp_replace(coalesce(v_out[r.i], lower(p_items[r.i])), '\m' || r.w || '\M', r.fix, 'g');
  end loop;
  return v_out;
end;
$$;

-- An item with its customer words in Latin letters read as the catalogue words they mean ("haldi
-- powder" -> "turmeric powder"; the longest first, so "arhar dal" before "arhar"), except words the
-- store's own product names use ("Kesar Mango").
create or replace function public.customer_words_read(p_store_id uuid, p_item text)
returns text language plpgsql stable set search_path = public as $$
declare
  v text := lower(coalesce(p_item, ''));
  r record;
begin
  for r in
    select lower(trim(w.term)) as term, lower(trim(w.means)) as means
      from public.search_words w
     where w.term ~ '^[A-Za-z][A-Za-z ]*$'
       and (' ' || lower(p_item) || ' ') like ('% ' || lower(trim(w.term)) || ' %')
     order by length(trim(w.term)) desc, lower(w.term), w.lang
  loop
    continue when (' ' || v || ' ') not like ('% ' || r.term || ' %');
    continue when exists (select 1 from public.products p
                           where p.is_active and (p.owner_store_id is null or p.owner_store_id = p_store_id)
                             and p.name ilike '%' || r.term || '%' and lower(p.name) ~ ('\m' || r.term || '\M'));
    v := trim(replace(' ' || v || ' ', ' ' || r.term || ' ', ' ' || r.means || ' '));
  end loop;
  return v;
end;
$$;

-- The products a list line could be (the first 4, in stock first, the pack size asked first), as
-- 0041's match_shopping_list chose them.
create or replace function public.list_line_candidates(p_store_id uuid, p_search text, p_base text, p_amount numeric)
returns jsonb language sql stable set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('product_id', c.id, 'name', c.name, 'brand', c.brand_name, 'unit', c.unit_label,
                                               'price', c.price, 'available', c.available > 0, 'image', c.images[1]) order by c.ord), '[]'::jsonb)
    from (select s.*, row_number() over (order by (s.available > 0) desc,
                                                  (p_base is not null and exists (select 1 from public.unit_amount(s.unit_label) ua where ua.base = p_base and ua.amount = p_amount)) desc,
                                                  s.rank desc) as ord
            from public.search_products(p_store_id, p_search, 12) s where s.orderable) c
   where c.ord <= 4;
$$;

revoke execute on function public.spelling_distance(text, text) from public, anon, authenticated;
revoke execute on function public.spelling_variants(text, integer) from public, anon, authenticated;
revoke execute on function public.spelling_fix(uuid, text[]) from public, anon, authenticated;
revoke execute on function public.customer_words_read(uuid, text) from public, anon, authenticated;
revoke execute on function public.list_line_candidates(uuid, text, text, numeric) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- 3. The list matcher (from 0041): quantities and units read as before; then spelling for the whole
--    list in one pass, customer words, and the search. A line matched through a corrected word says
--    so ("corrected": what was searched for, shown as "Showing results for ...").
-- ---------------------------------------------------------------------------------------------
-- jit off: compiling the searches' plans took longer than running them (a 25-line list: 1.5 s with, 0.9 s without).
create or replace function public.match_shopping_list(p_store_id uuid, p_text text)
returns jsonb language plpgsql stable security definer set search_path = public set jit = off as $$
declare
  v jsonb := '[]'::jsonb;
  v_parsed jsonb := '[]'::jsonb;
  v_items text[] := '{}';
  v_fixed text[];
  line text;
  m text[];
  v_qty numeric;
  v_unit text;
  v_item text;
  v_clean text;
  v_amount numeric;
  v_base text;
  v_query text;
  v_search text;
  v_cands jsonb;
  p jsonb;
  k integer;
  n integer := 0;
begin
  -- 1. Each line as 0041 read it: the quantity and unit, the pack size asked, and the item's words.
  foreach line in array regexp_split_to_array(coalesce(p_text, ''), E'[\\n,;]+') loop
    line := trim(regexp_replace(line, '^\s*([-*•]|\d+[.)])\s*', ''));
    continue when length(line) < 2;
    n := n + 1;
    exit when n > 60;
    v_qty := null;
    v_unit := null;
    -- "1 kg toor dal", "toor dal 1kg", "toor dal x2", "2 milk"
    m := regexp_match(lower(line), '(\d+(?:\.\d+)?)\s*(kg|kgs|g|gm|gms|grams?|l|ltr|litres?|liters?|ml|pcs?|pieces?|packets?|packs?|dozen|కేజీ|కిలో|లీటర్|किलो|लीटर)?\M');
    if m is not null then
      v_qty := m[1]::numeric;
      v_unit := m[2];
    end if;
    -- The pack size the line asks for, to put that pack first ("Atta 5kg" -> the 5 kg pack).
    v_amount := v_qty * case when v_unit in ('kg', 'kgs', 'కేజీ', 'కిలో', 'किलो', 'l', 'ltr', 'litre', 'litres', 'liter', 'liters', 'లీటర్', 'लीटर') then 1000 else 1 end;
    v_base := case when v_unit in ('kg', 'kgs', 'g', 'gm', 'gms', 'gram', 'grams', 'కేజీ', 'కిలో', 'किलो') then 'g'
                   when v_unit in ('l', 'ltr', 'litre', 'litres', 'liter', 'liters', 'ml', 'లీటర్', 'लीटर') then 'ml' end;
    v_item := trim(regexp_replace(lower(line), '(x\s*)?\d+(\.\d+)?\s*(kg|kgs|g|gm|gms|grams?|l|ltr|litres?|liters?|ml|pcs?|pieces?|packets?|packs?|dozen|కేజీ|కిలో|లీటర్|किलो|लीटर)?\M', ' ', 'g'));
    v_item := trim(regexp_replace(v_item, '\s+', ' ', 'g'));
    continue when length(v_item) < 2;
    -- Pack words left without a number ("waer 2 pkt", "1 kilo chicken") and stray dashes are not the item.
    select string_agg(t.w, ' ' order by t.o) into v_clean
      from regexp_split_to_table(v_item, ' ') with ordinality as t(w, o)
     where t.w !~ '^(pkts?|packetlu|packetu|kilos?|kilolu|kgs|nos|ltrs|[-–—:=*.]+)$';
    v_parsed := v_parsed || jsonb_build_array(jsonb_build_object(
      'as_written', line, 'quantity', v_qty, 'unit', v_unit, 'base', v_base, 'amount', v_amount,
      'packs', case when v_unit is null and v_qty is not null and v_qty = trunc(v_qty) and v_qty between 1 and 20 then v_qty::int else 1 end));
    v_items := v_items || coalesce(nullif(v_clean, ''), v_item);
  end loop;

  -- 2. Misspelt words, for the whole list at once.
  v_fixed := public.spelling_fix(p_store_id, v_items);

  -- 3. Each line searched: as corrected, with its customer words read as catalogue words; if that finds
  --    nothing, without the customer words read; then the line as written.
  for k in 1 .. coalesce(array_length(v_items, 1), 0) loop
    p := v_parsed -> (k - 1);
    v_base := p ->> 'base';
    v_amount := (p ->> 'amount')::numeric;
    v_query := coalesce(v_fixed[k], v_items[k]);
    v_search := public.customer_words_read(p_store_id, v_query);
    v_cands := public.list_line_candidates(p_store_id, v_search, v_base, v_amount);
    if jsonb_array_length(v_cands) = 0 and v_search <> v_query then
      v_search := v_query;
      v_cands := public.list_line_candidates(p_store_id, v_search, v_base, v_amount);
    end if;
    if jsonb_array_length(v_cands) = 0 and v_fixed[k] is not null then
      v_fixed[k] := null;
      v_search := v_items[k];
      v_cands := public.list_line_candidates(p_store_id, v_search, v_base, v_amount);
    end if;
    v := v || jsonb_build_array(jsonb_build_object(
      'as_written', p -> 'as_written', 'quantity', p -> 'quantity', 'unit', p -> 'unit', 'search_terms', jsonb_build_array(v_search),
      'packs', p -> 'packs', 'candidates', v_cands,
      'corrected', case when v_fixed[k] is not null then upper(left(v_fixed[k], 1)) || substr(v_fixed[k], 2) end));
  end loop;
  return jsonb_build_object('lines', v, 'unreadable', '[]'::jsonb);
end;
$$;
