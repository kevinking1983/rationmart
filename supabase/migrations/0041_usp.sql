-- 0041: what makes RATION different for customers. None of this is AI: every suggestion comes from
-- a fixed rule the team controls, shows its reason, and the customer decides.
--
-- 1. Telugu and Hindi: words customers use for an item (search_words: "kandi pappu", "పాలు",
--    "चावल") find it in search and in a pasted shopping list; items can show a Telugu or Hindi name
--    (product_names, or the everyday word for what the item is).
-- 2. Complete my basket: the customer's usual items that are due, and items often bought with
--    what is in the cart, each with its reason. Customers can turn personal suggestions off.
-- 3. Monthly ration plan: a budget and household size give a month's staples (ration_staples,
--    set by the team) from the customer's usual brands or the best value, within the budget. The
--    customer edits and saves it, and adds it to the cart in one go.
-- 4. Freshness promise: items in categories with a freshness promise reach the customer with at
--    least that many days before expiry, or the customer gets their money back (support playbook
--    "freshness"). Picking skips batches that would break the promise; if nothing else is left the
--    order is flagged in the control room.

-- ---------------------------------------------------------------------------------------------
-- 1. Telugu and Hindi
-- ---------------------------------------------------------------------------------------------
create table public.search_words (
  id uuid primary key default gen_random_uuid(),
  term text not null check (length(trim(term)) between 2 and 60),
  lang text not null check (lang in ('te', 'hi', 'en')),
  means text not null check (length(trim(means)) between 2 and 60),   -- the catalogue's English word
  show_as_name boolean not null default false,  -- the everyday name shown for items that are `means`
  created_at timestamptz not null default now()
);
create unique index search_words_term_idx on public.search_words (lower(term), lang);
alter table public.search_words enable row level security;
create policy "search_words read" on public.search_words for select using (true);
create policy "search_words admin write" on public.search_words for all using (public.is_admin()) with check (public.is_admin());

create table public.product_names (
  product_id uuid not null references public.products (id) on delete cascade,
  lang text not null check (lang in ('te', 'hi')),
  name text not null check (length(trim(name)) between 1 and 120),
  primary key (product_id, lang)
);
alter table public.product_names enable row level security;
create policy "product_names read" on public.product_names for select using (true);
create policy "product_names admin write" on public.product_names for all using (public.is_admin()) with check (public.is_admin());

insert into public.search_words (term, lang, means, show_as_name) values
  -- Telugu in Latin letters
  ('biyyam', 'te', 'rice', false), ('kandi pappu', 'te', 'toor dal', false), ('pesara pappu', 'te', 'moong dal', false),
  ('minapa pappu', 'te', 'urad dal', false), ('senaga pappu', 'te', 'chana dal', false), ('nune', 'te', 'oil', false),
  ('palli nune', 'te', 'groundnut oil', false), ('kobbari nune', 'te', 'coconut oil', false), ('chakkera', 'te', 'sugar', false),
  ('uppu', 'te', 'salt', false), ('paalu', 'te', 'milk', false), ('palu', 'te', 'milk', false), ('perugu', 'te', 'curd', false),
  ('neyyi', 'te', 'ghee', false), ('bellam', 'te', 'jaggery', false), ('ullipayalu', 'te', 'onion', false), ('ullipaya', 'te', 'onion', false),
  ('bangaladumpa', 'te', 'potato', false), ('pasupu', 'te', 'turmeric', false), ('karam', 'te', 'chilli powder', false),
  ('godhuma pindi', 'te', 'atta', false), ('ravva', 'te', 'sooji', false), ('atukulu', 'te', 'poha', false), ('guddu', 'te', 'egg', false),
  ('gudlu', 'te', 'eggs', false), ('senaga pindi', 'te', 'besan', false), ('chintapandu', 'te', 'tamarind', false), ('allam', 'te', 'ginger', false),
  ('vellulli', 'te', 'garlic', false), ('kottimeera', 'te', 'coriander', false), ('pudina', 'te', 'mint', false), ('jeelakarra', 'te', 'cumin', false),
  ('aavalu', 'te', 'mustard seeds', false), ('sabbu', 'te', 'soap', false), ('tomatolu', 'te', 'tomato', false),
  -- Telugu script (the first word for each item is also shown as its Telugu name)
  ('బియ్యం', 'te', 'rice', true), ('కందిపప్పు', 'te', 'toor dal', true), ('కంది పప్పు', 'te', 'toor dal', false), ('పెసరపప్పు', 'te', 'moong dal', true),
  ('మినపప్పు', 'te', 'urad dal', true), ('శనగపప్పు', 'te', 'chana dal', true), ('నూనె', 'te', 'oil', true), ('పల్లీ నూనె', 'te', 'groundnut oil', true),
  ('కొబ్బరి నూనె', 'te', 'coconut oil', true), ('చక్కెర', 'te', 'sugar', true), ('ఉప్పు', 'te', 'salt', true), ('పాలు', 'te', 'milk', true),
  ('పెరుగు', 'te', 'curd', true), ('నెయ్యి', 'te', 'ghee', true), ('బెల్లం', 'te', 'jaggery', true), ('ఉల్లిపాయలు', 'te', 'onion', true),
  ('ఉల్లిపాయ', 'te', 'onion', false), ('టమాటా', 'te', 'tomato', true), ('బంగాళదుంప', 'te', 'potato', true), ('పసుపు', 'te', 'turmeric', true),
  ('కారం', 'te', 'chilli powder', true), ('గోధుమ పిండి', 'te', 'atta', true), ('రవ్వ', 'te', 'sooji', true), ('అటుకులు', 'te', 'poha', true),
  ('గుడ్లు', 'te', 'eggs', true), ('గుడ్డు', 'te', 'egg', false), ('శనగపిండి', 'te', 'besan', true), ('చింతపండు', 'te', 'tamarind', true),
  ('అల్లం', 'te', 'ginger', true), ('వెల్లుల్లి', 'te', 'garlic', true), ('కొత్తిమీర', 'te', 'coriander', true), ('సబ్బు', 'te', 'soap', true),
  ('టీ పొడి', 'te', 'tea', true), ('బ్రెడ్', 'te', 'bread', true), ('పనీర్', 'te', 'paneer', true),
  -- Hindi in Latin letters
  ('chawal', 'hi', 'rice', false), ('arhar dal', 'hi', 'toor dal', false), ('tel', 'hi', 'oil', false), ('sarson tel', 'hi', 'mustard oil', false),
  ('cheeni', 'hi', 'sugar', false), ('chini', 'hi', 'sugar', false), ('namak', 'hi', 'salt', false), ('doodh', 'hi', 'milk', false),
  ('dahi', 'hi', 'curd', false), ('gud', 'hi', 'jaggery', false), ('pyaz', 'hi', 'onion', false), ('pyaaz', 'hi', 'onion', false),
  ('tamatar', 'hi', 'tomato', false), ('aloo', 'hi', 'potato', false), ('haldi', 'hi', 'turmeric', false), ('mirch', 'hi', 'chilli', false),
  ('aata', 'hi', 'atta', false), ('suji', 'hi', 'sooji', false), ('anda', 'hi', 'egg', false), ('ande', 'hi', 'eggs', false),
  ('imli', 'hi', 'tamarind', false), ('adrak', 'hi', 'ginger', false), ('lehsun', 'hi', 'garlic', false), ('dhaniya', 'hi', 'coriander', false),
  ('sabun', 'hi', 'soap', false), ('chai patti', 'hi', 'tea', false),
  -- Hindi script
  ('चावल', 'hi', 'rice', true), ('अरहर दाल', 'hi', 'toor dal', true), ('तूर दाल', 'hi', 'toor dal', false), ('मूंग दाल', 'hi', 'moong dal', true),
  ('उड़द दाल', 'hi', 'urad dal', true), ('चना दाल', 'hi', 'chana dal', true), ('तेल', 'hi', 'oil', true), ('सरसों का तेल', 'hi', 'mustard oil', true),
  ('मूंगफली का तेल', 'hi', 'groundnut oil', true), ('नारियल तेल', 'hi', 'coconut oil', true), ('चीनी', 'hi', 'sugar', true), ('नमक', 'hi', 'salt', true),
  ('दूध', 'hi', 'milk', true), ('दही', 'hi', 'curd', true), ('घी', 'hi', 'ghee', true), ('गुड़', 'hi', 'jaggery', true), ('प्याज', 'hi', 'onion', true),
  ('टमाटर', 'hi', 'tomato', true), ('आलू', 'hi', 'potato', true), ('हल्दी', 'hi', 'turmeric', true), ('मिर्च', 'hi', 'chilli', true),
  ('लाल मिर्च पाउडर', 'hi', 'chilli powder', true), ('आटा', 'hi', 'atta', true), ('सूजी', 'hi', 'sooji', true), ('पोहा', 'hi', 'poha', true),
  ('अंडे', 'hi', 'eggs', true), ('अंडा', 'hi', 'egg', false), ('बेसन', 'hi', 'besan', true), ('इमली', 'hi', 'tamarind', true),
  ('अदरक', 'hi', 'ginger', true), ('लहसुन', 'hi', 'garlic', true), ('धनिया', 'hi', 'coriander', true), ('साबुन', 'hi', 'soap', true),
  ('चाय पत्ती', 'hi', 'tea', true), ('ब्रेड', 'hi', 'bread', true), ('पनीर', 'hi', 'paneer', true), ('जीरा', 'hi', 'cumin', true)
on conflict do nothing;

-- The catalogue words a search means: itself, plus any customer word it is or contains.
create or replace function public.search_terms(p_query text)
returns table (raw text, weight real) language sql stable set search_path = public as $$
  select trim(p_query), 1.0::real
  union
  select w.means, 0.9::real
    from public.search_words w
   where length(trim(p_query)) > 0
     and (' ' || lower(trim(p_query)) || ' ') like ('% ' || lower(w.term) || ' %');
$$;

-- Search, now also by Telugu and Hindi words and names. Same result as before otherwise.
create or replace function public.search_products(p_store_id uuid, p_query text, p_limit integer default 40)
returns table(id uuid, slug text, name text, description text, unit_label text, mrp bigint, price bigint, images text[], is_veg boolean, category_id uuid, brand_name text, available integer, orderable boolean, rank real)
language sql stable set search_path = public as $$
  with terms as (
    select t.raw, websearch_to_tsquery('simple', t.raw) as tsq, t.weight from public.search_terms(p_query) t
  ), q as (select trim(p_query) as raw)
  select p.id, p.slug, p.name, p.description, p.unit_label, p.mrp,
         coalesce(i.price_override, p.price) as price,
         p.images, p.is_veg, p.category_id, b.name as brand_name,
         public.available(i) as available,
         p.orderable,
         (r.rank + case when n.hit then 0.8 else 0 end)::real as rank
  from public.products p
  join public.inventory i on i.product_id = p.id and i.store_id = p_store_id
  left join public.brands b on b.id = p.brand_id
  cross join q
  cross join lateral (
    select max((ts_rank(p.search_text, t.tsq) + extensions.similarity(p.name, t.raw)
                + case when b.name ilike t.raw || '%' then 0.3 else 0 end) * t.weight) as rank,
           bool_or(p.search_text @@ t.tsq or p.name operator(extensions.%) t.raw or p.name ilike '%' || t.raw || '%'
                   or b.name ilike '%' || t.raw || '%') as hit
      from terms t
  ) r
  cross join lateral (
    select coalesce(bool_or(pn.name ilike '%' || q.raw || '%'), false) as hit from public.product_names pn where pn.product_id = p.id
  ) n
  where p.is_active and length(q.raw) > 0 and (r.hit or n.hit)
  order by public.available(i) > 0 desc, 14 desc, p.name
  limit p_limit;
$$;
grant execute on function public.search_products(uuid, text, integer) to anon, authenticated;

-- An item's Telugu or Hindi name: its own (product_names), or the everyday word for what it is
-- ("Daawat Sona Masoori Rice" shows బియ్యం / चावल).
create or replace function public.local_names(p_lang text, p_ids uuid[])
returns table (product_id uuid, name text) language sql stable security definer set search_path = public as $$
  select p.id,
         coalesce((select pn.name from public.product_names pn where pn.product_id = p.id and pn.lang = p_lang),
                  (select w.term from public.search_words w
                    where w.lang = p_lang and w.show_as_name and (' ' || lower(p.name) || ' ') like ('% ' || lower(w.means) || ' %')
                    order by length(w.means) desc, w.term limit 1))
    from public.products p
   where p.id = any (p_ids[1:200]) and p_lang in ('te', 'hi');
$$;
grant execute on function public.local_names(text, uuid[]) to anon, authenticated;

-- A pasted or typed shopping list matched line by line (no AI): quantities and units are read
-- from the line, and customer words are understood through search_words.
create or replace function public.match_shopping_list(p_store_id uuid, p_text text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v jsonb := '[]'::jsonb;
  line text;
  m text[];
  v_qty numeric;
  v_unit text;
  v_item text;
  v_amount numeric;
  v_base text;
  n integer := 0;
begin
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
    v := v || jsonb_build_array(jsonb_build_object(
      'as_written', line, 'quantity', v_qty, 'unit', v_unit, 'search_terms', jsonb_build_array(v_item),
      'packs', case when v_unit is null and v_qty is not null and v_qty = trunc(v_qty) and v_qty between 1 and 20 then v_qty::int else 1 end,
      'candidates', (select coalesce(jsonb_agg(jsonb_build_object('product_id', c.id, 'name', c.name, 'brand', c.brand_name, 'unit', c.unit_label,
                                                                  'price', c.price, 'available', c.available > 0, 'image', c.images[1]) order by c.ord), '[]'::jsonb)
                       from (select s.*, row_number() over (order by (s.available > 0) desc,
                                                                     (v_base is not null and exists (select 1 from public.unit_amount(s.unit_label) ua where ua.base = v_base and ua.amount = v_amount)) desc,
                                                                     s.rank desc) as ord
                               from public.search_products(p_store_id, v_item, 12) s where s.orderable) c
                      where c.ord <= 4)));
  end loop;
  return jsonb_build_object('lines', v, 'unreadable', '[]'::jsonb);
end;
$$;
grant execute on function public.match_shopping_list(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 2. Complete my basket
-- ---------------------------------------------------------------------------------------------
alter table public.customer_preferences add column personal_suggestions boolean not null default true;

-- Delivered, real (not simulated) orders.
create or replace function public.real_delivered_orders(p_since timestamptz)
returns table (id uuid, user_id uuid, store_id uuid, delivered_at timestamptz) language sql stable security definer set search_path = public as $$
  select o.id, o.user_id, o.store_id, coalesce(o.delivered_at, o.created_at)
    from public.orders o
   where o.status = 'delivered' and o.created_at >= p_since
     and not exists (select 1 from public.simulated_orders s where s.order_id = o.id);
$$;
revoke execute on function public.real_delivered_orders(timestamptz) from anon, authenticated;

create or replace function public.basket_suggestions(p_store_id uuid, p_product_ids uuid[], p_limit integer default 8)
returns table (product_id uuid, kind text, reason text) language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_personal boolean := v_uid is not null and coalesce((select personal_suggestions from public.customer_preferences where user_id = v_uid), true);
  v_cart uuid[] := coalesce(p_product_ids, '{}');
begin
  return query
  with sellable as (
    select i.product_id from public.inventory i join public.products p on p.id = i.product_id
     where i.store_id = p_store_id and p.is_active and p.orderable and public.available(i) > 0 and not (i.product_id = any (v_cart))
  ),
  -- The customer's usual items: bought in 2 or more orders in 120 days; due when it has been about as
  -- long as their usual gap since they last bought it.
  mine as (
    select oi.product_id, count(distinct o.id) as times, max(o.delivered_at) as last_at,
           extract(epoch from max(o.delivered_at) - min(o.delivered_at)) / 86400 / nullif(count(distinct o.id) - 1, 0) as gap_days
      from public.real_delivered_orders(now() - interval '120 days') o join public.order_items oi on oi.order_id = o.id
     where v_personal and o.user_id = v_uid
     group by oi.product_id having count(distinct o.id) >= 2
  ),
  usual as (
    select m.product_id, 'usual'::text as kind,
           case when m.gap_days is not null and m.gap_days >= 1
                then 'You buy this about every ' || round(m.gap_days) || ' days; last time ' || greatest(0, current_date - m.last_at::date) || ' days ago'
                else 'You often buy this' end as reason,
           (2.0 + m.times)::numeric as score
      from mine m join sellable s on s.product_id = m.product_id
     where m.gap_days is null or (now() - m.last_at) >= make_interval(secs => m.gap_days * 86400 * 0.8)
  ),
  -- Often bought together (last 90 days, at least 3 orders) with something in the cart.
  base as (
    select o.id, oi.product_id from public.real_delivered_orders(now() - interval '90 days') o join public.order_items oi on oi.order_id = o.id
  ),
  together as (
    select b2.product_id, 'together'::text as kind, 'Often bought with ' || max(p.name) as reason,
           (count(distinct b1.id)::numeric / greatest(1, (select count(distinct x.id) from base x where x.product_id = any (v_cart)))) as score
      from base b1 join base b2 on b2.id = b1.id and b2.product_id <> b1.product_id
      join public.products p on p.id = b1.product_id
      join sellable s on s.product_id = b2.product_id
     where b1.product_id = any (v_cart)
     group by b2.product_id having count(distinct b1.id) >= 3
  )
  select x.product_id, x.kind, x.reason
    from (select distinct on (u.product_id) u.* from (select * from usual union all select * from together) u order by u.product_id, u.score desc) x
   order by (x.kind = 'usual') desc, x.score desc
   limit least(coalesce(p_limit, 8), 20);
end;
$$;
grant execute on function public.basket_suggestions(uuid, uuid[], integer) to anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- 3. Monthly ration plan
-- ---------------------------------------------------------------------------------------------
create table public.ration_staples (
  id uuid primary key default gen_random_uuid(),
  label text not null,                         -- what the customer sees ("Rice")
  category_slug text not null,                 -- by slug, so it holds whatever order the catalogue is loaded in
  name_like text,                              -- narrows the category ("sugar" in Salt, Sugar & Jaggery)
  per_person_month numeric not null check (per_person_month > 0),
  base text not null check (base in ('g', 'ml', 'pc')),
  priority integer not null default 100,       -- lower first; the budget is filled in this order
  active boolean not null default true
);
alter table public.ration_staples enable row level security;
create policy "ration_staples read" on public.ration_staples for select using (true);
create policy "ration_staples admin write" on public.ration_staples for all using (public.is_admin()) with check (public.is_admin());

insert into public.ration_staples (label, category_slug, name_like, per_person_month, base, priority)
select s.label, s.slug, s.name_like, s.amount, s.base, s.priority
  from (values ('Rice', 'atta-rice-dal-rice', null, 5000, 'g', 10), ('Atta', 'atta-rice-dal-atta', null, 3000, 'g', 20),
               ('Dal', 'atta-rice-dal-dal', null, 1000, 'g', 30), ('Cooking oil', 'oil-ghee-masala-oil', null, 800, 'ml', 40),
               ('Sugar', 'oil-ghee-masala-salt-sugar-jaggery', 'sugar', 700, 'g', 50), ('Salt', 'oil-ghee-masala-salt-sugar-jaggery', 'salt', 250, 'g', 60),
               ('Tea', 'tea-coffee-milk-drinks-tea', null, 150, 'g', 70), ('Detergent', 'cleaners-repellents-detergent-powder-bars', null, 400, 'g', 80))
       as s(label, slug, name_like, amount, base, priority);

create table public.ration_plans (
  user_id uuid not null references public.profiles (id) on delete cascade,
  section text not null,
  monthly_budget bigint not null check (monthly_budget > 0),   -- paise
  people integer not null check (people between 1 and 20),
  items jsonb not null default '[]',                           -- [{product_id, quantity}]
  updated_at timestamptz not null default now(),
  primary key (user_id, section)
);
alter table public.ration_plans enable row level security;
create policy "ration_plans own" on public.ration_plans for select using (user_id = auth.uid());
create trigger ration_plans_set_updated_at before update on public.ration_plans for each row execute function public.set_updated_at();

-- "5 kg" -> 5000 g, "500 ml" -> 500 ml, "3 x 125 g" -> 375 g, "6 pcs" -> 6 pc.
create or replace function public.unit_amount(p_unit text)
returns table (amount numeric, base text) language plpgsql immutable as $$
declare
  m text[];
  v_times numeric := 1;
begin
  m := regexp_match(lower(coalesce(p_unit, '')), '(\d+)\s*x\s*');
  if m is not null then
    v_times := m[1]::numeric;
  end if;
  m := regexp_match(lower(coalesce(p_unit, '')), '(\d+(?:\.\d+)?)\s*(kg|g|l|ml|pcs?|pc)\s*$');
  if m is null then
    return;
  end if;
  amount := v_times * m[1]::numeric * case m[2] when 'kg' then 1000 when 'l' then 1000 else 1 end;
  base := case when m[2] in ('kg', 'g') then 'g' when m[2] in ('l', 'ml') then 'ml' else 'pc' end;
  return next;
end;
$$;

-- A suggested month for this household within the budget: staples first (in the team's order),
-- each from the brand the customer usually buys or the best value per kg / litre, then the
-- customer's other monthly usuals while money is left.
create or replace function public.ration_plan_suggest(p_store_id uuid, p_budget bigint, p_people integer)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_left bigint := greatest(coalesce(p_budget, 0), 0);
  v_people integer := least(greatest(coalesce(p_people, 1), 1), 20);
  v_items jsonb := '[]'::jsonb;
  v_out jsonb := '[]'::jsonb;
  v_used uuid[] := '{}';
  st record;
  c record;
  u record;
  v_packs integer;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  for st in select * from public.ration_staples where active order by priority, label loop
    -- Candidates in the staple's category (or its shelves), in stock here: the customer's usual first, then value.
    select x.* into c from (
      select p.id, p.name, p.unit_label, coalesce(i.price_override, p.price) as price, ua.amount,
             (select count(*) from public.real_delivered_orders(now() - interval '180 days') o join public.order_items oi on oi.order_id = o.id
               where o.user_id = v_uid and oi.product_id = p.id) as mine
        from public.products p
        join public.inventory i on i.product_id = p.id and i.store_id = p_store_id
        cross join lateral public.unit_amount(p.unit_label) ua
       where p.is_active and p.orderable and public.available(i) > 0 and ua.base = st.base and ua.amount > 0
         and exists (select 1 from public.categories cat
                      where cat.slug = st.category_slug
                        and (p.category_id = cat.id or exists (select 1 from public.product_categories pc where pc.product_id = p.id and pc.category_id = cat.id)))
         and (st.name_like is null or p.name ilike '%' || st.name_like || '%')
    ) x
    order by (x.mine > 0) desc, x.mine desc, x.price::numeric / x.amount, x.price
    limit 1;
    if not found then
      v_out := v_out || jsonb_build_array(jsonb_build_object('label', st.label, 'why', 'Not in stock here'));
      continue;
    end if;
    v_packs := greatest(1, ceil(st.per_person_month * v_people / c.amount)::int);
    if c.price * v_packs > v_left then
      v_packs := (v_left / c.price)::int;
    end if;
    if v_packs < 1 then
      v_out := v_out || jsonb_build_array(jsonb_build_object('label', st.label, 'why', 'Over the budget'));
      continue;
    end if;
    v_items := v_items || jsonb_build_array(jsonb_build_object('product_id', c.id, 'name', c.name, 'unit', c.unit_label, 'price', c.price, 'quantity', v_packs,
                 'reason', st.label || ' for ' || v_people || case when v_people = 1 then ' person' else ' people' end
                           || case when c.mine > 0 then ' · the one you usually buy' else ' · best value' end));
    v_used := v_used || c.id;
    v_left := v_left - c.price * v_packs;
  end loop;
  -- Other things the customer buys every month.
  for u in
    select p.id, p.name, p.unit_label, coalesce(i.price_override, p.price) as price,
           ceil(sum(oi.quantity)::numeric / greatest(1, count(distinct date_trunc('month', o.delivered_at))))::int as per_month,
           count(distinct date_trunc('month', o.delivered_at)) as months
      from public.real_delivered_orders(now() - interval '180 days') o
      join public.order_items oi on oi.order_id = o.id
      join public.products p on p.id = oi.product_id
      join public.inventory i on i.product_id = p.id and i.store_id = p_store_id
     where o.user_id = v_uid and p.is_active and p.orderable and public.available(i) > 0 and not (p.id = any (v_used))
     group by p.id, p.name, p.unit_label, i.price_override, p.price
    having count(distinct date_trunc('month', o.delivered_at)) >= 2
     order by months desc, sum(oi.quantity) desc
     limit 20
  loop
    continue when u.price * u.per_month > v_left;
    v_items := v_items || jsonb_build_array(jsonb_build_object('product_id', u.id, 'name', u.name, 'unit', u.unit_label, 'price', u.price, 'quantity', least(u.per_month, 20),
                 'reason', 'You buy this most months'));
    v_left := v_left - u.price * least(u.per_month, 20);
  end loop;
  return jsonb_build_object('items', v_items, 'left_out', v_out, 'total', greatest(coalesce(p_budget, 0), 0) - v_left, 'budget', greatest(coalesce(p_budget, 0), 0));
end;
$$;
grant execute on function public.ration_plan_suggest(uuid, bigint, integer) to authenticated;

create or replace function public.ration_plan_save(p_section text, p_budget bigint, p_people integer, p_items jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_items jsonb;
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  if p_section not in ('ten_min', 'two_day', 'b2b') or coalesce(p_budget, 0) <= 0 or coalesce(p_people, 0) not between 1 and 20 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('product_id', (e->>'product_id')::uuid, 'quantity', least(greatest((e->>'quantity')::int, 1), 50))), '[]'::jsonb)
    into v_items
    from (select e from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) e limit 80) x
   where exists (select 1 from public.products p where p.id = (e->>'product_id')::uuid);
  insert into public.ration_plans (user_id, section, monthly_budget, people, items)
  values (auth.uid(), p_section, p_budget, p_people, v_items)
  on conflict (user_id, section) do update set monthly_budget = excluded.monthly_budget, people = excluded.people, items = excluded.items;
end;
$$;
grant execute on function public.ration_plan_save(text, bigint, integer, jsonb) to authenticated;

create or replace function public.ration_plan_delete(p_section text)
returns void language sql security definer set search_path = public as $$
  delete from public.ration_plans where user_id = auth.uid() and section = p_section;
$$;
grant execute on function public.ration_plan_delete(text) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 4. Freshness promise
-- ---------------------------------------------------------------------------------------------
-- Days of freshness promised per category (and everything under it), by category slug.
create table public.freshness_rules (
  category_slug text primary key,
  days integer not null check (days between 1 and 60),
  updated_at timestamptz not null default now()
);
alter table public.freshness_rules enable row level security;
create policy "freshness_rules read" on public.freshness_rules for select using (true);
create policy "freshness_rules admin write" on public.freshness_rules for all using (public.is_admin()) with check (public.is_admin());
insert into public.freshness_rules (category_slug, days) values
  ('dairy-bread-eggs-milk', 1), ('dairy-bread-eggs-curd-yogurt', 2), ('dairy-bread-eggs-paneer-tofu', 3),
  ('dairy-bread-eggs-bread-pav', 2), ('dairy-bread-eggs-eggs', 7), ('dairy-bread-eggs-cheese-butter', 15),
  ('dairy-bread-eggs-batter', 1), ('dairy-bread-eggs-lassi-milkshakes', 3);

-- Settings: the promise can be paused (Settings > Freshness promise).
create or replace function public.admin_setting_defaults()
returns jsonb language sql immutable as $$
  select jsonb_build_object(
    'create_notify', true,               -- creating an order sends the usual alerts (customer, rider, shop)
    'create_skip_confirmation', false,   -- B2B: the order skips the shop's stock check
    'edit_notify', false,                -- an edit that changes status or rider alerts the customer and rider
    'sim_notify', true,                  -- simulated orders send real push notifications
    'sim_hiccups', true,                 -- realistic delays and surprises
    'sim_speed', 'adjustable',           -- 10-minute orders: instant | adjustable | realistic
    'sim_speed_scheduled', 'adjustable', -- 2-day and B2B orders: instant | adjustable
    'sim_factor', 10,                    -- adjustable speed: times faster than real life
    'freshness_promise', true            -- 10-minute and 2-day: promise and pick by the categories' freshness days
  );
$$;

-- Days the promise gives an item (its category's, or the nearest parent's); null: no promise.
create or replace function public.product_freshness_days(p_product_id uuid)
returns integer language sql stable security definer set search_path = public as $$
  with recursive up as (
    select c.id, c.parent_id, c.slug, 0 as depth
      from public.products p join public.categories c on c.id = p.category_id where p.id = p_product_id
    union all
    select c.id, c.parent_id, c.slug, up.depth + 1 from public.categories c join up on c.id = up.parent_id where up.depth < 6
  )
  select case when coalesce((select (settings->>'freshness_promise')::boolean from public.admin_settings where id), true)
              then (select r.days from up join public.freshness_rules r on r.category_slug = up.slug order by up.depth limit 1) end;
$$;
revoke execute on function public.product_freshness_days(uuid) from anon, authenticated;

-- For the product page: the promise and the earliest expiry the customer can get.
create or replace function public.product_freshness(p_store_id uuid, p_product_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_days integer;
begin
  if (select kind from public.stores where id = p_store_id) not in ('dark_store', 'godown') then
    return null;
  end if;
  v_days := public.product_freshness_days(p_product_id);
  if v_days is null then
    return null;
  end if;
  return jsonb_build_object('days', v_days,
    'fresh_until', (select min(b.expiry_date) from public.stock_batches b
                     where b.store_id = p_store_id and b.product_id = p_product_id and b.status = 'active' and b.quantity_left > 0
                       and b.expiry_date >= current_date + v_days));
end;
$$;
grant execute on function public.product_freshness(uuid, uuid) to anon, authenticated;

create table public.freshness_breaches (
  id bigint generated always as identity primary key,
  movement_id uuid not null,
  store_id uuid not null references public.stores (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete cascade,
  reference text,                 -- the order number
  batch_id uuid references public.stock_batches (id) on delete set null,
  expiry_date date,
  promised_days integer not null,
  quantity integer not null,
  created_at timestamptz not null default now()
);
create index freshness_breaches_created_idx on public.freshness_breaches (created_at desc);
alter table public.freshness_breaches enable row level security;
create policy "freshness_breaches read" on public.freshness_breaches for select using (public.is_support() or public.is_location_staff(store_id));

-- Picking (stock out) as in 0036, except that order lines skip batches that would reach the
-- customer with less freshness than promised; if nothing else is left the order is flagged.
create or replace function public.stock_movements_batches()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_batch uuid := nullif(current_setting('ration.batch_id', true), '')::uuid;
  v_code text := nullif(trim(current_setting('ration.batch_code', true)), '');
  v_expiry date := nullif(current_setting('ration.batch_expiry', true), '')::date;
  v_left integer;
  v_take integer;
  v_days integer;
  b record;
  a record;
begin
  -- Simulated orders' lines, and the stock-in lines that balance them, leave batches alone.
  if coalesce(current_setting('ration.sim_stock', true), '') = 'on'
     or (new.reference is not null and exists (select 1 from public.simulated_orders where order_number = new.reference)) then
    return null;
  end if;

  if new.quantity > 0 then
    v_left := new.quantity;
    if v_batch is null and new.kind = 'intake' and (v_code is not null or v_expiry is not null) then
      insert into public.stock_batches (store_id, product_id, batch_code, expiry_date, reference, unit_cost, quantity_received, received_at)
      values (new.store_id, new.product_id, coalesce(v_code, 'Received ' || to_char(new.created_at, 'YYYY-MM-DD')), v_expiry, new.reference, new.unit_cost, new.quantity, new.created_at)
      returning id into v_batch;
      update public.stock_batches set quantity_left = quantity_left + new.quantity where id = v_batch;
      insert into public.batch_allocations (movement_id, batch_id, quantity) values (new.id, v_batch, new.quantity);
      return null;
    end if;
    if v_batch is null and new.kind = 'return' and new.reference is not null then
      -- Goods coming back from an order go back to the batches that order took them from.
      for a in
        select x.batch_id, -sum(x.quantity)::int as taken
          from public.batch_allocations x join public.stock_movements m on m.id = x.movement_id
         where m.reference = new.reference and m.store_id = new.store_id and m.product_id = new.product_id and m.id <> new.id
         group by x.batch_id having -sum(x.quantity) > 0
         order by max(x.created_at) desc
      loop
        exit when v_left <= 0;
        v_take := least(v_left, a.taken);
        perform public.batch_move(a.batch_id, new.id, v_take);
        v_left := v_left - v_take;
      end loop;
    end if;
    if v_left > 0 then
      perform public.batch_move(coalesce(v_batch, public.stock_pool(new.store_id, new.product_id)), new.id, v_left);
    end if;
    return null;
  end if;

  -- Out: the named batch first, then active batches, first to expire first (no expiry last). Order
  -- lines put batches that would break the freshness promise last.
  if new.kind = 'sale' and (select kind from public.stores where id = new.store_id) in ('dark_store', 'godown') then
    v_days := public.product_freshness_days(new.product_id);
  end if;
  v_left := -new.quantity;
  for b in
    select id, quantity_left, expiry_date from public.stock_batches
     where store_id = new.store_id and product_id = new.product_id and quantity_left > 0
       and (id = v_batch or status = 'active')
     order by (id = v_batch) desc,
              (v_days is not null and expiry_date is not null and expiry_date < current_date + v_days),
              expiry_date nulls last, received_at, id
     for update
  loop
    exit when v_left <= 0;
    v_take := least(v_left, b.quantity_left);
    perform public.batch_move(b.id, new.id, -v_take);
    if v_days is not null and b.expiry_date is not null and b.expiry_date < current_date + v_days then
      insert into public.freshness_breaches (movement_id, store_id, product_id, reference, batch_id, expiry_date, promised_days, quantity)
      values (new.id, new.store_id, new.product_id, new.reference, b.id, b.expiry_date, v_days, v_take);
    end if;
    v_left := v_left - v_take;
  end loop;
  return null;
end;
$$;

-- The control room also shows orders sent with less freshness than promised (last 24 hours).
alter function public.admin_control_room() rename to admin_control_room_base;
revoke execute on function public.admin_control_room_base() from anon, authenticated;
create function public.admin_control_room()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v jsonb := public.admin_control_room_base();
  r record;
begin
  select count(*) as n,
         coalesce(jsonb_agg(jsonb_build_object('label', coalesce('#' || f.reference || ' · ', '') || p.name || ' · expires ' || to_char(f.expiry_date, 'DD Mon')
                                                 || ' (promise ' || f.promised_days || ' d)',
                                               'href', coalesce('/orders/' || o.id, '/stock/batches')) order by f.created_at desc) filter (where f.rn <= 5), '[]') as ex
    into r
    from (select fb.*, row_number() over (order by fb.created_at desc) as rn from public.freshness_breaches fb where fb.created_at > now() - interval '24 hours') f
    join public.products p on p.id = f.product_id
    left join public.orders o on o.order_number = f.reference;
  if r.n > 0 then
    v := jsonb_set(v, '{items}', coalesce(v->'items', '[]'::jsonb)
           || jsonb_build_array(jsonb_build_object('kind', 'freshness', 'title', 'Sent with less freshness than promised', 'count', r.n, 'examples', r.ex)));
  end if;
  return v;
end;
$$;
grant execute on function public.admin_control_room() to authenticated;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'ai_service') then
    execute 'grant execute on function public.admin_control_room() to ai_service';
  end if;
end $$;

-- The customer's way to claim: a support issue with a full refund of the item.
insert into public.support_playbooks (category, title, customer_label, item_issue, photo_required, remedy, steps, sort_order)
values ('freshness', 'Freshness promise', 'Close to its expiry date or not fresh', true, true, '{"kind": "refund", "percent": 100}',
        E'1. Check the photo: the expiry date printed on the pack, and the delivery date.\n2. If it had fewer days left than the promise for its category, refund the item in full. No need to collect it.\n3. Note the batch in the stock page (Stock > Batches) so the store checks the rest of it.',
        (select coalesce(max(sort_order), 0) + 1 from public.support_playbooks where kind = 'customer'))
on conflict (category) do nothing;
