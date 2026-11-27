-- 0105: more customer words, and the products people name by their brand, by fixed rules (no AI).
--
-- Measured on the local AI (ration-customer, 26 Nov 2026), several English mistakes were everyday words
-- the customer word list did not have yet ("kanda" read as potato, "kothimbir" as tomato, "avakaya" as
-- brinjal, "semiya" as sooji) and products said by their brand ("Lux" read as detergent, "Dairy Milk" as
-- milk, "English Oven" as an English muffin, "handwash" as soap). They go into the customer words
-- (search_words, Admin > Words), which 0041's search and 0104's shopping-list rules already use:
--
-- 1. Everyday Indian words for products (kanda is onion, kothmir and kothimbir are coriander, avakaya
--    is mango pickle, semiya and sevai are vermicelli...).
-- 2. Common brand-to-product pairs, only those that are sure (Lux is a soap, Dairy Milk a chocolate,
--    Surf Excel a detergent, Harpic a toilet cleaner, Frooti and Maaza mango drinks...). A search for the
--    brand also shows that kind of product (search_terms), after the brand's own products when it is one of
--    the catalogue's brands (below), so a brand that is not in the catalogue still finds its kind; a list line keeps
--    the brand when a product is named with it (customer_words_read) and is otherwise searched as the
--    product it is ("Coke" -> soft drink).
--    Brand names that are also ordinary words (Pears, Dove, Wheel, Slice) are left out.
-- 3. handwash and hand wash find each other (the catalogue writes both).
--
-- Inserted only where the word is not there yet, as ordinary rows the owner edits or removes like the others.
-- One function changes: search_terms (below).

insert into public.search_words (term, lang, means, show_as_name)
select distinct on (lower(v.term)) v.term, v.lang, v.means, false
  from (values
  -- 1. Everyday Indian words (Hindi and Marathi words as 'hi', Telugu as 'te', as 0041 and 0104 do)
  ('kanda', 'hi', 'onion'), ('kande', 'hi', 'onion'), ('kothmir', 'hi', 'coriander'), ('kothimbir', 'hi', 'coriander'),
  ('kothmeer', 'hi', 'coriander'), ('kaali mirch', 'hi', 'black pepper'), ('sevai', 'hi', 'vermicelli'), ('seviyan', 'hi', 'vermicelli'),
  ('avakaya', 'te', 'mango pickle'), ('aavakaya', 'te', 'mango pickle'), ('semiya', 'te', 'vermicelli'),
  -- 2. Brands people say for the product
  ('lux', 'en', 'soap'), ('santoor', 'en', 'soap'), ('cinthol', 'en', 'soap'), ('hamam', 'en', 'soap'),
  ('dairy milk', 'en', 'chocolate'), ('kitkat', 'en', 'chocolate'),
  ('english oven', 'en', 'bread'),
  ('maggi', 'en', 'noodles'), ('yippee', 'en', 'noodles'), ('top ramen', 'en', 'noodles'),
  ('surf excel', 'en', 'detergent'), ('ariel', 'en', 'detergent'), ('tide', 'en', 'detergent'),
  ('vim', 'en', 'dishwash'), ('pril', 'en', 'dishwash'),
  ('harpic', 'en', 'toilet cleaner'), ('domex', 'en', 'toilet cleaner'), ('lizol', 'en', 'floor cleaner'),
  ('colgate', 'en', 'toothpaste'), ('pepsodent', 'en', 'toothpaste'), ('close up', 'en', 'toothpaste'), ('sensodyne', 'en', 'toothpaste'),
  ('parle-g', 'en', 'biscuits'), ('good day', 'en', 'biscuits'), ('marie gold', 'en', 'biscuits'), ('bourbon', 'en', 'biscuits'),
  ('coke', 'en', 'soft drink'), ('thums up', 'en', 'soft drink'), ('sprite', 'en', 'soft drink'), ('pepsi', 'en', 'soft drink'), ('fanta', 'en', 'soft drink'),
  ('frooti', 'en', 'mango drink'), ('maaza', 'en', 'mango drink'),
  ('bisleri', 'en', 'water'), ('kinley', 'en', 'water'),
  ('nutrela', 'en', 'soya chunks'),
  ('red label', 'en', 'tea'), ('taj mahal', 'en', 'tea'), ('bru', 'en', 'coffee'), ('nescafe', 'en', 'coffee'),
  -- 3. Two spellings of one product
  ('handwash', 'en', 'hand wash'), ('hand wash', 'en', 'handwash')
  ) as v(term, lang, means)
 where not exists (select 1 from public.search_words w where lower(w.term) = lower(v.term))
 order by lower(v.term), v.lang;

-- ---------------------------------------------------------------------------------------------
-- The catalogue words a search means (from 0041): the meaning of a customer word that is one of the
-- catalogue's brands counts less (0.5 instead of 0.9), so the brand's own products stay first ("Harpic"
-- shows Harpic before Domex; "Frooti", with no Frooti in the store, still shows mango drinks). Other words
-- count as before ("rava" still finds sooji first).
-- ---------------------------------------------------------------------------------------------
create or replace function public.search_terms(p_query text)
returns table (raw text, weight real) language sql stable set search_path = public as $$
  select trim(p_query), 1.0::real
  union
  select w.means,
         (case when exists (select 1 from public.brands b where lower(b.name) = lower(trim(w.term))) then 0.5 else 0.9 end)::real
    from public.search_words w
   where length(trim(p_query)) > 0
     and (' ' || lower(trim(p_query)) || ' ') like ('% ' || lower(w.term) || ' %');
$$;
