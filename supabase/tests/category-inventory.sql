-- Runs after smoke.sql. Categories follow each location's inventory (0064): customers see a category
-- only while the location offers something in it (out of stock still counts; not offered does not);
-- the Console sees every category; search shows only offered items; admins add RATION categories
-- and brand-new products from the inventory tab, a product only on a sub category. Rolled back.
\set ON_ERROR_STOP on
begin;
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_store uuid := (select id from public.stores where code = 'RC01');
  v_shelf uuid;
  v_parent uuid;
  v_dept uuid;
  v_n integer;
  v_word text;
  v_new_dept uuid;
  v_new_cat uuid;
  v_new_sub uuid;
  v_product uuid;
begin
  if v_admin is null or v_user is null or v_store is null then
    raise exception 'test people missing (run after smoke.sql)';
  end if;
  -- A sub category RC01 offers items in, and its parents.
  select pc.category_id into v_shelf
    from public.inventory i join public.products p on p.id = i.product_id and p.is_active and core.has_photo(p.images)  -- customers see products with a photo (0108)
    join public.product_categories pc on pc.product_id = p.id
    join public.categories c on c.id = pc.category_id and c.parent_id is not null
   where i.store_id = v_store and i.listed
   group by pc.category_id order by count(*) limit 1;
  select parent_id into v_parent from public.categories where id = v_shelf;
  select parent_id into v_dept from public.categories where id = v_parent;
  if not exists (select 1 from public.store_categories(v_store) where id = v_shelf) then
    raise exception 'an offered sub category is missing for customers';
  end if;

  -- Out of stock but offered: still visible.
  update public.inventory i set quantity = 0, reserved = 0 from public.product_categories pc
   where pc.product_id = i.product_id and pc.category_id = v_shelf and i.store_id = v_store;
  if not exists (select 1 from public.store_categories(v_store) where id = v_shelf) then
    raise exception 'an out-of-stock sub category disappeared (it must stay visible)';
  end if;

  -- Nothing offered in it: gone for customers, still there for the Console.
  update public.inventory i set listed = false from public.product_categories pc
   where pc.product_id = i.product_id and pc.category_id = v_shelf and i.store_id = v_store;
  if exists (select 1 from public.store_categories(v_store) where id = v_shelf) then
    raise exception 'a sub category with nothing offered is still shown to customers';
  end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  if not exists (select 1 from public.store_categories(v_store, true) where id = v_shelf) then
    raise exception 'the Console lost an empty sub category (it must keep every one to place items in)';
  end if;
  -- A department with nothing offered at all disappears too; one with something left stays.
  select count(*) into v_n from public.store_categories(v_store) s where s.id = v_dept;
  if v_n <> (case when exists (
       select 1 from public.inventory i join public.products p on p.id = i.product_id and p.is_active and not p.admin_hidden and core.has_photo(p.images)
         join public.product_categories pc on pc.product_id = p.id join public.categories c on c.id = pc.category_id
         left join public.categories cp on cp.id = c.parent_id
        where i.store_id = v_store and i.listed and (c.parent_id = v_dept or cp.parent_id = v_dept or c.id = v_dept)) then 1 else 0 end) then
    raise exception 'the department shows although nothing under it is offered (or the reverse)';
  end if;

  -- Search: not-offered items are not found.
  select split_part(p.name, ' ', 1) into v_word from public.products p join public.product_categories pc on pc.product_id = p.id
   where pc.category_id = v_shelf and length(split_part(p.name, ' ', 1)) >= 4 limit 1;
  if v_word is not null and exists (
       select 1 from public.search_products(v_store, v_word, 200) s join public.inventory i on i.product_id = s.id and i.store_id = v_store
        where not i.listed) then
    raise exception 'search still shows a not-offered item';
  end if;

  -- Admins: a new department › category › sub category, then a new product on the sub category.
  v_new_dept := public.admin_add_category(null, 'Test Department');
  v_new_cat := public.admin_add_category(v_new_dept, 'Test Category');
  v_new_sub := public.admin_add_category(v_new_cat, 'Test Sub');
  if public.admin_add_category(v_new_cat, 'test sub') <> v_new_sub then
    raise exception 'the same name under the same parent made a second category';
  end if;
  begin
    perform public.admin_add_category(v_new_sub, 'Too deep');
    raise exception 'a fourth level was allowed';
  exception when others then
    if sqlerrm <> 'TOO_DEEP' then raise; end if;
  end;
  begin
    perform public.admin_add_product(v_store, 'Test Pickle', '200 g', v_new_cat, 9900, 8900);
    raise exception 'a product was placed on a category that has sub categories';
  exception when others then
    if sqlerrm <> 'NEEDS_SUB_CATEGORY' then raise; end if;
  end;
  if exists (select 1 from public.store_categories(v_store) where id in (v_new_dept, v_new_cat, v_new_sub)) then
    raise exception 'empty new categories are shown to customers';
  end if;
  v_product := public.admin_add_product(v_store, 'Test Pickle', '200 g', v_new_sub, 9900, 8900, 5, 12, 'Made for the test');
  if (select quantity from public.inventory where store_id = v_store and product_id = v_product) <> 12 then
    raise exception 'the opening stock did not go in';
  end if;
  if (select owner_store_id from public.products where id = v_product) is not null then
    raise exception 'an admin''s new product must join RATION''s catalogue';
  end if;
  -- Customers see it once its photo is saved (the Console saves it just after, 0108).
  select count(*) into v_n from public.store_categories(v_store) where id in (v_new_dept, v_new_cat, v_new_sub);
  if v_n <> 0 then
    raise exception 'a new product without a photo shows its categories (% of 3)', v_n;
  end if;
  update public.products set images = array['https://img.test/test-pickle.jpg'] where id = v_product;
  select count(*) into v_n from public.store_categories(v_store) where id in (v_new_dept, v_new_cat, v_new_sub);
  if v_n <> 3 then
    raise exception 'the new product''s department, category and sub category should now show (% of 3)', v_n;
  end if;

  -- Only admins.
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform public.admin_add_category(null, 'Sneaky');
    raise exception 'a customer added a category';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  begin
    perform public.admin_add_product(v_store, 'Sneaky', '1 kg', v_new_sub, 100, 100);
    raise exception 'a customer added a product';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  raise notice 'category-inventory: ok';
end $$;
rollback;
