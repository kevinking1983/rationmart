-- 0149 (firstlist build): a first monthly list in one minute (approved 3 Dec 2026, boards FirstList-App,
-- FirstList-AppDark, FirstList-Web, WhatChanged-Household).
--
-- A new customer answers four questions (people at home; rice or wheat mostly; veg, egg or non-veg; a monthly
-- budget, optional) and gets a month's list to change. No AI: the amounts come from the per-person table the team
-- sets in Console > Words, plan and freshness (Monthly ration plan: staples), as the monthly list does today.
--
-- 1. ration_staples gains:
--    - the rice or wheat split: `grain` marks the rice line ('rice') and the atta line ('wheat'); each has an amount
--      per person for "mostly this", "half and half" and "mostly the other". Without an answer (an older app, or a
--      list saved before) the line keeps its usual per_person_month.
--    - `food`: who the line is for. 'all' (everyone), 'egg' (Egg and Non-veg homes), 'non_veg' (Non-veg homes only).
--      A non-veg month adds eggs and meat masala, never meat (fresh meat is not a monthly item).
--    - the board's starting lines and amounts (14 items for 4 people), added or changed only where the team has not
--      changed them already.
-- 2. ration_plans keeps the answers (grain, food) and the budget becomes optional (null: a full month).
-- 3. ration_plan_suggest and ration_plan_save take the two answers (old apps keep working: both are optional, and
--    the budget may be left out). Reasons read "Rice for 4 people": about the food, never about the person's habits
--    (design guide section 8).
--
-- Replaced: public.ration_plan_suggest(uuid, bigint, integer) (latest 0108) -> (uuid, bigint, integer, text, text);
--           public.ration_plan_save(text, bigint, integer, jsonb) (latest 0041) -> (text, bigint, integer, jsonb, text, text).
-- Altered:  public.ration_staples (new columns, new rows, starting values), public.ration_plans (new columns,
--           monthly_budget optional).

-- ---------------------------------------------------------------------------------------------
-- 1. The per-person table: the rice or wheat split and the egg and non-veg lines
-- ---------------------------------------------------------------------------------------------
alter table public.ration_staples
  add column grain text check (grain in ('rice', 'wheat')),
  add column grain_mostly numeric check (grain_mostly > 0),   -- per person a month when the home eats mostly this grain
  add column grain_half numeric check (grain_half > 0),       -- half and half
  add column grain_other numeric check (grain_other > 0),     -- when the home eats mostly the other grain
  add column food text not null default 'all' check (food in ('all', 'egg', 'non_veg'));

comment on column public.ration_staples.grain is 'firstlist (0149): the rice line (rice) or the atta line (wheat) of "Rice or wheat, mostly?"; null for other lines.';
comment on column public.ration_staples.food is 'firstlist (0149): all = every home; egg = Egg and Non-veg homes; non_veg = Non-veg homes only.';

-- The board's starting values for the existing lines, only where they still hold the values of 0041.
update public.ration_staples set grain = 'rice', grain_mostly = 5000, grain_half = 2500, grain_other = 2500
 where label = 'Rice' and category_slug = 'atta-rice-dal-rice' and grain is null;
update public.ration_staples set grain = 'wheat', grain_mostly = 5000, grain_half = 2500, grain_other = 1250
 where label = 'Atta' and category_slug = 'atta-rice-dal-atta' and grain is null;
update public.ration_staples set name_like = 'toor', per_person_month = 750
 where label = 'Dal' and category_slug = 'atta-rice-dal-dal' and name_like is null and per_person_month = 1000;
update public.ration_staples set label = 'Oil' where label = 'Cooking oil' and category_slug = 'oil-ghee-masala-oil';
update public.ration_staples set per_person_month = 500 where label = 'Salt' and per_person_month = 250 and base = 'g';
update public.ration_staples set per_person_month = 125 where label = 'Tea' and per_person_month = 150 and base = 'g';

-- New lines (the board's 14 items for 4 people, then the egg and non-veg lines, then ghee last, which a ₹4,500
-- budget leaves out). Each is added once; the team changes or pauses them in the Console.
insert into public.ration_staples (label, category_slug, name_like, per_person_month, base, priority, food)
select s.label, s.slug, s.name_like, s.amount, s.base, s.priority, s.food
  from (values ('Moong dal', 'atta-rice-dal-dal', 'moong', 250, 'g', 35, 'all'),
               ('Breakfast', 'atta-rice-dal-besan-sooji-maida', 'sooji', 250, 'g', 72, 'all'),
               ('Spices', 'oil-ghee-masala-gravy-mixes-pastes', 'tamarind', 125, 'g', 74, 'all'),
               ('Spices', 'oil-ghee-masala-powdered-spices', 'chilli', 50, 'g', 75, 'all'),
               ('Spices', 'oil-ghee-masala-powdered-spices', 'turmeric', 25, 'g', 76, 'all'),
               ('Eggs', 'dairy-bread-eggs-eggs', null, 7.5, 'pc', 77, 'egg'),
               ('Meat masala', 'oil-ghee-masala-non-veg-spices', 'chicken masala', 25, 'g', 78, 'non_veg'),
               ('Cleaning', 'cleaners-repellents-dishwashing-gels-bars', 'bar', 150, 'g', 85, 'all'),
               ('Ghee', 'oil-ghee-masala-desi-ghee', null, 250, 'ml', 200, 'all'))
       as s(label, slug, name_like, amount, base, priority, food)
 where not exists (select 1 from public.ration_staples x
                    where x.category_slug = s.slug and coalesce(x.name_like, '') = coalesce(s.name_like, ''));

-- ---------------------------------------------------------------------------------------------
-- 2. The saved list keeps the answers; the budget is optional
-- ---------------------------------------------------------------------------------------------
alter table public.ration_plans
  add column grain text check (grain in ('rice', 'wheat', 'both')),
  add column food text check (food in ('veg', 'egg', 'non_veg')),
  alter column monthly_budget drop not null;

-- ---------------------------------------------------------------------------------------------
-- 3. Suggest and save with the answers
-- ---------------------------------------------------------------------------------------------
-- A staple's amount per person a month for these answers (null grain: the line's usual amount).
create or replace function core.staple_per_person(p_staple public.ration_staples, p_grain text)
returns numeric language sql immutable set search_path = public as $$
  select case
           when p_staple.grain is null or p_grain is null then p_staple.per_person_month
           when p_grain = 'both' then coalesce(p_staple.grain_half, p_staple.per_person_month)
           when p_grain = p_staple.grain then coalesce(p_staple.grain_mostly, p_staple.per_person_month)
           else coalesce(p_staple.grain_other, p_staple.per_person_month)
         end;
$$;
revoke execute on function core.staple_per_person(public.ration_staples, text) from public, anon, authenticated;

-- Whether a staple belongs in this home's month (null food: an older app, the lines for everyone).
create or replace function core.staple_for_food(p_food_line text, p_food text)
returns boolean language sql immutable set search_path = public as $$
  select case p_food_line
           when 'all' then true
           when 'egg' then coalesce(p_food, 'veg') in ('egg', 'non_veg')
           when 'non_veg' then coalesce(p_food, 'veg') = 'non_veg'
           else false
         end;
$$;
revoke execute on function core.staple_for_food(text, text) from public, anon, authenticated;

drop function public.ration_plan_suggest(uuid, bigint, integer);

-- public.ration_plan_suggest: latest was 0108_no_photo_never_seen.sql. New: the two answers (p_grain, p_food);
-- the budget is optional (null or 0: a full month, nothing left out for money); two lines never pick the same
-- item; the reasons say only what the line is for ("Rice for 4 people").
create or replace function public.ration_plan_suggest(p_store_id uuid, p_budget bigint, p_people integer,
                                                      p_grain text default null, p_food text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_budget bigint := nullif(greatest(coalesce(p_budget, 0), 0), 0);
  v_left bigint := coalesce(nullif(greatest(coalesce(p_budget, 0), 0), 0), 9000000000000000000);
  v_people integer := least(greatest(coalesce(p_people, 1), 1), 20);
  v_grain text := case when p_grain in ('rice', 'wheat', 'both') then p_grain end;
  v_food text := case when p_food in ('veg', 'egg', 'non_veg') then p_food end;
  v_items jsonb := '[]'::jsonb;
  v_out jsonb := '[]'::jsonb;
  v_used uuid[] := '{}';
  v_for text := ' for ' || v_people || case when v_people = 1 then ' person' else ' people' end;
  st public.ration_staples;
  c record;
  u record;
  v_amount numeric;
  v_packs integer;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  -- A B2B shop's items only after login and a GSTIN (0099).
  if not public.can_see_store(p_store_id) then
    return jsonb_build_object('items', '[]'::jsonb, 'left_out', '[]'::jsonb, 'total', 0, 'budget', v_budget);
  end if;
  for st in select * from public.ration_staples s where s.active and core.staple_for_food(s.food, v_food) order by s.priority, s.label loop
    v_amount := core.staple_per_person(st, v_grain);
    -- Candidates in the staple's category (or its shelves), in stock here: the customer's usual first, then value.
    select x.* into c from (
      select p.id, p.name, p.unit_label, coalesce(i.price_override, p.price) as price, ua.amount,
             (select count(*) from public.real_delivered_orders(now() - interval '180 days') o join public.order_items oi on oi.order_id = o.id
               where o.user_id = v_uid and oi.product_id = p.id) as mine
        from public.products p
        join public.inventory i on i.product_id = p.id and i.store_id = p_store_id
        cross join lateral public.unit_amount(p.unit_label) ua
       where p.is_active and p.orderable and core.has_photo(p.images) and public.available(i) > 0 and ua.base = st.base and ua.amount > 0
         and not (p.id = any (v_used))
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
    v_packs := greatest(1, ceil(v_amount * v_people / c.amount)::int);
    if c.price * v_packs > v_left then
      v_packs := (v_left / c.price)::int;
    end if;
    if v_packs < 1 then
      v_out := v_out || jsonb_build_array(jsonb_build_object('label', st.label, 'why', 'Over the budget'));
      continue;
    end if;
    v_items := v_items || jsonb_build_array(jsonb_build_object('product_id', c.id, 'name', c.name, 'unit', c.unit_label, 'price', c.price, 'quantity', v_packs,
                 'reason', st.label || v_for));
    v_used := v_used || c.id;
    v_left := v_left - c.price * v_packs;
  end loop;
  -- Other things the customer buys every month (the choice comes from their buying; the words do not say so).
  for u in
    select p.id, p.name, p.unit_label, coalesce(i.price_override, p.price) as price,
           ceil(sum(oi.quantity)::numeric / greatest(1, count(distinct date_trunc('month', o.delivered_at at time zone 'Asia/Kolkata'))))::int as per_month,
           count(distinct date_trunc('month', o.delivered_at at time zone 'Asia/Kolkata')) as months
      from public.real_delivered_orders(now() - interval '180 days') o
      join public.order_items oi on oi.order_id = o.id
      join public.products p on p.id = oi.product_id
      join public.inventory i on i.product_id = p.id and i.store_id = p_store_id
     where o.user_id = v_uid and p.is_active and p.orderable and core.has_photo(p.images) and public.available(i) > 0 and not (p.id = any (v_used))
     group by p.id, p.name, p.unit_label, i.price_override, p.price
    having count(distinct date_trunc('month', o.delivered_at at time zone 'Asia/Kolkata')) >= 2
     order by months desc, sum(oi.quantity) desc
     limit 20
  loop
    continue when u.price * u.per_month > v_left;
    v_items := v_items || jsonb_build_array(jsonb_build_object('product_id', u.id, 'name', u.name, 'unit', u.unit_label, 'price', u.price, 'quantity', least(u.per_month, 20),
                 'reason', 'For the month'));
    v_left := v_left - u.price * least(u.per_month, 20);
  end loop;
  return jsonb_build_object('items', v_items, 'left_out', v_out,
                            'total', coalesce((select sum((x->>'price')::bigint * (x->>'quantity')::int) from jsonb_array_elements(v_items) x), 0),
                            'budget', v_budget);
end;
$$;
revoke execute on function public.ration_plan_suggest(uuid, bigint, integer, text, text) from public, anon;
grant execute on function public.ration_plan_suggest(uuid, bigint, integer, text, text) to authenticated;

drop function public.ration_plan_save(text, bigint, integer, jsonb);

-- public.ration_plan_save: latest was 0041_usp.sql. New: the answers are kept, and the budget may be left empty
-- (null); a budget of 0 or less is still refused.
create or replace function public.ration_plan_save(p_section text, p_budget bigint, p_people integer, p_items jsonb,
                                                   p_grain text default null, p_food text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_items jsonb;
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  if p_section not in ('ten_min', 'two_day', 'b2b') or (p_budget is not null and p_budget <= 0) or coalesce(p_people, 0) not between 1 and 20
     or (p_grain is not null and p_grain not in ('rice', 'wheat', 'both')) or (p_food is not null and p_food not in ('veg', 'egg', 'non_veg')) then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('product_id', (e->>'product_id')::uuid, 'quantity', least(greatest((e->>'quantity')::int, 1), 50))), '[]'::jsonb)
    into v_items
    from (select e from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) e limit 80) x
   where exists (select 1 from public.products p where p.id = (e->>'product_id')::uuid);
  insert into public.ration_plans (user_id, section, monthly_budget, people, items, grain, food)
  values (auth.uid(), p_section, p_budget, p_people, v_items, p_grain, p_food)
  on conflict (user_id, section) do update set monthly_budget = excluded.monthly_budget, people = excluded.people, items = excluded.items,
                                               grain = excluded.grain, food = excluded.food;
end;
$$;
revoke execute on function public.ration_plan_save(text, bigint, integer, jsonb, text, text) from public, anon;
grant execute on function public.ration_plan_save(text, bigint, integer, jsonb, text, text) to authenticated;
