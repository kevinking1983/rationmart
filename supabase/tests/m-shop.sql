-- Runs after the other tests (m-shop build, 0124). "Make it into" on the product page: the recipe
-- book's dishes that use a product, by the same fixed matching as Cook tonight (not AI). Toor dal
-- makes sambar and pappu; salt (a kitchen basic in every dish) makes nothing; a switched-off dish
-- never shows; it answers before login; an unknown or hidden product gets nothing. Rolled back.
\set ON_ERROR_STOP on
begin;
do $$
declare
  v_dal uuid := (select id from public.products where name = 'Toor Dal' and owner_store_id is null and is_active order by created_at limit 1);
  v_salt uuid := (select p.id from public.products p
                   where p.is_active and p.owner_store_id is null and core.dish_words(p.name) @> array['salt']
                     and not core.dish_words(p.name) && array['rock', 'black', 'pink']
                   order by p.created_at limit 1);
  v_sambar uuid := (select id from public.dishes where slug = 'sambar');
  v jsonb;
  v_slugs text[];
begin
  if v_dal is null or v_sambar is null then
    raise exception 'test data missing (run after the seeds)';
  end if;

  -- 1. Toor dal: sambar and pappu among its dishes, with the ingredient it is used as; at most the limit.
  v := public.dishes_with_product(v_dal, 6);
  v_slugs := array(select e->>'slug' from jsonb_array_elements(v) e);
  if not (v_slugs @> array['sambar', 'pappu']) then
    raise exception 'toor dal should make sambar and pappu: %', v_slugs;
  end if;
  if (select e->>'uses' from jsonb_array_elements(v) e where e->>'slug' = 'sambar') <> 'Toor dal' then
    raise exception 'sambar should use it as Toor dal: %', v;
  end if;
  if (select bool_or((e->>'garnish')::boolean) from jsonb_array_elements(v) e where e->>'slug' in ('sambar', 'pappu')) then
    raise exception 'toor dal is a main ingredient, not garnish: %', v;
  end if;
  if not (v->0 ?& array['dish_id', 'name', 'short_line', 'serves', 'minutes', 'photo_url', 'is_veg']) then
    raise exception 'a dish card should carry the card fields: %', v->0;
  end if;
  if jsonb_array_length(public.dishes_with_product(v_dal, 1)) <> 1 then
    raise exception 'the limit should hold';
  end if;

  -- 2. A kitchen basic says nothing about the product: salt makes no dish.
  if v_salt is not null and jsonb_array_length(public.dishes_with_product(v_salt, 6)) <> 0 then
    raise exception 'salt is a kitchen basic and should make no dish: %', public.dishes_with_product(v_salt, 6);
  end if;

  -- 3. A switched-off dish never shows.
  update public.dishes set active = false where id = v_sambar;
  v_slugs := array(select e->>'slug' from jsonb_array_elements(public.dishes_with_product(v_dal, 12)) e);
  if 'sambar' = any (v_slugs) then
    raise exception 'a switched-off dish showed: %', v_slugs;
  end if;
  update public.dishes set active = true where id = v_sambar;

  -- 4. Nothing for an unknown product, none given, or a product taken off the shop.
  if public.dishes_with_product(gen_random_uuid(), 6) <> '[]'::jsonb or public.dishes_with_product(null, 6) <> '[]'::jsonb then
    raise exception 'an unknown product should get no dishes';
  end if;
  update public.products set admin_hidden = true where id = v_dal;
  if public.dishes_with_product(v_dal, 6) <> '[]'::jsonb then
    raise exception 'a hidden product should get no dishes';
  end if;

  -- 5. Open before login (like the recipe book), and only to read.
  if not has_function_privilege('anon', 'public.dishes_with_product(uuid, integer)', 'execute') then
    raise exception 'dishes_with_product should be open before login';
  end if;
  if (select provolatile from pg_proc where oid = 'public.dishes_with_product(uuid, integer)'::regprocedure) <> 's' then
    raise exception 'dishes_with_product should only read';
  end if;
  raise notice 'm-shop: ok';
end $$;
rollback;
