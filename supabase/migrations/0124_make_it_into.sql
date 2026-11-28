-- 0124 (m-shop build, 28 Nov 2026): "Make it into" on the product page (the customer redesign,
-- mockup screen 4): the dishes of the recipe book (0119) that use this product.
--
-- Not AI: the same fixed matching as Cook tonight (core.dish_spec_matches: every word of an
-- ingredient's name starts a word of the product's name or tags, on its shelf, without its "not"
-- words). Kitchen basics (salt, oil, turmeric) are left out: every dish has them, so they say
-- nothing about this product. Dishes where it is the main ingredient come first, garnish last.
-- Catalogue only (no store, no pantry, nothing about the customer), so it is open before login like
-- dishes_list. The screen hides the row when fewer than two dishes come back.
--
-- New: public.dishes_with_product. Nothing existing is replaced or altered.

create or replace function public.dishes_with_product(p_product_id uuid, p_limit integer default 6)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_specs core.dish_spec[];
  v_out jsonb;
begin
  if p_product_id is null or not exists (select 1 from public.products p where p.id = p_product_id and p.is_active and not p.admin_hidden) then
    return '[]'::jsonb;
  end if;
  select array_agg(row(i.id::text, i.words, i.category_slug, i.not_words, i.per_person, i.unit, i.keeps_days, false)::core.dish_spec)
    into v_specs
    from public.dish_ingredients i join public.dishes d on d.id = i.dish_id
   where d.active and not i.basic;
  if v_specs is null then
    return '[]'::jsonb;
  end if;
  with hit as (
    select i.dish_id,
           bool_and(i.optional) as garnish,
           (array_agg(i.label order by i.optional, i.sort_order))[1] as uses
      from core.dish_spec_matches(v_specs) x
      join public.dish_ingredients i on i.id::text = x.key
     where x.product_id = p_product_id
     group by i.dish_id
  ), picked as (
    select h.*, d.sort_order, d.name
      from hit h join public.dishes d on d.id = h.dish_id and d.active
     order by h.garnish, d.sort_order, d.name
     limit greatest(1, least(coalesce(p_limit, 6), 12))
  )
  select coalesce(jsonb_agg(core.dish_card(d) || jsonb_build_object('uses', p.uses, 'garnish', p.garnish)
                            order by p.garnish, p.sort_order, p.name), '[]'::jsonb)
    into v_out
    from picked p join public.dishes d on d.id = p.dish_id;
  return v_out;
end;
$$;
comment on function public.dishes_with_product(uuid, integer) is
  'Make it into (product page, 0124): active recipe-book dishes whose non-basic ingredients match the product, main ingredient first. Fixed rules, not AI; catalogue only.';

-- Catalogue-like, as dishes_list (0119): the website and the apps show it before login too.
revoke execute on function public.dishes_with_product(uuid, integer) from public;
grant execute on function public.dishes_with_product(uuid, integer) to anon, authenticated, service_role;
