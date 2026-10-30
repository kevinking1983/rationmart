-- Runs after the other tests. Category covers come from the location's own products: every cover
-- shown for a location is the photo of a product it has, a shelf whose products all leave the
-- location loses its photo, and without a location the catalogue's covers stay.
\set ON_ERROR_STOP on
do $$
declare
  v_store uuid := (select id from public.stores where code = 'RC01');
  v_shelf uuid;
  v_n integer;
begin
  if exists (select 1 from public.store_categories(v_store) c
              where c.image_url is not null
                and not exists (select 1 from public.inventory i join public.products p on p.id = i.product_id
                                 where i.store_id = v_store and p.images[1] = c.image_url)) then
    raise exception 'a cover shows a product the location does not have';
  end if;
  select count(*) into v_n from public.store_categories(v_store) where image_url is not null;
  if v_n = 0 then raise exception 'no covers at all for the location'; end if;

  -- A shelf with photos at this location: take its products away and its cover goes.
  select c.id into v_shelf from public.store_categories(v_store) c
   where c.image_url is not null and not exists (select 1 from public.categories k where k.parent_id = c.id) limit 1;
  delete from public.inventory i using public.product_categories pc
   where pc.product_id = i.product_id and pc.category_id = v_shelf and i.store_id = v_store
     and i.quantity = 0 and i.reserved = 0
     and not exists (select 1 from public.order_items oi join public.orders o on o.id = oi.order_id where oi.product_id = i.product_id and o.store_id = v_store);
  if not exists (select 1 from public.inventory i join public.product_categories pc on pc.product_id = i.product_id
                  where pc.category_id = v_shelf and i.store_id = v_store)
     and (select image_url from public.store_categories(v_store) where id = v_shelf) is not null then
    raise exception 'an empty shelf kept a cover';
  end if;

  if exists (select 1 from public.store_categories(null) c join public.categories k on k.id = c.id where c.image_url is distinct from k.image_url) then
    raise exception 'covers without a location changed';
  end if;
  raise notice 'category covers OK';
end $$;
