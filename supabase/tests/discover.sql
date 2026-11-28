-- Runs after smoke.sql. The data behind the home rows (0118, build "discover"). Rolled back.
-- A small store of our own with delivered orders, then each row:
--   A. Settings: only admins read and change them; nonsense refused; a threshold change refreshes.
--   B. Bought together: because_you_bought (the newest purchase, never its own sizes; off with
--      personal suggestions off), people_also_bought, hidden under the minimum.
--   C. Combos: the largest set, each item at its usual quantity, the name from combo_names (else
--      "Often bought together"), the total at today's prices; never two sizes of one product.
--   D. Trending: "6× more this week", "Morning favourite here", under the minimum left out.
--   E. Deals: at least 5% off, biggest first; Lowest in 30 days only when the history proves it.
--   F. Fresh: freshness and short shelf life items with the batch's arrival and best before.
--   G. Brands you buy: two in stock each; a brand with one is left out.
--   H. Recently viewed: latest 50 kept, in stock only, cleared, counted in what we remember, erased
--      with the account.
--   I. Product requests: grouped by words, at most 10 a day, admins only, marked added with a product.
--   J. Savings and the Account header; K. Top up; L. Notification preferences; M. Rating the last
--      order and the Console's view of it; N. Nothing callable without a login.
\set ON_ERROR_STOP on
begin;

-- One delivered order at the store: items as [[product, quantity, unit price, mrp], ...].
create function pg_temp.disc_order(p_user uuid, p_store uuid, p_at timestamptz, p_items jsonb, p_discount bigint default 0, p_status text default 'delivered')
returns uuid language plpgsql as $$
declare
  v_id uuid;
  i jsonb;
begin
  insert into public.orders (user_id, store_id, address_snapshot, status, payment_method, subtotal, discount, total, created_at, delivered_at, channel)
  values (p_user, p_store, '{"city": "Test"}', p_status::public.order_status, 'cod', 1000, p_discount, 1000, p_at,
          case when p_status = 'delivered' then p_at + interval '9 minutes' end, 'ten_min')
  returning id into v_id;
  for i in select * from jsonb_array_elements(p_items) loop
    insert into public.order_items (order_id, product_id, name, unit_label, quantity, unit_price, mrp, line_total)
    values (v_id, (i->>0)::uuid, 'Item', '1 pc', (i->>1)::int, coalesce((i->>2)::bigint, 1000), coalesce((i->>3)::bigint, 1000),
            (i->>1)::int * coalesce((i->>2)::bigint, 1000));
  end loop;
  return v_id;
end;
$$;

do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_other uuid;
  v_third uuid;
  v_store uuid;
  v_cat uuid;
  v_cat2 uuid;
  v_fresh_cat uuid;
  v_brand_a uuid;
  v_brand_b uuid;
  v_brand_c uuid;
  v_group uuid;
  p uuid[] := '{}';
  f uuid[] := '{}';
  v_views uuid[] := '{}';
  v_id uuid;
  v_o uuid;
  v_r jsonb;
  v_x jsonb;
  v_n integer;
  v_yesterday3pm timestamptz := ((core.ist_today() - 1)::timestamp + interval '15 hours') at time zone 'Asia/Kolkata';
  v_yesterday8am timestamptz := ((core.ist_today() - 1)::timestamp + interval '8 hours') at time zone 'Asia/Kolkata';
  k integer;
begin
  if v_admin is null or v_user is null then
    raise exception 'test people missing (run after smoke.sql)';
  end if;
  insert into auth.users (phone) select x from unnest(array['919999901181', '919999901182']) x where not exists (select 1 from auth.users where phone = x);
  v_other := (select id from public.profiles where phone = '919999901181');
  v_third := (select id from public.profiles where phone = '919999901182');
  update public.profiles set role = 'customer' where id in (v_other, v_third);
  delete from public.customer_preferences where user_id = v_user;
  perform set_config('request.jwt.claims', '', true);

  -- The store and its products ------------------------------------------------------------------
  insert into public.stores (name, code, address, lat, lng, service_radius_m) values ('Discover A', 'DISCA', 'A', -33.9, 18.4, 3000) returning id into v_store;
  insert into public.categories (name, slug) values ('Disc shelf', 'disc-shelf') returning id into v_cat;
  insert into public.categories (name, slug) values ('Disc other', 'disc-other') returning id into v_cat2;
  insert into public.categories (name, slug) values ('Disc fresh', 'disc-fresh') returning id into v_fresh_cat;
  insert into public.brands (name, slug) values ('Disc Brand A', 'disc-brand-a') returning id into v_brand_a;
  insert into public.brands (name, slug) values ('Disc Brand B', 'disc-brand-b') returning id into v_brand_b;
  insert into public.brands (name, slug) values ('Disc Brand C', 'disc-brand-c') returning id into v_brand_c;
  -- p[1..11]: MRP Rs 100; p[2] Rs 80, p[3] Rs 90, p[4] Rs 97, p[5] Rs 95, p[6] Rs 80, the rest Rs 100.
  for k in 1..11 loop
    insert into public.products (category_id, brand_id, name, slug, unit_label, mrp, price, images, created_at)
    values (case when k = 11 then v_cat2 else v_cat end,
            case when k in (1, 2, 3) then v_brand_a when k in (4, 5) then v_brand_b when k = 11 then v_brand_c end,
            'Disc item ' || k, 'disc-item-' || k, '1 pc', 10000,
            case k when 2 then 8000 when 3 then 9000 when 4 then 9700 when 5 then 9500 when 6 then 8000 else 10000 end,
            array['https://img.test/disc-' || k || '.jpg'],
            case when k = 6 then now() - interval '10 days' else now() - interval '40 days' end)
    returning id into v_id;
    p := p || v_id;
    insert into public.inventory (store_id, product_id, quantity, listed) values (v_store, v_id, 50, true)
      on conflict (store_id, product_id) do update set quantity = 50, listed = true;
  end loop;
  -- p[8] is another size of p[1].
  insert into public.product_groups (name, kind, status, default_product_id) values ('Disc sized', 'branded', 'ok', p[1]) returning id into v_group;
  update public.products set group_id = v_group where id in (p[1], p[8]);

  -- Orders (delivered unless said) -------------------------------------------------------------
  -- 4 orders of p1 x2 (one x1), p2 x1, p3 x6, 20 days ago (the first is the customer's own).
  perform pg_temp.disc_order(v_user, v_store, now() - interval '20 days', jsonb_build_array(jsonb_build_array(p[1], 2, 10000, 10000), jsonb_build_array(p[2], 1, 8000, 10000), jsonb_build_array(p[3], 6)));
  perform pg_temp.disc_order(v_other, v_store, now() - interval '20 days', jsonb_build_array(jsonb_build_array(p[1], 2), jsonb_build_array(p[2], 1), jsonb_build_array(p[3], 6)));
  perform pg_temp.disc_order(v_other, v_store, now() - interval '20 days', jsonb_build_array(jsonb_build_array(p[1], 2), jsonb_build_array(p[2], 1), jsonb_build_array(p[3], 6)));
  perform pg_temp.disc_order(v_other, v_store, now() - interval '20 days', jsonb_build_array(jsonb_build_array(p[1], 1), jsonb_build_array(p[2], 1), jsonb_build_array(p[3], 6)));
  -- 3 orders of p1, p4, p5, p11.
  for k in 1..3 loop
    perform pg_temp.disc_order(v_other, v_store, now() - interval '20 days',
      jsonb_build_array(jsonb_build_array(p[1], 1), jsonb_build_array(p[4], 1), jsonb_build_array(p[5], 1), jsonb_build_array(p[11], 1)));
  end loop;
  -- 3 orders of p1 with its other size p8 (never shown with it).
  for k in 1..3 loop
    perform pg_temp.disc_order(v_other, v_store, now() - interval '25 days', jsonb_build_array(jsonb_build_array(p[1], 1), jsonb_build_array(p[8], 1)));
  end loop;
  -- p6 with p7 twice: under the minimum of 3.
  for k in 1..2 loop
    perform pg_temp.disc_order(v_other, v_store, now() - interval '25 days', jsonb_build_array(jsonb_build_array(p[6], 1), jsonb_build_array(p[7], 1)));
  end loop;
  -- The customer: p2 40 days ago (with the order 20 days ago: due again), and p1 with p4 two days ago (newest).
  perform pg_temp.disc_order(v_user, v_store, now() - interval '40 days', jsonb_build_array(jsonb_build_array(p[2], 1, 8000, 10000)));
  v_o := pg_temp.disc_order(v_user, v_store, now() - interval '2 days', jsonb_build_array(jsonb_build_array(p[1], 1), jsonb_build_array(p[4], 1, 9700, 10000)));
  -- Trending: p9 6 orders yesterday afternoon, 4 two weeks ago; p10 5 yesterday morning, none before;
  -- p4 5 more this week; p7 4 this week (under 5).
  for k in 1..6 loop perform pg_temp.disc_order(v_other, v_store, v_yesterday3pm, jsonb_build_array(jsonb_build_array(p[9], 1))); end loop;
  for k in 1..4 loop perform pg_temp.disc_order(v_other, v_store, v_yesterday3pm - interval '14 days', jsonb_build_array(jsonb_build_array(p[9], 1))); end loop;
  for k in 1..5 loop perform pg_temp.disc_order(v_other, v_store, v_yesterday8am, jsonb_build_array(jsonb_build_array(p[10], 1))); end loop;
  for k in 1..5 loop perform pg_temp.disc_order(v_other, v_store, v_yesterday3pm, jsonb_build_array(jsonb_build_array(p[4], 1))); end loop;
  for k in 1..4 loop perform pg_temp.disc_order(v_other, v_store, v_yesterday3pm, jsonb_build_array(jsonb_build_array(p[7], 1))); end loop;

  -- A. Settings ---------------------------------------------------------------------------------
  if (select row(pair_min_orders, combo_min_orders, trend_min_orders, trend_ratio, deal_min_pct, row_items, row_min_items)::text from public.home_row_settings)
     <> '(3,3,5,2.0,5,10,3)' then
    raise exception 'home row settings should start at 3, 3, 5, 2.0, 5%%, 10 and 3';
  end if;
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform public.admin_home_row_settings();
    raise exception 'a customer read the home row settings';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  begin
    perform public.admin_set_home_row_settings('{"row_min_items": 40}');
    raise exception 'a row minimum above the row size accepted';
  exception when others then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;
  begin
    perform public.admin_set_home_row_settings('{"trend_ratio": "lots"}');
    raise exception 'a ratio in words accepted';
  exception when others then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;
  -- A combo name for the shelf (checked in C), then the refresh.
  v_r := public.admin_save_combo_name(null, 'Disc basket', array['disc-shelf'], 1, true);
  begin
    perform public.admin_save_combo_name(null, 'Disc wrong', array['no-such-shelf'], 1, true);
    raise exception 'a combo name with an unknown category accepted';
  exception when others then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;
  v_r := public.admin_refresh_discover();
  if (select refreshed_at from public.home_row_settings) is null then raise exception 'refresh time not kept'; end if;
  if (select admin_id from public.admin_settings_log where setting = 'combo_names' order by id desc limit 1) is distinct from v_admin then
    raise exception 'combo name change not logged under the admin';
  end if;

  -- B. Bought together ---------------------------------------------------------------------------
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  v_r := public.because_you_bought(v_store);
  if v_r is null or (v_r->'product'->>'id')::uuid <> p[1] then raise exception 'because you bought: not the newest purchase: %', v_r; end if;
  select array_agg((x->>'id')::uuid) into v_views from jsonb_array_elements(v_r->'items') x;
  if cardinality(v_views) <> 5 or p[8] = any (v_views) or p[1] = any (v_views) or not (p[2] = any (v_views) and p[11] = any (v_views)) then
    raise exception 'because you bought p1 should list p2, p3, p4, p5, p11 (never p1 or its size p8): %', v_views;
  end if;
  if (v_r->'items'->0->>'id')::uuid not in (p[2], p[3], p[4]) or v_r->'items'->0->>'slug' is null or v_r->'items'->0->>'price' is null then
    raise exception 'most bought together first, with the card fields: %', v_r->'items'->0;
  end if;
  insert into public.customer_preferences (user_id, personal_suggestions) values (v_user, false);
  if public.because_you_bought(v_store) is not null then raise exception 'because you bought with personal suggestions off'; end if;
  delete from public.customer_preferences where user_id = v_user;
  -- p2: with p1 and p3 only: two items, under the row minimum of 3, so the row hides.
  if public.people_also_bought(v_store, p[2]) <> '[]'::jsonb then raise exception 'a row of two should hide: %', public.people_also_bought(v_store, p[2]); end if;
  v_r := public.people_also_bought(v_store, p[1]);
  if jsonb_array_length(v_r) <> 5 or (v_r->0->>'together_orders')::int < 3 then raise exception 'people also bought p1: %', v_r; end if;
  if public.people_also_bought(v_store, p[6]) <> '[]'::jsonb then raise exception 'p6 and p7 together twice is under the minimum'; end if;
  -- Out of stock leaves a product out.
  update public.inventory set quantity = 0 where store_id = v_store and product_id = p[11];
  if jsonb_array_length(public.people_also_bought(v_store, p[1])) <> 4 then raise exception 'an item out of stock was shown'; end if;
  update public.inventory set quantity = 50 where store_id = v_store and product_id = p[11];
  -- A higher minimum refreshes at once: p1's partners with 4 orders together stay (p2, p3, p4).
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.admin_set_home_row_settings('{"pair_min_orders": 4}');
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  if jsonb_array_length(public.people_also_bought(v_store, p[1])) <> 3 then raise exception 'pair minimum 4: %', public.people_also_bought(v_store, p[1]); end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.admin_set_home_row_settings('{"pair_min_orders": 3}');

  -- C. Combos -----------------------------------------------------------------------------------
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  v_r := public.combos(v_store);
  if jsonb_array_length(v_r) <> 2 then raise exception 'two combos expected: %', v_r; end if;
  v_x := (select c from jsonb_array_elements(v_r) c where jsonb_array_length(c->'items') = 3);
  if v_x is null or v_x->>'name' <> 'Disc basket' or (v_x->>'orders')::int <> 4 then raise exception 'the p1 p2 p3 combo: %', v_x; end if;
  if (select (i->>'quantity')::int from jsonb_array_elements(v_x->'items') i where (i->>'id')::uuid = p[1]) <> 2
     or (select (i->>'quantity')::int from jsonb_array_elements(v_x->'items') i where (i->>'id')::uuid = p[2]) <> 1
     or (select (i->>'quantity')::int from jsonb_array_elements(v_x->'items') i where (i->>'id')::uuid = p[3]) <> 6 then
    raise exception 'usual quantities should be 2, 1 and 6: %', v_x->'items';
  end if;
  if (v_x->>'total')::bigint <> 2 * 10000 + 8000 + 6 * 9000 or (v_x->>'mrp_total')::bigint <> 9 * 10000 then
    raise exception 'combo total at today''s prices: %', v_x;
  end if;
  v_x := (select c from jsonb_array_elements(v_r) c where jsonb_array_length(c->'items') = 4);
  if v_x is null or v_x->>'name' <> 'Often bought together' then raise exception 'p1 p4 p5 p11 (another shelf): %', v_x; end if;
  if exists (select 1 from public.discover_combos where p[8] = any (product_ids)) then raise exception 'a combo with two sizes of one product'; end if;
  -- Not enough of an item for its usual quantity: the combo goes, and one combo is not a row.
  update public.inventory set quantity = 5 where store_id = v_store and product_id = p[3];
  if public.combos(v_store) <> '[]'::jsonb then raise exception 'a combo short of stock, or a row of one: %', public.combos(v_store); end if;
  update public.inventory set quantity = 50 where store_id = v_store and product_id = p[3];

  -- D. Trending ---------------------------------------------------------------------------------
  v_r := public.trending(v_store);
  if (select x->>'reason' from jsonb_array_elements(v_r) x where (x->>'id')::uuid = p[9]) is distinct from '6× more this week' then
    raise exception 'p9 trending reason: %', v_r;
  end if;
  if (select x->>'reason' from jsonb_array_elements(v_r) x where (x->>'id')::uuid = p[10]) is distinct from 'Morning favourite here' then
    raise exception 'p10 morning reason: %', v_r;
  end if;
  if not exists (select 1 from jsonb_array_elements(v_r) x where (x->>'id')::uuid = p[4])
     or exists (select 1 from jsonb_array_elements(v_r) x where (x->>'id')::uuid in (p[7], p[1])) then
    raise exception 'trending should hold p4 and leave out p7 (4 orders) and p1: %', v_r;
  end if;
  if core.trend_reason(2.49, false) <> '2× more this week' or core.trend_reason(1.59, false) <> '1.5× more this week'
     or core.trend_reason(null, false) <> 'Popular here this week' then
    raise exception 'trend reasons round down';
  end if;

  -- E. Deals and Lowest in 30 days -------------------------------------------------------------
  -- p2: dropped from Rs 100 to Rs 80 20 days ago (lowest: true). p3: Rs 85 25 days ago, back to Rs 90
  -- 5 days ago (false). p5: no history (false: no drop proven). p6: the drop is 5 days old but the
  -- product only 10 days (false: not 30 days of history).
  insert into public.price_changes (target, store_id, product_id, price_before, price_after, changed_at) values
    ('store', v_store, p[2], 10000, 8000, now() - interval '20 days'),
    ('store', v_store, p[3], 9000, 8500, now() - interval '25 days'),
    ('store', v_store, p[3], 8500, 9000, now() - interval '5 days'),
    ('store', v_store, p[6], 10000, 8000, now() - interval '5 days');
  v_r := public.deals_today(v_store);
  select array_agg((x->>'id')::uuid order by n) into v_views from jsonb_array_elements(v_r) with ordinality e(x, n);
  if cardinality(v_views) <> 4 or p[4] = any (v_views) or v_views[3] <> p[3] or v_views[4] <> p[5] then
    raise exception 'deals: 20%%, 20%%, 10%%, 5%% (3%% left out): %', v_r;
  end if;
  if (select (x->>'off_pct')::int from jsonb_array_elements(v_r) x where (x->>'id')::uuid = p[2]) <> 20
     or (select (x->>'saving')::int from jsonb_array_elements(v_r) x where (x->>'id')::uuid = p[2]) <> 2000 then
    raise exception 'p2 off and saving: %', v_r;
  end if;
  if not (select (x->>'lowest_in_30_days')::boolean from jsonb_array_elements(v_r) x where (x->>'id')::uuid = p[2]) then raise exception 'p2 is the lowest in 30 days'; end if;
  if (select (x->>'lowest_in_30_days')::boolean from jsonb_array_elements(v_r) x where (x->>'id')::uuid = p[3]) then raise exception 'p3 was lower 25 days ago'; end if;
  if (select (x->>'lowest_in_30_days')::boolean from jsonb_array_elements(v_r) x where (x->>'id')::uuid = p[5]) then raise exception 'p5 has no history'; end if;
  if (select (x->>'lowest_in_30_days')::boolean from jsonb_array_elements(v_r) x where (x->>'id')::uuid = p[6]) then raise exception 'p6 is only 10 days old'; end if;
  -- RATION's own price: unsure before the store's own change, so it can only stop the claim.
  insert into public.price_changes (target, product_id, price_before, price_after, changed_at) values ('ration_price', p[2], 7000, 10000, now() - interval '25 days');
  if core.lowest_in_30_days(v_store, p[2], 8000) then raise exception 'an unsure lower price should stop the claim'; end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.admin_set_home_row_settings('{"deals_on": false}');
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  if public.deals_today(v_store) <> '[]'::jsonb then raise exception 'deals off still shown'; end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.admin_set_home_row_settings('{"deals_on": true}');
  perform set_config('request.jwt.claim.sub', v_user::text, true);

  -- F. Fresh ------------------------------------------------------------------------------------
  insert into public.freshness_rules (category_slug, days) values ('disc-fresh', 1);
  for k in 1..4 loop
    insert into public.products (category_id, name, slug, unit_label, mrp, price, images, shelf_life_days)
    values (case when k in (1, 2) then v_fresh_cat else v_cat2 end, 'Disc fresh ' || k, 'disc-fresh-' || k, '1 pc', 5000, 5000,
            array['https://img.test/disc-fresh-' || k || '.jpg'], case k when 3 then 3 when 4 then 180 end)
    returning id into v_id;
    f := f || v_id;
    insert into public.inventory (store_id, product_id, quantity, listed) values (v_store, v_id, 20, true)
      on conflict (store_id, product_id) do update set quantity = 20, listed = true;
  end loop;
  insert into public.stock_batches (store_id, product_id, batch_code, expiry_date, received_at, quantity_received, quantity_left)
  values (v_store, f[1], 'DISC-B1', core.ist_today() + 2, now(), 20, 20),
         (v_store, f[1], 'DISC-B0', core.ist_today() - 1, now() - interval '3 days', 5, 5);
  v_r := public.fresh_today(v_store);
  if jsonb_array_length(v_r) <> 3 or exists (select 1 from jsonb_array_elements(v_r) x where (x->>'id')::uuid = f[4]) then
    raise exception 'fresh: f1, f2 (freshness promise) and f3 (3 days), not f4 (180 days): %', v_r;
  end if;
  if (v_r->0->>'id')::uuid <> f[1] or not (v_r->0->>'arrived_today')::boolean or (v_r->0->>'best_before')::date <> core.ist_today() + 2 then
    raise exception 'f1 first, arrived today, best before the unexpired batch''s: %', v_r->0;
  end if;
  if (select x->>'shelf_life' from jsonb_array_elements(v_r) x where (x->>'id')::uuid = f[3]) <> '3 days from packing'
     or (select (x->>'packed_for_order')::boolean from jsonb_array_elements(v_r) x where (x->>'id')::uuid = f[3]) then
    raise exception 'f3 shelf life: %', v_r;
  end if;

  -- G. Brands you buy ---------------------------------------------------------------------------
  v_r := public.brands_you_buy(v_store);
  if jsonb_array_length(v_r) <> 2 or (v_r->0->>'id')::uuid <> v_brand_a or (v_r->1->>'id')::uuid <> v_brand_b
     or jsonb_array_length(v_r->0->'products') <> 2 or jsonb_array_length(v_r->1->'products') <> 2 then
    raise exception 'brands: A (3 orders) then B, two products each, not C (one product): %', v_r;
  end if;

  -- H. Recently viewed --------------------------------------------------------------------------
  for k in 1..52 loop
    insert into public.products (category_id, name, slug, unit_label, mrp, price, images)
    values (v_cat2, 'Disc seen ' || k, 'disc-seen-' || k, '1 pc', 1000, 1000, array['https://img.test/s.jpg']) returning id into v_id;
    v_views := case when k = 1 then array[v_id] else v_views || v_id end;
    if not public.record_product_view('disc-seen-' || k) then raise exception 'view not kept'; end if;
  end loop;
  if (select count(*) from public.product_views where user_id = v_user) <> 50
     or exists (select 1 from public.product_views where user_id = v_user and product_id in (v_views[1], v_views[2])) then
    raise exception 'only the latest 50 views are kept';
  end if;
  perform public.record_product_view('disc-item-1');
  perform public.record_product_view('disc-item-2');
  perform public.record_product_view('disc-item-3');
  if public.record_product_view('no-such-product') then raise exception 'a view of nothing kept'; end if;
  v_r := public.recently_viewed(v_store);
  if jsonb_array_length(v_r) <> 3 or (v_r->0->>'id')::uuid <> p[3] or (v_r->2->>'id')::uuid <> p[1] then
    raise exception 'recently viewed: newest first, only what is in stock here: %', v_r;
  end if;
  if (public.customer_memory()->'history'->>'recently_viewed')::int <> 50 then raise exception 'what RationMart remembers should count the views'; end if;
  v_n := public.clear_product_views();
  if v_n <> 50 or exists (select 1 from public.product_views where user_id = v_user) then raise exception 'views not cleared: %', v_n; end if;
  perform public.record_product_view('disc-item-1');
  perform public.customer_clear_shopping_history();
  if exists (select 1 from public.product_views where user_id = v_user) then raise exception 'clearing the shopping history keeps the views'; end if;
  perform set_config('request.jwt.claim.sub', v_third::text, true);
  perform public.record_product_view('disc-item-1');
  perform core.account_erase(v_third, null);
  if exists (select 1 from public.product_views where user_id = v_third) then raise exception 'views kept after the account was erased'; end if;

  -- I. Product requests -------------------------------------------------------------------------
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  v_id := public.request_product('Kashmiri  Saffron', v_store);
  if public.request_product('kashmiri saffron') <> v_id then raise exception 'the same words asked twice'; end if;
  begin
    perform public.request_product('x');
    raise exception 'one letter accepted';
  exception when others then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;
  for k in 1..9 loop perform public.request_product('Disc thing ' || k); end loop;
  begin
    perform public.request_product('Disc thing 10');
    raise exception 'an eleventh request in a day accepted';
  exception when others then
    if sqlerrm <> 'TOO_MANY_REQUESTS' then raise; end if;
  end;
  begin
    perform public.admin_product_requests();
    raise exception 'a customer read the product requests';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_other::text, true);
  perform public.request_product('Kashmiri saffron', v_store);
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v_r := public.admin_product_requests();
  v_x := (select g from jsonb_array_elements(v_r->'groups') g where g->>'key' = 'kashmiri saffron');
  if (v_x->>'requests')::int <> 2 or (v_x->>'customers')::int <> 2 or v_x->'stores' <> '["Discover A"]'::jsonb then
    raise exception 'grouped request: %', v_x;
  end if;
  if (select (w->>'requests')::int from jsonb_array_elements(v_r->'words') w where w->>'word' = 'saffron') <> 2 then
    raise exception 'word counts: %', v_r->'words';
  end if;
  begin
    perform public.admin_mark_product_requests('kashmiri saffron', 'added', null);
    raise exception 'added without the product';
  exception when others then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;
  if public.admin_mark_product_requests('Kashmiri Saffron', 'added', p[1]) <> 2 then raise exception 'both requests should be marked added'; end if;
  if exists (select 1 from public.product_requests where words_key = 'kashmiri saffron' and (notified_at is null or decided_by is distinct from v_admin)) then
    raise exception 'each customer told once, under the admin';
  end if;
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  v_x := (select r from jsonb_array_elements(public.my_product_requests()) r where r->>'words' = 'Kashmiri Saffron');
  if v_x->>'status' <> 'added' or (v_x->'product'->>'id')::uuid <> p[1] then raise exception 'my requests: %', v_x; end if;

  -- J. Savings and the Account header -----------------------------------------------------------
  -- A fresh customer: one delivered order now (Rs 40 off MRP, Rs 5 coupon), one cancelled, one 400 days ago.
  insert into auth.users (phone) values ('919999901183');
  v_third := (select id from public.profiles where phone = '919999901183');
  perform pg_temp.disc_order(v_third, v_store, now() - interval '1 hour', jsonb_build_array(jsonb_build_array(p[2], 2, 8000, 10000), jsonb_build_array(p[1], 1, 10000, 10000)), 500);
  perform pg_temp.disc_order(v_third, v_store, now() - interval '1 hour', jsonb_build_array(jsonb_build_array(p[2], 5, 8000, 10000)), 900, 'cancelled');
  perform pg_temp.disc_order(v_third, v_store, now() - interval '400 days', jsonb_build_array(jsonb_build_array(p[2], 5, 8000, 10000)), 900);
  perform set_config('request.jwt.claim.sub', v_third::text, true);
  v_r := public.customer_savings('month');
  if (v_r->>'on_mrp')::bigint <> 4000 or (v_r->>'coupons')::bigint <> 500 or (v_r->>'combos')::bigint <> 0 or (v_r->>'total')::bigint <> 4500
     or (v_r->>'orders')::int <> 1 then
    raise exception 'savings this month: %', v_r;
  end if;
  if (public.customer_savings('year')->>'total')::bigint <> 4500 then raise exception 'savings this year: %', public.customer_savings('year'); end if;
  begin
    perform public.customer_savings('week');
    raise exception 'a week accepted';
  exception when others then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;
  v_r := public.customer_summary();
  if (v_r->>'orders_this_year')::int <> 1 or (v_r->>'saved_this_year')::bigint <> 4500 or v_r->'plan' <> 'null'::jsonb then
    raise exception 'summary without a plan: %', v_r;
  end if;
  insert into public.ration_plans (user_id, section, monthly_budget, people, items)
  values (v_third, 'dark_store', 500000, 4, jsonb_build_array(jsonb_build_object('product_id', p[1], 'quantity', 1), jsonb_build_object('product_id', p[2], 'quantity', 2)));
  v_r := public.customer_summary();
  if (v_r->'plan'->>'items')::int <> 2 or (v_r->'plan'->>'next_date')::date <> (date_trunc('month', core.ist_today()) + interval '1 month')::date then
    raise exception 'summary with a plan: %', v_r;
  end if;

  -- K. Top up -----------------------------------------------------------------------------------
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  v_r := public.top_up_suggestions(v_store);
  if not exists (select 1 from jsonb_array_elements(v_r) x where (x->>'id')::uuid = p[2] and (x->>'quantity')::int = 1)
     or exists (select 1 from jsonb_array_elements(v_r) x where (x->>'id')::uuid = p[1]) then
    raise exception 'top up: p2 is due (every 20 days, 20 days ago), p1 is not (2 days ago): %', v_r;
  end if;

  -- L. Notification preferences -----------------------------------------------------------------
  v_r := public.notification_prefs_get();
  -- Offers start off (0133: marketing needs the customer's yes); order updates start on.
  if not (v_r->>'order_updates')::boolean or v_r->>'offers' <> 'off' then raise exception 'notification defaults: %', v_r; end if;
  if core.offers_due(v_user, null) then raise exception 'offers before a yes'; end if;
  v_r := public.notification_prefs_set(null, 'weekly');
  if not core.offers_due(v_user, null) or core.offers_due(v_user, now() - interval '2 days') then raise exception 'weekly offers'; end if;
  v_r := public.notification_prefs_set(null, 'off');
  if v_r->>'offers' <> 'off' or not (v_r->>'order_updates')::boolean or core.offers_due(v_user, null) then raise exception 'offers off: %', v_r; end if;
  v_r := public.notification_prefs_set(false, null);
  if v_r->>'offers' <> 'off' or (v_r->>'order_updates')::boolean then raise exception 'order updates off keeps offers: %', v_r; end if;
  begin
    perform public.notification_prefs_set(null, 'hourly');
    raise exception 'hourly offers accepted';
  exception when others then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;

  -- M. Rating the last order (a fresh customer: their order two days ago, delivered in 9 minutes) --
  insert into auth.users (phone) values ('919999901184');
  v_third := (select id from public.profiles where phone = '919999901184');
  v_o := pg_temp.disc_order(v_third, v_store, now() - interval '2 days', jsonb_build_array(jsonb_build_array(p[1], 1)));
  perform pg_temp.disc_order(v_third, v_store, now() - interval '20 days', jsonb_build_array(jsonb_build_array(p[1], 1)));
  perform set_config('request.jwt.claim.sub', v_third::text, true);
  v_r := public.last_order_to_rate();
  if (v_r->>'order_id')::uuid <> v_o or (v_r->>'minutes')::int <> 9 or v_r->>'rating' is not null then raise exception 'last order to rate: %', v_r; end if;
  v_r := public.rate_last_order(false, 'Bread was squashed');
  if (v_r->>'rating')::int <> 2 or (v_r->>'good')::boolean then raise exception 'not great: %', v_r; end if;
  v_r := public.rate_last_order(true);
  if (v_r->>'rating')::int <> 5 or (select count(*) from public.order_ratings where order_id = v_o) <> 1 then raise exception 'good: %', v_r; end if;
  perform set_config('request.jwt.claim.sub', v_other::text, true);
  begin
    perform public.admin_order_feedback(v_o);
    raise exception 'a customer read an order''s feedback';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  if (public.admin_order_feedback(v_o)->'order'->>'rating')::int <> 5 then raise exception 'the Console should see the rating'; end if;

  -- N. Nothing without a login --------------------------------------------------------------------
  perform set_config('request.jwt.claim.sub', '', true);
  set local role anon;
  begin
    perform public.deals_today(v_store);
    raise exception 'deals without a login';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.request_product('anything');
    raise exception 'a request without a login';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.product_views;
    raise exception 'views readable without a login';
  exception when insufficient_privilege then null;
  end;
  reset role;
  set local role authenticated;
  begin
    perform 1 from public.product_requests;
    raise exception 'requests readable by any login';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.run_discover_nightly();
    raise exception 'a login ran the nightly job';
  exception when insufficient_privilege then null;
  end;
  reset role;
  raise notice 'discover: home rows ok';
end $$;
rollback;
