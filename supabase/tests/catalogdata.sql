-- Runs after smoke.sql (catalogdata build, 0106). The GST rates since 22 Sep 2025: every product at 0, 5,
-- 18 or 40 %, and 12 % or 28 % refused everywhere (the products table, a shop's own item, a store's own
-- new product, the CSV import); the catalogue's new rates in the seed; Electral ORS as one sachet and a
-- box of 10. Rolled back.
\set ON_ERROR_STOP on
begin;
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_store uuid := (select id from public.stores where code = 'RC01');
  v_shop uuid := (select id from public.stores where code = 'RT01');
  v_sub uuid;
  v_cat uuid;
  v_id uuid;
  v_res jsonb;
  v_rate numeric;
begin
  if v_admin is null or v_store is null or v_shop is null then
    raise exception 'test people or stores missing (run after smoke.sql)';
  end if;

  -- 1. Only the new rates in the products table.
  if exists (select 1 from public.products where tax_rate not in (0, 5, 18, 40)) then
    raise exception 'products at a rate that no longer exists: %', (select string_agg(slug || ' ' || tax_rate, ', ') from public.products where tax_rate not in (0, 5, 18, 40));
  end if;
  begin
    update public.products set tax_rate = 12 where slug = 'lays-salted-potato-chips-52g';
    raise exception 'expected the products_tax_rate_gst check';
  exception when check_violation then
    if sqlerrm not like '%products_tax_rate_gst%' then raise; end if;
  end;
  begin
    update public.products set tax_rate = 28 where slug = 'coca-cola-soft-drink-750ml';
    raise exception 'expected the products_tax_rate_gst check';
  exception when check_violation then
    null;
  end;

  -- 2. The catalogue's new rates (from memory; docs/gst-rates-sheet.md).
  for v_id, v_rate in
    select p.id, v.rate from (values
      ('lays-salted-potato-chips-52g', 5), ('haldirams-aloo-bhujia-400g', 5), ('amul-ghee-1l', 5), ('amul-butter-100g', 5),
      ('coca-cola-soft-drink-750ml', 40), ('red-bull-energy-drink-250ml', 40), ('schweppes-tonic-water-300ml', 40),
      ('colgate-toothpaste-200g', 5), ('lux-soap-4x100g', 5), ('sunsilk-shampoo-340ml', 5), ('ponds-talcum-powder-200g', 5),
      ('amul-vanilla-ice-cream-tub-1l', 5), ('prasuma-chicken-sausages-250g', 5), ('weikfield-corn-flour-500g', 5),
      ('amul-uht-milk-1l', 0), ('amul-paneer-200g', 0), ('classmate-ruled-notebook-pack-of-6', 0),
      ('surf-excel-detergent-powder-1kg', 18), ('philips-mixer-grinder-1pc', 18), ('toor-dal', 0)
    ) as v(slug, rate) join public.products p on p.slug = v.slug
  loop
    if (select tax_rate from public.products where id = v_id) <> v_rate then
      raise exception '% should be at % %%', (select slug from public.products where id = v_id), v_rate;
    end if;
  end loop;
  if (select count(*) from public.products where slug in ('lays-salted-potato-chips-52g', 'coca-cola-soft-drink-750ml', 'amul-uht-milk-1l', 'toor-dal')) <> 4 then
    raise exception 'catalogue products missing from the seed';
  end if;

  -- 3. Electral ORS: one sachet and a box of 10, each with its own MRP, the same name and brand (one
  --    product with two sizes once Sizes > Find groups groups them).
  if (select string_agg(unit_label || ':' || mrp || ':' || price || ':' || tax_rate::int, ',' order by mrp)
        from public.products where slug in ('electral-ors-powder-1sachet', 'electral-ors-powder-pack-of-10')) <> '1 sachet:2400:2300:5,Pack of 10:24000:23000:5' then
    raise exception 'Electral sizes wrong: %', (select string_agg(slug || ' ' || unit_label || ' ' || mrp, ', ') from public.products where slug like 'electral-ors-powder-%');
  end if;
  if (select count(distinct (name, brand_id, category_id)) from public.products where slug in ('electral-ors-powder-1sachet', 'electral-ors-powder-pack-of-10')) <> 1 then
    raise exception 'Electral sizes should share name, brand and shelf';
  end if;

  perform set_config('request.jwt.claim.sub', v_admin::text, true);

  -- 4. A store's own new product (0103's admin_add_product): 40 % taken, 12 % and 28 % refused.
  select c.id into v_sub from public.categories c
   where c.owner_store_id is null and c.parent_id is not null and not exists (select 1 from public.categories k where k.parent_id = c.id)
   order by c.slug limit 1;
  v_id := public.admin_add_product(v_store, 'GST Test Cola', '300 ml', v_sub, 4000, 4000, 40, 0, 'A test drink for the GST rates.');
  if (select tax_rate from public.products where id = v_id) <> 40 then raise exception 'admin_add_product should take 40 %%'; end if;
  begin
    perform public.admin_add_product(v_store, 'GST Test Namkeen', '200 g', v_sub, 5000, 5000, 12, 0, null);
    raise exception 'expected BAD_TAX_RATE';
  exception when others then
    if sqlerrm <> 'BAD_TAX_RATE' then raise; end if;
  end;
  begin
    perform public.admin_add_product(v_store, 'GST Test Soda', '300 ml', v_sub, 5000, 5000, 28, 0, null);
    raise exception 'expected BAD_TAX_RATE';
  exception when others then
    if sqlerrm <> 'BAD_TAX_RATE' then raise; end if;
  end;

  -- 5. A shop's own item (partner_add_item, partner_update_item): the same rates.
  select id into v_cat from public.categories where owner_store_id is null and parent_id is not null order by slug limit 1;
  v_id := public.partner_add_item(v_shop, 'GST Test Energy Drink', '250 ml', v_cat, 12500, 12000, 40, 3);
  if (select tax_rate from public.products where id = v_id) <> 40 then raise exception 'partner_add_item should take 40 %%'; end if;
  begin
    perform public.partner_add_item(v_shop, 'GST Test Chips', '50 g', v_cat, 2000, 2000, 12);
    raise exception 'expected BAD_TAX_RATE';
  exception when others then
    if sqlerrm <> 'BAD_TAX_RATE' then raise; end if;
  end;
  perform public.partner_update_item(v_id, 'GST Test Energy Drink', '250 ml', 12500, 11500, 18, null, true);
  if (select (tax_rate, price) from public.products where id = v_id) <> (18::numeric(5,2), 11500::bigint) then raise exception 'partner_update_item should save 18 %%'; end if;
  begin
    perform public.partner_update_item(v_id, 'GST Test Energy Drink', '250 ml', 12500, 11500, 28, null, true);
    raise exception 'expected BAD_TAX_RATE';
  exception when others then
    if sqlerrm <> 'BAD_TAX_RATE' then raise; end if;
  end;

  -- 6. The CSV import: a row at 12 % is reported (the table's check), the others go in.
  v_res := public.staff_import_products(jsonb_build_array(
    jsonb_build_object('row', 2, 'slug', 'gst-test-glucose-1sachet', 'name', 'GST Test Glucose', 'subcategories', jsonb_build_array('drinks-juices-hydration-drinks'),
      'unit_label', '1 sachet', 'mrp', 2400, 'price', 2400, 'tax_rate', 5),
    jsonb_build_object('row', 3, 'slug', 'gst-test-namkeen-200g', 'name', 'GST Test Namkeen', 'subcategories', jsonb_build_array('drinks-juices-hydration-drinks'),
      'unit_label', '200 g', 'mrp', 5000, 'price', 5000, 'tax_rate', 12)), null);
  if (v_res->>'created')::int <> 1 or jsonb_array_length(v_res->'errors') <> 1
     or v_res->'errors'->0->>'message' not like '%products_tax_rate_gst%' or (v_res->'errors'->0->>'row')::int <> 3 then
    raise exception 'import result unexpected: %', v_res;
  end if;
end $$;
rollback;
