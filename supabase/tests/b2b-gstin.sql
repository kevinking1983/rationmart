-- B2B only after login and a GSTIN (0099): the GSTIN check character, the save path, and who can
-- read B2B shops, their items and prices (visitors and customers without a GSTIN that passes see
-- nothing; RATION's people and the shop's own people keep their access). Everything is rolled back.
\set ON_ERROR_STOP on
begin;

-- Acts as someone: null for the database itself, else a login (or the app key alone for 'anon').
create function pg_temp.act(p_sub uuid, p_role text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', case when p_role is null then '' else json_build_object('role', p_role)::text end, true);
  perform set_config('request.jwt.claim.role', coalesce(p_role, ''), true);
  perform set_config('request.jwt.claim.sub', coalesce(p_sub::text, ''), true);
end;
$$;

-- What a caller sees of one B2B shop: [shop rows, b2b_retailers rows, store_stock rows, search
-- hits, browse total, shelves, own items, own shelves, product details]. Run under the caller's role.
create function pg_temp.seen(p_shop uuid, p_item uuid) returns integer[] language sql as $$
  select array[
    (select count(*)::int from public.stores where id = p_shop),
    (select count(*)::int from public.b2b_retailers(12.97, 77.58) where id = p_shop),
    (select count(*)::int from public.store_stock where store_id = p_shop),
    (select count(*)::int from public.search_products(p_shop, 'B2B Gate Rice', 10)),
    (select (public.browse_products(p_shop) ->> 'total')::int),
    (select count(*)::int from public.store_categories(p_shop)),
    (select count(*)::int from public.products where owner_store_id = p_shop),
    (select count(*)::int from public.categories where owner_store_id = p_shop),
    (select case when public.product_details(p_shop, p_item) is null then 0 else 1 end)];
$$;
grant execute on function pg_temp.seen(uuid, uuid) to anon, authenticated;

do $$
declare
  v_shop uuid := (select id from public.stores where code = 'RT01');
  v_dark uuid := (select id from public.stores where code = 'RC01');
  v_cat uuid;
  v_shelf uuid;
  v_item uuid;
  v_cust uuid;
  v_biz uuid;
  v_old uuid;
  v_partner uuid;
  v_support uuid;
  v_rider uuid;
  v_buyer uuid;
  v_who uuid;
  v_seen integer[];
  v_none constant integer[] := array[0, 0, 0, 0, 0, 0, 0, 0, 0];
  v_err text;
  v_dark_rows integer;
  v_others integer;
  g text;
begin
  if v_shop is null or v_dark is null then
    raise exception 'seed stores missing (RT01, RC01)';
  end if;

  -- ======================================================== 1. The check character
  foreach g in array array['27AAPFU0939F1ZV', '29ABCDE1234F1ZW', '29AAGCB7383J1Z4', '33AAACH7409R1Z8', '29AABCR1234M1Z9'] loop
    if not public.gstin_valid(g) then raise exception 'a correct GSTIN was refused: %', g; end if;
  end loop;
  -- Any other last character fails; so does a mistyped digit, a swap, the wrong shape or nothing.
  for i in 1 .. 36 loop
    g := '27AAPFU0939F1Z' || substr('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ', i, 1);
    if public.gstin_valid(g) <> (g = '27AAPFU0939F1ZV') then raise exception 'check character %: %', g, public.gstin_valid(g); end if;
  end loop;
  foreach g in array array['29ABCDE1234F1Z5', '27AAPFU0938F1ZV', '27AAPUF0939F1ZV', '27aapfu0939f1zv', '27AAPFU0939F1ZV ', '27AAPFU0939F1V', '', null] loop
    if public.gstin_valid(g) then raise exception 'a wrong GSTIN passed: %', g; end if;
  end loop;

  -- ======================================================== 2. The save path
  insert into auth.users (phone) values ('919999912101') returning id into v_cust;
  insert into auth.users (phone) values ('919999912102') returning id into v_biz;
  insert into auth.users (phone) values ('919999912103') returning id into v_old;
  insert into auth.users (phone) values ('919999912104') returning id into v_partner;
  insert into auth.users (phone) values ('919999912105') returning id into v_support;
  insert into auth.users (phone) values ('919999912106') returning id into v_rider;
  insert into auth.users (phone) values ('919999912107') returning id into v_buyer;
  update public.profiles set role = 'partner' where id = v_partner;
  update public.profiles set role = 'support' where id = v_support;
  update public.profiles set role = 'rider' where id = v_rider;
  insert into public.store_members (store_id, user_id, role) values (v_shop, v_partner, 'owner');

  begin
    insert into public.business_profiles (user_id, business_name, gstin) values (v_biz, 'Gate Cafe', '29ABCDE1234F1Z5');
    raise exception 'a made-up GSTIN was saved';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'GSTIN_INVALID' then raise exception 'made-up GSTIN: %', v_err; end if;
  end;
  begin
    insert into public.business_profiles (user_id, business_name) values (v_biz, 'Gate Cafe');
    raise exception 'a profile without a GSTIN was saved';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'GSTIN_REQUIRED' then raise exception 'no GSTIN: %', v_err; end if;
  end;
  -- Typed in small letters with spaces: saved as meant.
  insert into public.business_profiles (user_id, business_name, gstin, business_type) values (v_biz, 'Gate Cafe', ' 29abcde 1234f1zw', 'tea_cafe');
  if (select gstin from public.business_profiles where user_id = v_biz) <> '29ABCDE1234F1ZW' then raise exception 'GSTIN not tidied'; end if;
  -- Changing it to a mistyped one is refused too.
  begin
    update public.business_profiles set gstin = '29ABCDE1234F1ZX' where user_id = v_biz;
    raise exception 'a mistyped GSTIN was saved';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'GSTIN_INVALID' then raise exception 'mistyped GSTIN: %', v_err; end if;
  end;
  -- A profile from before 0099 (or loaded with triggers off) with a made-up GSTIN stays as it is,
  -- but opens nothing (below).
  alter table public.business_profiles disable trigger business_profiles_gstin;
  insert into public.business_profiles (user_id, business_name, gstin) values (v_old, 'Old Traders', '29ABCDE1234F1Z5');
  alter table public.business_profiles enable trigger business_profiles_gstin;

  -- ======================================================== 3. Who sees the shop
  -- The shop's own item and shelf, and a RATION item it lists.
  insert into public.categories (name, slug, owner_store_id, is_active) values ('Gate Shelf', 'b2b-gate-shelf', v_shop, true) returning id into v_shelf;
  v_cat := (select category_id from public.products where owner_store_id is null and is_active and category_id is not null limit 1);
  insert into public.products (category_id, name, slug, unit_label, mrp, price, owner_store_id, is_active, images)
  values (v_cat, 'B2B Gate Rice', 'b2b-gate-rice', '25 kg', 150000, 140000, v_shop, true, array['https://img.test/b2b-gate-rice.jpg']) returning id into v_item;
  insert into public.product_categories (product_id, category_id) values (v_item, v_shelf) on conflict do nothing;
  insert into public.inventory (store_id, product_id, quantity, listed) values (v_shop, v_item, 40, true)
    on conflict (store_id, product_id) do update set quantity = 40, listed = true;

  -- The database itself sees everything.
  perform pg_temp.act(null, null);
  v_seen := pg_temp.seen(v_shop, v_item);
  if 0 = any (v_seen) then raise exception 'the database itself: %', v_seen; end if;

  -- A visitor (the app key, no login): nothing of the shop, but the dark store's catalogue as before.
  perform pg_temp.act(null, 'anon');
  execute 'set local role anon';
  v_seen := pg_temp.seen(v_shop, v_item);
  v_dark_rows := (select count(*) from public.store_stock where store_id = v_dark);
  execute 'reset role';
  if v_seen <> v_none then raise exception 'a visitor saw the B2B shop: %', v_seen; end if;
  -- (every product of it with a photo: customers see only those, 0108)
  if v_dark_rows = 0 or v_dark_rows <> (select count(*) from public.inventory i join public.products p on p.id = i.product_id
                                         where i.store_id = v_dark and core.has_photo(p.images)) then
    raise exception 'a visitor lost the dark store catalogue: %', v_dark_rows;
  end if;
  if public.b2b_access() then raise exception 'b2b_access for a visitor'; end if;

  -- A customer without a business profile, and one whose old GSTIN fails: nothing.
  foreach v_who in array array[v_cust, v_old] loop
    perform pg_temp.act(v_who, 'authenticated');
    execute 'set local role authenticated';
    v_seen := pg_temp.seen(v_shop, v_item);
    if (select count(*) from public.basket_suggestions(v_shop, array[v_item], 8)) > 0
       or (select count(*) from public.assistant_related(v_shop, array[v_item], 3)) > 0
       or jsonb_array_length(public.ration_plan_suggest(v_shop, 500000, 2) -> 'items') > 0 then
      raise exception 'suggestions from a shop the customer cannot see';
    end if;
    begin
      perform public.customer_stock_alert(v_shop, v_item, true);
      raise exception 'a stock alert at a hidden shop';
    exception when others then
      get stacked diagnostics v_err = message_text;
      if v_err <> 'NOT_FOUND' then raise exception 'stock alert at a hidden shop: %', v_err; end if;
    end;
    execute 'reset role';
    if v_seen <> v_none then raise exception 'a customer without a GSTIN that passes saw the shop: % %', v_who, v_seen; end if;
  end loop;

  -- With a GSTIN that passes: all of it.
  perform pg_temp.act(v_biz, 'authenticated');
  execute 'set local role authenticated';
  v_seen := pg_temp.seen(v_shop, v_item);
  execute 'reset role';
  if 0 = any (v_seen) then raise exception 'a business with a GSTIN did not see the shop: %', v_seen; end if;

  -- The shop's owner (no business profile): their own shop, not other shops.
  perform pg_temp.act(v_partner, 'authenticated');
  execute 'set local role authenticated';
  v_seen := pg_temp.seen(v_shop, v_item);
  v_others := (select count(*) from public.stores where kind = 'retailer' and id <> v_shop);
  execute 'reset role';
  -- (b2b_retailers lists shops to buy from: a business profile is needed for that.)
  if v_seen[1] = 0 or v_seen[3] = 0 or v_seen[5] = 0 or v_seen[7] = 0 or v_seen[8] = 0 or v_seen[2] <> 0 then
    raise exception 'the shop owner: %', v_seen;
  end if;
  if v_others <> 0 then raise exception 'a shop owner saw other shops: %', v_others; end if;

  -- Support and riders (RATION's people): everything.
  foreach v_who in array array[v_support, v_rider] loop
    perform pg_temp.act(v_who, 'authenticated');
    execute 'set local role authenticated';
    v_seen := pg_temp.seen(v_shop, v_item);
    execute 'reset role';
    if 0 = any (v_seen) then raise exception 'RATION''s people lost the shop: % %', v_cust, v_seen; end if;
  end loop;

  -- ======================================================== 4. Orders need a GSTIN that passes
  perform pg_temp.act(null, null);
  begin
    perform public.b2b_gstin_check(v_shop, v_old);
    raise exception 'a made-up buyer GSTIN passed the order check';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'BUYER_GSTIN_INVALID' then raise exception 'order check, made-up GSTIN: %', v_err; end if;
  end;
  begin
    perform public.b2b_gstin_check(v_shop, v_buyer);
    raise exception 'a buyer without a GSTIN passed the order check';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'BUYER_GSTIN_REQUIRED' then raise exception 'order check, no GSTIN: %', v_err; end if;
  end;
  perform public.b2b_gstin_check(v_shop, v_biz);
  perform public.b2b_gstin_check(v_dark, v_buyer);

  -- A customer keeps the shop of an order they placed there (order history), and nothing more.
  -- (An order from before: put in as the test system loads its data, with triggers off.)
  perform set_config('session_replication_role', 'replica', true);
  insert into public.orders (order_number, user_id, store_id, channel, status, address_snapshot, subtotal, total, payment_method, brand_id, legal_entity_id)
  select 'B2BGATE-1', v_buyer, s.id, 'b2b', 'cancelled', '{}'::jsonb, 0, 0, 'cod', s.brand_id, b.legal_entity_id
    from public.stores s join core.brands b on b.id = s.brand_id where s.id = v_shop;
  perform set_config('session_replication_role', 'origin', true);
  perform pg_temp.act(v_buyer, 'authenticated');
  execute 'set local role authenticated';
  v_seen := pg_temp.seen(v_shop, v_item);
  execute 'reset role';
  if v_seen <> array[1, 0, 0, 0, 0, 0, 0, 0, 0] then raise exception 'a past buyer: %', v_seen; end if;

  perform pg_temp.act(null, null);
  raise notice 'b2b-gstin: ok';
end $$;
rollback;
