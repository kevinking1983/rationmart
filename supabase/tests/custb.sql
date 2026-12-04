-- Runs after smoke.sql. Browsing, ratings shown and kept, "Notify me when back" and the "deliver
-- here" waitlist (0084). Rolled back.
-- A. Settings: the starting numbers, everyone reads them, only admins change them (BAD_REQUEST on
--    nonsense); rating_shown by price band (5 under Rs 200, 3 up to Rs 1,000, 2 above).
-- B. Ratings: only through rate_product, on a delivered order with the product; one per customer
--    per product (a change replaces it); shown again filled in with the change window; locked after
--    the window (RATING_LOCKED); a newer delivery opens it again and replaces the old; others'
--    ratings are not readable and nobody writes the table directly; the average follows.
-- C. browse_products (visitors too): only what the location offers, pages without gaps or repeats,
--    price sort, veg and brand filters, one card per product with sizes; similar_products: same
--    shelf and size, never itself or its sizes (and for a veg item, veg only: 0166).
-- D. "Notify me when back" counts in the unmet-demand report.
-- E. The area waitlist: consent needed, refused where we deliver, one place within 500 m, at most 5;
--    admins see it (no phones) and notify a store's area once; leave and the nightly clean-up delete.
\set ON_ERROR_STOP on
begin;
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_other uuid;
  v_store uuid;
  v_far uuid;
  v_cat uuid;
  v_cat2 uuid;
  v_p uuid[] := '{}';
  v_id uuid;
  v_group uuid;
  v_o1 uuid;
  v_o2 uuid;
  v_o3 uuid;
  v_r jsonb;
  v_ids jsonb;
  v_err text;
  v_n integer;
  k integer;
begin
  if v_admin is null or v_user is null then
    raise exception 'test people missing (run after smoke.sql)';
  end if;
  insert into auth.users (phone) select '919999900841' where not exists (select 1 from auth.users where phone = '919999900841');
  v_other := (select id from public.profiles where phone = '919999900841');
  update public.profiles set role = 'customer' where id = v_other;
  perform set_config('request.jwt.claims', '', true);

  -- A. Settings ------------------------------------------------------------------------------
  if (select row(rating_min_low, rating_min_mid, rating_min_high, rating_band_low, rating_band_high, rating_edit_days, area_waitlist_months)::text
        from public.catalog_settings) <> '(5,3,2,20000,100000,7,12)' then
    raise exception 'catalog settings should start at 5/3/2 ratings, Rs 200 and Rs 1,000, 7 days, 12 months';
  end if;
  if public.rating_shown(19900, 4) or not public.rating_shown(19900, 5) or not public.rating_shown(20000, 3) or public.rating_shown(100000, 2)
     or not public.rating_shown(100001, 2) or public.rating_shown(100001, 1) or public.rating_shown(150000, 0) then
    raise exception 'rating_shown bands wrong';
  end if;
  set local role anon;
  if (select rating_min_low from public.catalog_settings) <> 5 then raise exception 'visitors should read the display settings'; end if;
  begin
    perform updated_by from public.catalog_settings;
    raise exception 'visitors read who changed the settings';
  exception when insufficient_privilege then null;
  end;
  reset role;
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform public.admin_set_catalog_settings('{"rating_min_low": 9}');
    raise exception 'a customer changed the catalog settings';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  begin
    perform public.admin_set_catalog_settings('{"area_waitlist_months": 13}');
    raise exception 'more than 12 months accepted';
  exception when others then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;
  v_r := public.admin_set_catalog_settings('{"rating_edit_days": 7, "rating_min_mid": 3}');
  if (v_r->>'updated_by')::uuid is distinct from v_admin then raise exception 'settings change not recorded under the admin'; end if;

  -- A store of our own far from the test stores, with a shelf of known products.
  insert into public.stores (name, code, address, lat, lng, service_radius_m) values ('Browse A', 'BRWSA', 'A', 51.5, -0.12, 3000) returning id into v_store;
  insert into public.categories (name, slug) values ('Custb shelf', 'custb-shelf') returning id into v_cat;
  insert into public.categories (name, slug) values ('Custb other', 'custb-other') returning id into v_cat2;
  insert into public.brands (name, slug) values ('Custb Brand A', 'custb-brand-a'), ('Custb Brand B', 'custb-brand-b') on conflict do nothing;
  for k in 1..7 loop
    -- (each with a photo: customers see only those, 0108)
    insert into public.products (category_id, brand_id, name, slug, unit_label, mrp, price, is_veg, images)
    values (v_cat, (select id from public.brands where name = case when k % 2 = 0 then 'Custb Brand A' else 'Custb Brand B' end),
            'Custb item ' || k, 'custb-item-' || k, case when k <= 4 then '1 Kg' else '500 g' end, 100000, 1000 * (8 - k), k <> 3,
            array['https://img.test/custb-item-' || k || '.jpg'])
    returning id into v_id;
    v_p := v_p || v_id;
    insert into public.product_categories (product_id, category_id, sort_order) values (v_id, v_cat, k) on conflict do nothing;
    insert into public.inventory (store_id, product_id, quantity, listed) values (v_store, v_id, case when k = 2 then 0 else 50 end, true)
      on conflict (store_id, product_id) do update set quantity = excluded.quantity, listed = true;
  end loop;
  -- Item 7 is in the catalogue but not offered here.
  update public.inventory set listed = false where store_id = v_store and product_id = v_p[7];

  -- B. Ratings --------------------------------------------------------------------------------
  insert into public.orders (user_id, store_id, address_snapshot, status, payment_method, subtotal, total, created_at, delivered_at)
  values (v_user, v_store, '{"city": "Test"}', 'delivered', 'cod', 1000, 1000, now() - interval '1 day', now() - interval '1 day') returning id into v_o1;
  insert into public.order_items (order_id, product_id, name, unit_label, quantity, unit_price, mrp, line_total)
  values (v_o1, v_p[1], 'Custb item 1', '1 Kg', 1, 1000, 1000, 1000), (v_o1, v_p[4], 'Custb item 4', '1 Kg', 1, 1000, 1000, 1000);
  insert into public.orders (user_id, store_id, address_snapshot, status, payment_method, subtotal, total)
  values (v_user, v_store, '{"city": "Test"}', 'placed', 'cod', 1000, 1000) returning id into v_o2;
  insert into public.order_items (order_id, product_id, name, unit_label, quantity, unit_price, mrp, line_total)
  values (v_o2, v_p[1], 'Custb item 1', '1 Kg', 1, 1000, 1000, 1000);

  perform set_config('request.jwt.claim.sub', v_user::text, true);
  v_r := public.rate_product(v_o1, v_p[1], 4);
  if (v_r->>'rating')::int <> 4 or (v_r->>'editable_until')::timestamptz < now() + interval '6 days' then raise exception 'first rating: %', v_r; end if;
  perform public.rate_product(v_o1, v_p[1], 2);
  if (select count(*) from public.product_reviews where user_id = v_user and product_id = v_p[1]) <> 1
     or (select rating from public.product_reviews where user_id = v_user and product_id = v_p[1]) <> 2 then
    raise exception 'a changed rating should replace the old one';
  end if;
  if (select rating_count from public.products where id = v_p[1]) <> 1 or (select rating_avg from public.products where id = v_p[1]) <> 2 then
    raise exception 'product average not refreshed';
  end if;
  v_r := (select x from jsonb_array_elements(public.my_product_ratings(v_o1)) x where x->>'product_id' = v_p[1]::text);
  if (v_r->>'rating')::int <> 2 or (v_r->>'locked')::boolean or v_r->>'editable_until' is null then raise exception 'own rating not shown filled in: %', v_r; end if;
  v_r := (select x from jsonb_array_elements(public.my_product_ratings(v_o1)) x where x->>'product_id' = v_p[4]::text);
  if v_r->>'rating' is not null or (v_r->>'locked')::boolean then raise exception 'an unrated item: %', v_r; end if;
  begin
    perform public.rate_product(v_o2, v_p[1], 5);
    raise exception 'rated from an order not delivered';
  exception when others then
    if sqlerrm <> 'REVIEW_NOT_ELIGIBLE' then raise; end if;
  end;
  begin
    perform public.rate_product(v_o1, v_p[2], 5);
    raise exception 'rated a product not on the order';
  exception when others then
    if sqlerrm <> 'REVIEW_NOT_ELIGIBLE' then raise; end if;
  end;
  begin
    perform public.rate_product(v_o1, v_p[1], 6);
    raise exception 'six stars accepted';
  exception when others then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;
  -- Another customer cannot rate this order, read this rating or write the table directly.
  perform set_config('request.jwt.claim.sub', v_other::text, true);
  begin
    perform public.rate_product(v_o1, v_p[1], 5);
    raise exception 'rated someone else''s order';
  exception when others then
    if sqlerrm <> 'REVIEW_NOT_ELIGIBLE' then raise; end if;
  end;
  if jsonb_array_length(public.my_product_ratings(v_o1)) <> 0 then raise exception 'someone else''s order ratings shown'; end if;
  set local role authenticated;
  if exists (select 1 from public.product_reviews where product_id = v_p[1]) then raise exception 'another customer''s rating is readable'; end if;
  begin
    insert into public.product_reviews (product_id, user_id, order_id, rating) values (v_p[1], v_other, v_o1, 5);
    raise exception 'a customer wrote product_reviews directly';
  exception when insufficient_privilege then null;
  end;
  reset role;
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  set local role authenticated;
  if (select count(*) from public.product_reviews where product_id = v_p[1]) <> 1 then raise exception 'a customer should read their own rating'; end if;
  begin
    update public.product_reviews set rating = 5 where product_id = v_p[1];
    raise exception 'a customer changed product_reviews directly';
  exception when insufficient_privilege then null;
  end;
  reset role;

  -- After the window the rating is locked.
  update public.product_reviews set created_at = now() - interval '8 days' where user_id = v_user and product_id = v_p[1];
  update public.orders set delivered_at = now() - interval '9 days', created_at = now() - interval '9 days' where id = v_o1;
  begin
    perform public.rate_product(v_o1, v_p[1], 5);
    raise exception 'a locked rating changed';
  exception when others then
    if sqlerrm <> 'RATING_LOCKED' then raise; end if;
  end;
  v_r := (select x from jsonb_array_elements(public.my_product_ratings(v_o1)) x where x->>'product_id' = v_p[1]::text);
  if not (v_r->>'locked')::boolean or (v_r->>'rating')::int <> 2 then raise exception 'locked rating not shown as locked: %', v_r; end if;
  -- Bought again and delivered after the rating: a new rating replaces the old one.
  insert into public.orders (user_id, store_id, address_snapshot, status, payment_method, subtotal, total, delivered_at)
  values (v_user, v_store, '{"city": "Test"}', 'delivered', 'cod', 1000, 1000, now()) returning id into v_o3;
  insert into public.order_items (order_id, product_id, name, unit_label, quantity, unit_price, mrp, line_total)
  values (v_o3, v_p[1], 'Custb item 1', '1 Kg', 1, 1000, 1000, 1000);
  v_r := (select x from jsonb_array_elements(public.my_product_ratings(v_o3)) x where x->>'product_id' = v_p[1]::text);
  if (v_r->>'locked')::boolean or (v_r->>'rating')::int <> 2 then raise exception 'earlier rating on a new delivery: %', v_r; end if;
  perform public.rate_product(v_o3, v_p[1], 5);
  if (select row(count(*), max(rating), max(order_id::text))::text from public.product_reviews where user_id = v_user and product_id = v_p[1])
     <> row(1, 5, v_o3::text)::text
     or (select created_at from public.product_reviews where user_id = v_user and product_id = v_p[1]) < now() - interval '1 minute' then
    raise exception 'the new rating should replace the old one with its own window';
  end if;
  -- Data from before one-per-product: the next rating keeps only the newest.
  reset role;
  insert into public.product_reviews (product_id, user_id, order_id, rating, created_at) values (v_p[4], v_user, v_o1, 3, now() - interval '1 hour');
  insert into public.order_items (order_id, product_id, name, unit_label, quantity, unit_price, mrp, line_total)
  values (v_o3, v_p[4], 'Custb item 4', '1 Kg', 1, 1000, 1000, 1000);
  insert into public.product_reviews (product_id, user_id, order_id, rating, created_at) values (v_p[4], v_user, v_o3, 1, now() - interval '2 hours');
  update public.orders set delivered_at = now() - interval '1 day' where id = v_o1;
  perform public.rate_product(v_o1, v_p[4], 4);
  if (select count(*) from public.product_reviews where user_id = v_user and product_id = v_p[4]) <> 1 then raise exception 'older duplicates kept'; end if;

  -- C. Browsing -------------------------------------------------------------------------------
  perform set_config('request.jwt.claim.sub', '', true);
  set local role anon;
  v_r := public.browse_products(v_store, array[v_cat], 'shelf', null, null, 0, 4);
  reset role;
  if (v_r->>'total')::int <> 6 then raise exception 'offered products on the shelf: %', v_r; end if;
  -- In stock first (item 2 is out), then the shelf order.
  if v_r->'ids' <> jsonb_build_array(v_p[1], v_p[3], v_p[4], v_p[5]) then raise exception 'shelf order page 1: %', v_r->'ids'; end if;
  v_ids := (public.browse_products(v_store, array[v_cat], 'shelf', null, null, 4, 4))->'ids';
  if v_ids <> jsonb_build_array(v_p[6], v_p[2]) then raise exception 'shelf order page 2: %', v_ids; end if;
  v_ids := (public.browse_products(v_store, array[v_cat], 'price_asc', null, null, 0, 40))->'ids';
  if v_ids <> jsonb_build_array(v_p[6], v_p[5], v_p[4], v_p[3], v_p[1], v_p[2]) then raise exception 'price low to high: %', v_ids; end if;
  v_ids := (public.browse_products(v_store, array[v_cat], 'price_desc', null, null, 0, 40))->'ids';
  if v_ids->>0 <> v_p[1]::text then raise exception 'price high to low: %', v_ids; end if;
  v_r := public.browse_products(v_store, array[v_cat], 'shelf', true, 'Custb Brand A', 0, 40);
  if v_r->'ids' <> jsonb_build_array(v_p[4], v_p[6], v_p[2]) then raise exception 'veg and brand filter: %', v_r; end if;
  if jsonb_array_length(public.browse_products(v_store, array[v_cat], 'shelf', false, null, 0, 40)->'ids') <> 1 then raise exception 'non-veg filter'; end if;
  if not exists (select 1 from jsonb_array_elements(v_r->'brands') b where b->>'name' = 'Custb Brand B') then raise exception 'brands for the filter: %', v_r->'brands'; end if;
  -- Popular: units sold here in 30 days (item 1 is on three orders, item 4 on one).
  v_ids := (public.browse_products(v_store, array[v_cat], 'popular', null, null, 0, 2))->'ids';
  if v_ids->>0 <> v_p[1]::text then raise exception 'popular first: %', v_ids; end if;
  begin
    perform public.browse_products(v_store, array[v_cat], 'random', null, null, 0, 40);
    raise exception 'an unknown sort accepted';
  exception when others then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;
  -- Sizes: one card per live group (the default size here).
  insert into public.product_groups (name, kind, status, default_product_id) values ('Custb sized', 'branded', 'ok', v_p[5]) returning id into v_group;
  update public.products set group_id = v_group where id in (v_p[5], v_p[6]);
  v_r := public.browse_products(v_store, array[v_cat], 'shelf', null, null, 0, 40);
  if (v_r->>'total')::int <> 5 or v_r->'ids' @> jsonb_build_array(v_p[6]) or not v_r->'ids' @> jsonb_build_array(v_p[5]) then
    raise exception 'one card per product with sizes: %', v_r;
  end if;
  -- Similar items: the same shelf and size ("1 Kg" = "1 kg"), not itself or its other sizes, offered here only.
  update public.products set unit_label = '1 kg' where id = v_p[3];
  -- (customer build, 0166, R42: item 3 is the one not marked veg, so a veg item never gets it; item 3
  -- itself still gets the others, "1 kg" matching "1 Kg".)
  if array(select public.similar_products(v_store, v_p[1], 12) order by 1) <> array(select unnest(array[v_p[2], v_p[4]]) order by 1) then
    raise exception 'similar items: %', array(select public.similar_products(v_store, v_p[1], 12));
  end if;
  if array(select public.similar_products(v_store, v_p[3], 12) order by 1) <> array(select unnest(array[v_p[1], v_p[2], v_p[4]]) order by 1) then
    raise exception 'similar items of the 1 kg item: %', array(select public.similar_products(v_store, v_p[3], 12));
  end if;
  if exists (select 1 from public.similar_products(v_store, v_p[5], 12) s where s in (v_p[5], v_p[6], v_p[7])) then
    raise exception 'similar items included itself, its sizes or an item not offered';
  end if;
  if public.size_key('1 Kgs') <> '1kg' or public.size_key('500 gm') <> '500g' or public.size_key('1 Ltr') <> '1l' then raise exception 'size keys'; end if;

  -- D. Notify me when back counts as unmet demand --------------------------------------------
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  perform public.customer_stock_alert(v_store, v_p[2], true);
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v_r := public.admin_unmet_demand(7, v_store);
  if (v_r->>'notify_me')::int <> 1 or not exists (select 1 from jsonb_array_elements(v_r->'items') i where i->>'product_id' = v_p[2]::text and (i->>'notify_me')::int = 1) then
    raise exception 'notify me not in the unmet-demand report: %', v_r;
  end if;

  -- E. The area waitlist ----------------------------------------------------------------------
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform public.join_area_waitlist(48.85, 2.35, 'Paris', null, false);
    raise exception 'joined without consent';
  exception when others then
    if sqlerrm <> 'CONSENT_REQUIRED' then raise; end if;
  end;
  begin
    perform public.join_area_waitlist(51.5, -0.12, 'Served', null, true);
    raise exception 'joined where we deliver';
  exception when others then
    if sqlerrm <> 'ALREADY_SERVED' then raise; end if;
  end;
  v_id := public.join_area_waitlist(48.85, 2.35, 'Paris', '560001', true);
  if public.join_area_waitlist(48.851, 2.351, 'Paris centre', null, true) <> v_id then raise exception 'a place within 500 m should update the sign-up'; end if;
  if (select count(*) from public.area_waitlist where user_id = v_user) <> 1 or (select area from public.area_waitlist where id = v_id) <> 'Paris centre' then
    raise exception 'one sign-up per place';
  end if;
  if not public.area_waitlist_joined(48.85, 2.35) or public.area_waitlist_joined(40.0, -3.7) then raise exception 'joined check'; end if;
  for k in 1..4 loop perform public.join_area_waitlist(40.0 + k, -3.7, null, null, true); end loop;
  begin
    perform public.join_area_waitlist(30.0, -3.7, null, null, true);
    raise exception 'a sixth place accepted';
  exception when others then
    if sqlerrm <> 'WAITLIST_LIMIT' then raise; end if;
  end;
  begin
    perform public.admin_area_waitlist();
    raise exception 'a customer read the area waitlist';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  begin
    perform public.admin_notify_area_waitlist(v_store);
    raise exception 'a customer notified an area';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  -- Another customer in the same place; then a dark store opens there.
  perform set_config('request.jwt.claim.sub', v_other::text, true);
  perform public.join_area_waitlist(48.852, 2.349, null, null, true);
  insert into public.stores (name, code, address, lat, lng, service_radius_m) values ('Paris', 'CUSTBP', 'P', 48.85, 2.35, 2000) returning id into v_far;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v_r := public.admin_area_waitlist();
  if (select (s->>'waiting')::int from jsonb_array_elements(v_r->'stores') s where s->>'id' = v_far::text) <> 2 then raise exception 'waiting in the new store''s area: %', v_r->'stores'; end if;
  if v_r::text like '%919999900001%' then raise exception 'the admin map should not carry phone numbers'; end if;
  if public.admin_notify_area_waitlist(v_far) <> 2 then raise exception 'two people should be told'; end if;
  if public.admin_notify_area_waitlist(v_far) <> 0 then raise exception 'told twice'; end if;
  if (select count(*) from public.area_waitlist where notified_store_id = v_far and notified_by = v_admin and notified_at is not null) <> 2 then
    raise exception 'notified sign-ups not marked';
  end if;
  begin
    perform public.admin_notify_area_waitlist(v_cat);
    raise exception 'notified an unknown store';
  exception when others then
    if sqlerrm <> 'NOT_FOUND' then raise; end if;
  end;
  if (public.admin_unmet_demand(7, null)->>'area_waitlist')::int < 6 then raise exception 'area sign-ups not in the unmet-demand report'; end if;
  -- Kept up to the set months, then deleted by the nightly housekeeping.
  update public.area_waitlist set created_at = now() - interval '13 months' where user_id = v_other;
  perform public.purge_housekeeping();
  if exists (select 1 from public.area_waitlist where user_id = v_other) then raise exception 'old sign-ups not deleted'; end if;
  if (select count(*) from public.area_waitlist where user_id = v_user) <> 5 then raise exception 'recent sign-ups deleted'; end if;
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  v_n := public.leave_area_waitlist();
  if v_n <> 5 or exists (select 1 from public.area_waitlist where user_id = v_user) then raise exception 'leave should delete every place (deleted %)', v_n; end if;

  -- Grants: visitors browse; everything else needs a login, and the clean-up nobody calls.
  if not has_function_privilege('anon', 'public.browse_products(uuid, uuid[], text, boolean, text, integer, integer)', 'execute')
     or not has_function_privilege('anon', 'public.similar_products(uuid, uuid, integer)', 'execute') then
    raise exception 'visitors should browse';
  end if;
  if has_function_privilege('anon', 'public.rate_product(uuid, uuid, integer)', 'execute')
     or has_function_privilege('anon', 'public.join_area_waitlist(double precision, double precision, text, text, boolean)', 'execute')
     or has_function_privilege('anon', 'public.admin_notify_area_waitlist(uuid)', 'execute')
     or has_function_privilege('authenticated', 'public.purge_area_waitlist()', 'execute') then
    raise exception 'a 0084 function is open to the wrong people';
  end if;
  if has_table_privilege('anon', 'public.area_waitlist', 'select') or has_table_privilege('authenticated', 'public.area_waitlist', 'insert') then
    raise exception 'the area waitlist table is open';
  end if;
end $$;
rollback;
