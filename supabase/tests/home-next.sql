-- Runs after smoke.sql (home build, 0148). The intelligent Home in two prepared packages. Rolled back.
--   A. The hero's day in India time (festival, then new month 1st to 5th, then 7 to 10 am, then weekends).
--   B. Pack sizes from labels and the labels' sentence.
--   C. The store's package: its places from our own little store (fresh, kitchen, big packs, new,
--      regional, something different, good value, brands), the chips, the 2-day line, open to visitors.
--   D. Nothing personal in it: built for a customer it is the same package, with none of their data.
--   E. "Nothing changed": the version sent back gives one line; another version the whole package.
--   F. The rebuild: a price change marks the store, at most once a minute, then the new price; a
--      catalogue change marks every store; the timed backstop; the minute job.
--   G. The customer's package: login only; the arrangement once a day (category order, rows,
--      items) from what they buy, view and search; kitchen basics and still on the shelf live;
--      "nothing changed"; cleared with the shopping history; a new customer; personal suggestions off.
--   H. Console: admins only; the new settings and word lists; the hero words; rebuild now.
\set ON_ERROR_STOP on
begin;

create function pg_temp.home_order(p_user uuid, p_store uuid, p_at timestamptz, p_items uuid[])
returns uuid language plpgsql as $$
declare
  v_id uuid;
  x uuid;
begin
  insert into public.orders (user_id, store_id, address_snapshot, status, payment_method, subtotal, discount, total, created_at, delivered_at, channel)
  values (p_user, p_store, '{"city": "Test"}', 'delivered', 'cod', 1000, 0, 1000, p_at, p_at + interval '9 minutes', 'ten_min')
  returning id into v_id;
  foreach x in array p_items loop
    insert into public.order_items (order_id, product_id, name, unit_label, quantity, unit_price, mrp, line_total)
    values (v_id, x, 'Item', '1 pc', 1, 1000, 1000, 1000);
  end loop;
  return v_id;
end;
$$;

do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_new uuid := (select id from public.profiles where phone = '919999900082');
  v_phone text := (select phone from public.profiles where phone = '919999900001');
  v_rice_cat uuid := (select id from public.categories where slug = 'atta-rice-dal-rice');
  v_veg_cat uuid := (select id from public.categories where slug = 'vegetables-fruits-fresh-vegetables');
  v_snack_cat uuid := (select id from public.categories where slug = 'chips-namkeen-chips-wafers');
  v_millet_cat uuid := (select id from public.categories where slug = 'atta-rice-dal-millet-other-flours');
  v_brand uuid;
  v_store uuid;
  v_src text;
  p uuid[] := '{}';
  v_rice uuid; v_bigrice uuid; v_ragi uuid; v_jowar uuid; v_foxtail uuid; v_gongura uuid; v_chips uuid; v_chips2 uuid; v_tomato uuid;
  v_pkg jsonb;
  v_pkg2 jsonb;
  v_ver text;
  v_built timestamptz;
  v_me jsonb;
  v_err text;
  v_place jsonb;
  i integer;
begin
  if v_admin is null or v_user is null or v_new is null or v_rice_cat is null or v_veg_cat is null or v_snack_cat is null or v_millet_cat is null then
    raise exception 'test data missing (run after smoke.sql)';
  end if;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);

  -- ============================================================ A. The hero's day (India time)
  -- 1 Dec 2026 is a Tuesday: the 1st to the 5th are a new month, mornings included.
  if core.home_day_kind('2026-11-30 18:30:00+00', null, 7) <> 'new_month' then raise exception 'A1: 1 Dec 00:00 India is a new month'; end if;
  if core.home_day_kind('2026-11-30 18:29:59+00', null, 7) <> 'other' then raise exception 'A2: 30 Nov 23:59 India (a Monday) is another day'; end if;
  if core.home_day_kind('2026-12-05 18:29:59+00', null, 7) <> 'new_month' then raise exception 'A3: 5 Dec 23:59 India is still a new month'; end if;
  if core.home_day_kind('2026-12-05 18:30:00+00', null, 7) <> 'weekend' then raise exception 'A4: 6 Dec 00:00 India is a Sunday'; end if;
  if core.home_day_kind('2026-12-03 02:00:00+00', null, 7) <> 'new_month' then raise exception 'A5: a new month comes before the morning'; end if;
  -- 8 Dec, a Tuesday: 7:00 to 9:59 is the morning.
  if core.home_day_kind('2026-12-08 01:29:59+00', null, 7) <> 'other' then raise exception 'A6: 6:59 am is not the morning'; end if;
  if core.home_day_kind('2026-12-08 01:30:00+00', null, 7) <> 'morning' then raise exception 'A7: 7:00 am is the morning'; end if;
  if core.home_day_kind('2026-12-08 04:29:59+00', null, 7) <> 'morning' then raise exception 'A8: 9:59 am is still the morning'; end if;
  if core.home_day_kind('2026-12-08 04:30:00+00', null, 7) <> 'other' then raise exception 'A9: 10:00 am is no longer the morning'; end if;
  -- 12 Dec, a Saturday: the morning comes before the weekend; later it is the weekend.
  if core.home_day_kind('2026-12-12 02:00:00+00', null, 7) <> 'morning' then raise exception 'A10: a Saturday morning is the morning'; end if;
  if core.home_day_kind('2026-12-12 08:00:00+00', null, 7) <> 'weekend' then raise exception 'A11: a Saturday afternoon is the weekend'; end if;
  -- A festival within the week comes first; eight days away it does not; on the day itself it does.
  if core.home_day_kind('2026-12-02 02:00:00+00', '2026-12-09', 7) <> 'festival' then raise exception 'A12: a festival week comes before the new month'; end if;
  if core.home_day_kind('2026-12-02 02:00:00+00', '2026-12-10', 7) <> 'new_month' then raise exception 'A13: eight days away is not the festival week'; end if;
  if core.home_day_kind('2026-12-09 17:00:00+00', '2026-12-09', 7) <> 'festival' then raise exception 'A14: the festival day itself'; end if;
  if core.home_day_kind('2026-12-09 18:30:00+00', '2026-12-09', 7) = 'festival' then raise exception 'A15: the day after (India) is no longer the festival'; end if;

  -- ============================================================ B. Sizes and words
  if core.home_pack_grams('26 kg', null) is distinct from 26000 or core.home_pack_grams('5 L', null) is distinct from 5000
     or core.home_pack_grams('4 x 100 g', null) is distinct from 400 or core.home_pack_grams('500 ml', null) is distinct from 500
     or core.home_pack_grams('1.5 kg', null) is distinct from 1500 or core.home_pack_grams('12 pcs', 900) is distinct from 900
     or core.home_pack_grams('12 pcs', null) is not null or core.home_pack_grams('5 kgs pack', null) is distinct from 5000
     or core.home_pack_grams('1 kilogram', null) is not null then
    raise exception 'B1: pack sizes';
  end if;
  if core.home_join_labels(array['Til', 'Jaggery', 'Fresh oil']) <> 'Til, jaggery and fresh oil' or core.home_join_labels(array['Milk']) <> 'Milk' then
    raise exception 'B2: the labels as a sentence: %', core.home_join_labels(array['Til', 'Jaggery', 'Fresh oil']);
  end if;

  -- ============================================================ C. The store's package
  update public.home_row_settings set row_min_items = 2, new_days = 7;
  insert into public.brands (name, slug) values ('Home Test Farms', 'home-test-farms') returning id into v_brand;
  insert into public.stores (name, code, address, lat, lng, service_radius_m, price_area)
  values ('Home Test Dark', 'HOME1', '1 Shelf Street', 23.0, 88.0, 3000, 'hyderabad') returning id into v_store;
  v_src := v_store::text;
  insert into public.products (category_id, brand_id, name, slug, unit_label, mrp, price, images, tags) values
    (v_rice_cat, v_brand, 'Home Sona Masoori Rice', 'home-t-rice', '5 kg', 40000, 36000, array['https://img.test/h1.jpg'], '{}') returning id into v_rice;
  insert into public.products (category_id, brand_id, name, slug, unit_label, mrp, price, images, tags) values
    (v_rice_cat, v_brand, 'Home Big Rice', 'home-t-bigrice', '26 kg', 160000, 148000, array['https://img.test/h2.jpg'], '{}') returning id into v_bigrice;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, images, tags) values
    (v_millet_cat, 'Home Ragi Flour', 'home-t-ragi', '1 kg', 8000, 7800, array['https://img.test/h3.jpg'], '{}') returning id into v_ragi;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, images, tags) values
    (v_millet_cat, 'Home Jowar Atta', 'home-t-jowar', '1 kg', 7000, 6800, array['https://img.test/h4.jpg'], '{}') returning id into v_jowar;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, images, tags) values
    (v_millet_cat, 'Home Foxtail Grain', 'home-t-foxtail', '1 kg', 11000, 11000, array['https://img.test/h5.jpg'], '{}') returning id into v_foxtail;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, images, tags) values
    (v_rice_cat, 'Home Gongura Pickle', 'home-t-gongura', '300 g', 12000, 12000, array['https://img.test/h6.jpg'], array['andhra pickle']) returning id into v_gongura;
  insert into public.products (category_id, brand_id, name, slug, unit_label, mrp, price, images, tags) values
    (v_snack_cat, v_brand, 'Home Chips Salted', 'home-t-chips', '90 g', 2000, 2000, array['https://img.test/h7.jpg'], '{}') returning id into v_chips;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, images, tags) values
    (v_snack_cat, 'Home Chips Masala', 'home-t-chips2', '90 g', 2000, 2000, array['https://img.test/h8.jpg'], '{}') returning id into v_chips2;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, images, tags, shelf_life_days) values
    (v_veg_cat, 'Home Tomato', 'home-t-tomato', '1 kg', 4000, 3200, array['https://img.test/h9.jpg'], '{}', 3) returning id into v_tomato;
  insert into public.brands (name, slug) values ('Home Test Mills', 'home-test-mills') returning id into v_brand;
  update public.products set brand_id = v_brand where id in (v_ragi, v_jowar);
  p := array[v_rice, v_bigrice, v_ragi, v_jowar, v_foxtail, v_gongura, v_chips, v_chips2, v_tomato];
  insert into public.product_categories (product_id, category_id) select id, category_id from public.products where id = any (p) on conflict do nothing;
  insert into public.inventory (store_id, product_id, quantity, listed) select v_store, x, 20, true from unnest(p) x;

  -- Visitors may read it (no login).
  v_pkg := public.home_store(v_src);
  if v_pkg->>'kind' <> 'store' or (v_pkg->>'format')::int <> 1 or v_pkg->>'section' <> 'ten_min' or v_pkg->>'city' <> 'Hyderabad' or v_pkg->>'version' is null then
    raise exception 'C1: the package head: %', v_pkg - 'categories' - 'places' - 'hero';
  end if;
  if not exists (select 1 from jsonb_array_elements(v_pkg->'categories') c where c->>'slug' = 'atta-rice-dal') then
    raise exception 'C2: the categories of the store';
  end if;
  select p2 into v_place from jsonb_array_elements(v_pkg->'places') p2 where p2->>'kind' = 'big_packs';
  if v_place is null or v_place->'items'->0->>'id' <> v_bigrice::text or (v_place->'items'->0->>'pack_g')::int <> 26000
     or v_place->>'subtitle' <> 'Sizes for a family''s month' then
    raise exception 'C3: big packs (the 26 kg first, only 2 kg and up): %', v_place;
  end if;
  if exists (select 1 from jsonb_array_elements(v_place->'items') x where x->>'id' = v_ragi::text)
     or not exists (select 1 from jsonb_array_elements(v_place->'items') x where x->>'id' = v_rice::text) then
    raise exception 'C3b: a 5 kg pack is big, a 1 kg one is not';
  end if;
  select p2 into v_place from jsonb_array_elements(v_pkg->'places') p2 where p2->>'kind' = 'different';
  if v_place is null or jsonb_array_length(v_place->'items') <> 3 or v_place->>'title' <> 'Something different this week.' then
    raise exception 'C4: something different (millets and new tastes): %', v_place;
  end if;
  select p2 into v_place from jsonb_array_elements(v_pkg->'places') p2 where p2->>'kind' = 'regional';
  if v_place is not null and not exists (select 1 from jsonb_array_elements(v_place->'items') x where x->>'id' = v_gongura::text) then
    raise exception 'C5: the city''s favourites hold the gongura';
  end if;
  if v_place is null and exists (select 1 from core.home_shelf(v_store) h where core.home_words_match(h.name, h.tags, (core.home_rows()).regional_words) having count(*) >= 2) then
    raise exception 'C5b: the city''s favourites are missing';
  end if;
  select p2 into v_place from jsonb_array_elements(v_pkg->'places') p2 where p2->>'kind' = 'deals';
  if v_place is null or v_place->'items'->0->>'id' <> v_tomato::text or (v_place->'items'->0->>'off_pct')::int <> 20 or v_place->>'title' <> 'Good value this week.' then
    raise exception 'C6: good value, biggest discount first: %', v_place;
  end if;
  select p2 into v_place from jsonb_array_elements(v_pkg->'places') p2 where p2->>'kind' = 'new';
  if v_place is null or jsonb_array_length(v_place->'items') < 9 then
    raise exception 'C7: new on the shelves';
  end if;
  select p2 into v_place from jsonb_array_elements(v_pkg->'places') p2 where p2->>'kind' = 'brands';
  if v_place is null or v_place->'items'->0->>'name' <> 'Home Test Farms' or jsonb_array_length(v_place->'items'->0->'products') <> 2 then
    raise exception 'C8: brands on the shelf with two products each: %', v_place;
  end if;
  if exists (select 1 from jsonb_array_elements(v_pkg->'places') p2 where p2->>'kind' in ('popular', 'combos')) then
    raise exception 'C9: rows without orders behind them hide';
  end if;
  if v_pkg->'chips'->0->>'label' <> 'Monthly essentials' or not exists (select 1 from jsonb_array_elements(v_pkg->'chips') c where c->>'label' = 'Big packs') then
    raise exception 'C10: the chips: %', v_pkg->'chips';
  end if;
  if v_pkg->>'two_day_line' <> 'Delivery is free on every 2-day order.' then
    raise exception 'C11: the 2-day line follows Pricing and margins: %', v_pkg->>'two_day_line';
  end if;
  if v_pkg->'hero'->'days'->'new_month'->>'title' <> 'New month, fresh shelves.' or jsonb_array_length(v_pkg->'hero'->'days'->'new_month'->'tiles') <> 4
     or v_pkg->'hero'->'days'->'other'->>'title' <> 'Kitchen basics, a tap away.' or (v_pkg->'hero'->>'week_days')::int <> 7 then
    raise exception 'C12: the hero''s days: %', v_pkg->'hero';
  end if;
  -- An unknown store or a made-up source is refused.
  begin
    perform public.home_store(gen_random_uuid()::text);
    raise exception 'C13: an unknown store';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'NOT_FOUND' then raise; end if;
  end;
  begin
    perform public.home_store('select 1');
    raise exception 'C14: a made-up source';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'NOT_FOUND' then raise; end if;
  end;
  if not has_function_privilege('anon', 'public.home_store(text, text)', 'execute') or has_function_privilege('anon', 'public.home_personal(text, text)', 'execute') then
    raise exception 'C15: the store package is open to visitors, the personal one is not';
  end if;

  -- ============================================================ D. Nothing personal in the store's package
  perform pg_temp.home_order(v_user, v_store, now() - interval '3 days', array[v_rice, v_chips]);
  insert into public.product_views (user_id, product_id) values (v_user, v_ragi);
  delete from public.home_store_packages where source = v_src;
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  v_pkg := public.home_store(v_src);
  perform set_config('request.jwt.claim.sub', '', true);
  if v_pkg::text like '%' || v_user::text || '%' or v_pkg::text like '%' || v_phone || '%' then
    raise exception 'D1: the store package holds the customer';
  end if;
  if auth.uid() is not null then
    raise exception 'D2: the caller is set back after building';
  end if;
  v_ver := v_pkg->>'version';
  -- Built again with nobody: the same package.
  delete from public.home_store_packages where source = v_src;
  v_pkg2 := public.home_store(v_src);
  if v_pkg2->>'version' <> v_ver then
    raise exception 'D3: a customer''s build and nobody''s are the same package';
  end if;
  -- The customer's own login survives a build they caused.
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  delete from public.home_store_packages where source = v_src;
  perform public.home_store(v_src);
  if auth.uid() is distinct from v_user then
    raise exception 'D4: the login comes back after the build';
  end if;
  perform set_config('request.jwt.claim.sub', '', true);

  -- ============================================================ E. "Nothing changed"
  v_pkg := public.home_store(v_src, v_ver);
  if v_pkg <> jsonb_build_object('unchanged', true, 'version', v_ver) then
    raise exception 'E1: the same version gives one line: %', v_pkg;
  end if;
  v_pkg := public.home_store(v_src, 'an-old-version');
  if v_pkg->>'version' <> v_ver or v_pkg->'places' is null then
    raise exception 'E2: another version gives the whole package';
  end if;

  -- ============================================================ F. The rebuild
  update public.inventory set price_override = 30000 where store_id = v_store and product_id = v_rice;
  if (select dirty_at from public.home_store_packages where source = v_src) is null then
    raise exception 'F1: a price change marks the store';
  end if;
  -- Built under a minute ago: the old package meanwhile.
  if public.home_store(v_src)->>'version' <> v_ver then
    raise exception 'F2: at most once a minute';
  end if;
  update public.home_store_packages set built_at = now() - interval '61 seconds' where source = v_src;
  v_pkg := public.home_store(v_src);
  if v_pkg->>'version' = v_ver or (select dirty_at from public.home_store_packages where source = v_src) is not null then
    raise exception 'F3: rebuilt after the minute';
  end if;
  if not exists (select 1 from jsonb_array_elements(v_pkg->'places') p2, jsonb_array_elements(p2->'items') x
                  where x->>'id' = v_rice::text and (x->>'price')::bigint = 30000) then
    raise exception 'F4: the new price is in the package';
  end if;
  v_ver := v_pkg->>'version';
  -- Out of stock: gone from the rows.
  update public.inventory set quantity = 0 where store_id = v_store and product_id = v_chips2;
  update public.home_store_packages set built_at = now() - interval '61 seconds' where source = v_src;
  v_pkg := public.home_store(v_src);
  if exists (select 1 from jsonb_array_elements(v_pkg->'places') p2, jsonb_array_elements(p2->'items') x where x->>'id' = v_chips2::text) then
    raise exception 'F5: an item out of stock leaves the rows';
  end if;
  -- A change elsewhere in the store that Home does not show (the bin) marks nothing.
  update public.inventory set bin = 'A1' where store_id = v_store and product_id = v_rice;
  if (select dirty_at from public.home_store_packages where source = v_src) is not null then
    raise exception 'F6: the bin is not on Home';
  end if;
  -- A catalogue change marks every store.
  update public.products set name = 'Home Tomato Fresh' where id = v_tomato;
  if (select dirty_at from public.home_store_packages where source = v_src) is null then
    raise exception 'F7: a product change marks every store';
  end if;
  -- The minute job builds what is due; the timed backstop rebuilds even with no change.
  update public.home_store_packages set built_at = now() - interval '2 minutes' where source = v_src;
  i := public.run_home_packages();
  if i < 1 or (select dirty_at from public.home_store_packages where source = v_src) is not null then
    raise exception 'F8: the minute job';
  end if;
  if core.home_store_due((select h from public.home_store_packages h where source = v_src)) then
    raise exception 'F9: just built is not due';
  end if;
  update public.home_store_packages set built_at = now() - interval '31 minutes' where source = v_src;
  if not core.home_store_due((select h from public.home_store_packages h where source = v_src)) then
    raise exception 'F10: the backstop after 30 minutes';
  end if;

  -- ============================================================ G. The customer's package
  begin
    perform public.home_personal(v_src);
    raise exception 'G1: login only';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'UNAUTHENTICATED' then raise; end if;
  end;
  insert into public.analytics_events (user_id, session_id, app, event, query, created_at) values (v_user, 'home-test-1', 'app', 'search', 'chips', now() - interval '1 day');
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  v_me := public.home_personal(v_src);
  if v_me->>'kind' <> 'personal' or (v_me->>'new_customer')::boolean or v_me->>'version' is null then
    raise exception 'G2: a returning customer''s package: %', v_me - 'places';
  end if;
  -- Bought rice and chips, viewed ragi, searched chips: the kitchen first, then snacks.
  if v_me->'category_order'->>0 <> 'grocery-kitchen' or v_me->'category_order'->>1 <> 'snacks-drinks' then
    raise exception 'G3: the category groups by what they buy, view and search: %', v_me->'category_order';
  end if;
  if v_me->'tile_order'->'grocery-kitchen'->>0 <> 'atta-rice-dal' then
    raise exception 'G4: the tiles in a group: %', v_me->'tile_order'->'grocery-kitchen';
  end if;
  select p2 into v_place from jsonb_array_elements(v_me->'places') p2 where p2->>'kind' = 'kitchen';
  if v_place is null or not exists (select 1 from jsonb_array_elements(v_place->'items') x where x->>'id' = v_rice::text and (x->>'price')::bigint = 30000) then
    raise exception 'G5: kitchen basics from their regulars, at today''s price: %', v_place;
  end if;
  -- Still on the shelf: viewed, not bought (one item: under the row's minimum of 2, so it hides).
  insert into public.product_views (user_id, product_id) values (v_user, v_jowar);
  v_me := public.home_personal(v_src);
  select p2 into v_place from jsonb_array_elements(v_me->'places') p2 where p2->>'kind' = 'still';
  if v_place is null or jsonb_array_length(v_place->'items') <> 2 or exists (select 1 from jsonb_array_elements(v_place->'items') x where x->>'id' = v_rice::text) then
    raise exception 'G6: still on the shelf (looked at, not bought): %', v_place;
  end if;
  -- The store's rows: their categories' items first.
  if v_me->'order'->'big_packs'->>0 is null or v_me->'place_order'->>0 <> 'kitchen' then
    raise exception 'G7: the rows and their items arranged: %', v_me->'place_order';
  end if;
  -- Something different: never what they bought.
  select p2 into v_place from jsonb_array_elements(v_me->'places') p2 where p2->>'kind' = 'different';
  if v_place is null or exists (select 1 from jsonb_array_elements(v_place->'items') x where x->>'id' = any (array[v_rice::text, v_chips::text])) then
    raise exception 'G8: something different for them';
  end if;
  -- Once a day: the arrangement stays for the day.
  v_built := (select built_at from public.home_personal_packages where user_id = v_user and source = v_src);
  perform public.home_personal(v_src);
  if (select count(*) from public.home_personal_packages where user_id = v_user) <> 1
     or (select built_at from public.home_personal_packages where user_id = v_user and source = v_src) <> v_built then
    raise exception 'G9: the arrangement is made once a day';
  end if;
  -- "Nothing changed".
  v_ver := v_me->>'version';
  if public.home_personal(v_src, v_ver) <> jsonb_build_object('unchanged', true, 'version', v_ver) then
    raise exception 'G10: the customer''s "nothing changed"';
  end if;
  -- Cleared with the shopping history: made again from what is left at the next open.
  perform public.customer_clear_shopping_history();
  if exists (select 1 from public.home_personal_packages where user_id = v_user) then
    raise exception 'G11: clearing the history clears the arrangement';
  end if;
  -- Personal suggestions off: the store's own order, no weights.
  insert into public.customer_preferences (user_id, personal_suggestions) values (v_user, false)
  on conflict (user_id) do update set personal_suggestions = false;
  v_me := public.home_personal(v_src);
  if exists (select 1 from jsonb_array_elements(v_me->'places') p2 where p2->>'kind' = 'kitchen')
     or v_me->'category_order' <> (select jsonb_agg(c->>'slug' order by (c->>'sort_order')::int, c->>'name')
                                     from public.home_store_packages h, jsonb_array_elements(h.body->'categories') c where h.source = v_src and c->>'parent_id' is null) then
    raise exception 'G12: with personal suggestions off, nothing personal: %', v_me->'category_order';
  end if;
  -- A new customer: the side card's "A month's ration" (no orders).
  perform set_config('request.jwt.claim.sub', v_new::text, true);
  v_me := public.home_personal(v_src);
  if not (v_me->>'new_customer')::boolean then
    raise exception 'G13: a new customer';
  end if;
  perform set_config('request.jwt.claim.sub', '', true);

  -- ============================================================ H. Console
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform public.admin_home_packages();
    raise exception 'H1: customers cannot read the Console''s Home settings';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.admin_set_home_row_settings('{"big_pack_min_g": 5000, "new_on": false, "regional_words": ["Gongura", " avakaya "], "package_backstop_minutes": 15}');
  if (core.home_rows()).big_pack_min_g <> 5000 or (core.home_rows()).new_on or (core.home_rows()).package_backstop_minutes <> 15
     or not ((core.home_rows()).regional_words @> array['gongura', 'avakaya']) or cardinality((core.home_rows()).regional_words) <> 2 then
    raise exception 'H2: the new settings';
  end if;
  if (select dirty_at from public.home_store_packages where source = v_src) is null then
    raise exception 'H3: a settings change marks the packages';
  end if;
  begin
    perform public.admin_set_home_row_settings('{"big_pack_departments": ["not-a-department"]}');
    raise exception 'H4: an unknown department';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'BAD_REQUEST' then raise; end if;
  end;
  begin
    perform public.admin_set_home_row_settings('{"new_days": 0}');
    raise exception 'H5: a number out of its range';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'BAD_REQUEST' then raise; end if;
  end;
  perform public.admin_set_home_hero_day('other', 'Kitchen basics, a tap away.', null,
    '[{"label": "Atta", "link": "/category/atta-rice-dal-atta", "image": "atta-rice-dal-atta"}]', 'Take a look', '/monthly');
  if (select jsonb_array_length(tiles) from public.home_hero_days where kind = 'other') <> 1 then
    raise exception 'H6: the hero words change';
  end if;
  begin
    perform public.admin_set_home_hero_day('other', 'Kitchen basics, a tap away.', null, '[{"label": "Atta", "link": "https://elsewhere.test"}]', null, null);
    raise exception 'H7: a tile''s link stays inside the apps';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'BAD_REQUEST' then raise; end if;
  end;
  if not exists (select 1 from public.admin_settings_log where setting = 'home_hero_days') then
    raise exception 'H8: the hero words are in the settings log';
  end if;
  v_pkg := public.admin_rebuild_home_packages();
  if (v_pkg->>'stores')::int < 1 or (v_pkg->>'waiting')::int < 1 then
    raise exception 'H9: rebuild now: %', v_pkg;
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
end $$;

rollback;
