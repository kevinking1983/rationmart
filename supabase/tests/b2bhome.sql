-- The Business Home (0154, b2bhome build): the starting profiles per type of business (estimates, the Console's
-- edit and its section 8 check), the switch from the type's estimate to the business's own patterns (how long
-- each item lasts, the weekly and monthly patterns), the shop's package and the business's package (the gate,
-- nothing personal in the shop's, the standing order card, popular per type only with two businesses), Buy again
-- for Business apart from the household's, and reminders for Business buyers (business topics and words, their
-- own learnt items only, households never get them). Everything is rolled back.
\set ON_ERROR_STOP on
begin;

create function pg_temp.act(p_sub uuid, p_role text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', case when p_role is null then '' else json_build_object('role', p_role)::text end, true);
  perform set_config('request.jwt.claim.role', coalesce(p_role, ''), true);
  perform set_config('request.jwt.claim.sub', coalesce(p_sub::text, ''), true);
end;
$$;

-- The refusal's message, or 'ok'.
create function pg_temp.refusal(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'ok';
exception when others then
  return sqlerrm;
end;
$$;

-- An India-time moment: '2027-01-12 11:00' read as India time.
create function pg_temp.ist(p text) returns timestamptz language sql immutable as $$
  select (p::timestamp) at time zone 'Asia/Kolkata';
$$;

-- A Business order placed directly as history: [[product_id, quantity], ...], the business's type in its snapshot.
create function pg_temp.bh_order(p_user uuid, p_store uuid, p_at timestamptz, p_items jsonb, p_type text default 'tiffin',
                                 p_status text default 'delivered', p_channel text default 'b2b')
returns uuid language plpgsql as $$
declare
  v_id uuid;
  i jsonb;
  v_total bigint := (select sum((x->>1)::int) * 50000 from jsonb_array_elements(p_items) x);
begin
  perform set_config('ration.any_hours', 'on', true);
  insert into public.orders (user_id, store_id, address_snapshot, business_snapshot, status, payment_method, subtotal, discount, total,
                             created_at, delivered_at, channel)
  values (p_user, p_store, '{"city": "Test"}', case when p_channel = 'b2b' then jsonb_build_object('business_type', p_type, 'business_name', 'Test') end,
          p_status::public.order_status, 'cod', v_total, 0, v_total, p_at,
          case when p_status = 'delivered' then p_at + interval '2 hours' end, p_channel)
  returning id into v_id;
  for i in select * from jsonb_array_elements(p_items) loop
    insert into public.order_items (order_id, product_id, name, unit_label, quantity, unit_price, mrp, line_total)
    values (v_id, (i->>0)::uuid, 'Item', '1 pc', (i->>1)::int, 1000, 1000, (i->>1)::int * 1000);
  end loop;
  perform set_config('ration.any_hours', '', true);
  return v_id;
end;
$$;

do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_shop uuid; v_home uuid;
  v_rava uuid; v_oil uuid; v_dal uuid; v_sugar uuid; v_covers uuid; v_biscuit uuid;
  v_biz uuid; v_b2 uuid; v_b3 uuid; v_b4 uuid; v_rem uuid; v_house uuid; v_nogst uuid;
  v_addr uuid;
  v_res jsonb; v_pkg jsonb; v_pl jsonb; v_msg text; v_n integer; v_txt text;
  v_so uuid; v_day date;
  v_now timestamptz;
  ip public.b2b_item_patterns%rowtype;
  bp public.b2b_business_patterns%rowtype;
  v_send public.notify_sends%rowtype;
  v_topic uuid;
  v_profile jsonb := jsonb_build_object('business_name', 'Annapurna Tiffins', 'gstin', '29ABCDE1234F1ZW', 'legal_name', 'Annapurna Foods',
                                        'business_type', 'tiffin', 'billing_same', true, 'billing_state', '29',
                                        'receiving_days', jsonb_build_array(1, 2, 3, 4, 5, 6, 7),
                                        'receiving_times', jsonb_build_array(jsonb_build_object('from', '06:00', 'to', '09:30')));
begin
  if v_admin is null then
    raise exception 'test admin missing (run after smoke.sql)';
  end if;
  perform pg_temp.act(null, null);
  update public.sections set is_enabled = true, invite_only = false where channel = 'b2b';
  update public.festivals set active = false;
  delete from public.push_tokens;
  delete from public.notify_sends;

  -- ============================================================ Setup: a shop of our own with kitchen-sized packs
  insert into public.stores (name, code, address, lat, lng, service_radius_m, kind, delivery_mode, order_mode, min_order_amount, delivery_fee, free_delivery_above, opens_at, closes_at, gstin)
  values ('B2B Home Shop', 'BHS1', 'Market', 23.0, 88.0, 10000, 'retailer', 'ration', 'auto', 150000, 0, 0, '00:00', '00:00', '29AAACR1234A1Z5') returning id into v_shop;
  insert into public.stores (name, code, address, lat, lng, service_radius_m, opens_at, closes_at)
  values ('B2B Home Household', 'BHH1', 'Market', 23.0, 88.0, 3000, '00:00', '00:00') returning id into v_home;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, is_active, images)
  values ((select id from public.categories where slug = 'atta-rice-dal-besan-sooji-maida'), 'BH Idli Rava', 'bh-idli-rava', '25 kg', 130000, 120000, true, array['https://img.test/bh-rava.jpg'])
  returning id into v_rava;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, is_active, images)
  values ((select id from public.categories where slug = 'oil-ghee-masala-oil'), 'BH Sunflower Oil', 'bh-oil', '15 L', 210000, 200000, true, array['https://img.test/bh-oil.jpg'])
  returning id into v_oil;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, is_active, images)
  values ((select id from public.categories where slug = 'atta-rice-dal-dal'), 'BH Urad Dal', 'bh-urad-dal', '30 kg', 400000, 380000, true, array['https://img.test/bh-dal.jpg'])
  returning id into v_dal;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, is_active, images)
  values ((select id from public.categories where slug = 'oil-ghee-masala-salt-sugar-jaggery'), 'BH Sugar', 'bh-sugar', '50 kg', 230000, 220000, true, array['https://img.test/bh-sugar.jpg'])
  returning id into v_sugar;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, is_active, images)
  values ((select id from public.categories where slug = 'kitchenware-appliances-tissues-disposables'), 'BH Parcel Covers', 'bh-covers', 'pack of 100', 30000, 28000, true, array['https://img.test/bh-covers.jpg'])
  returning id into v_covers;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, is_active, images)
  values ((select id from public.categories where slug = 'bakery-biscuits'), 'BH Biscuits', 'bh-biscuits', '200 g', 3000, 2800, true, array['https://img.test/bh-biscuits.jpg'])
  returning id into v_biscuit;
  insert into public.inventory (store_id, product_id, quantity, listed)
  select v_shop, x, 80, true from unnest(array[v_rava, v_oil, v_dal, v_sugar, v_covers]) x;
  insert into public.inventory (store_id, product_id, quantity, listed) values (v_home, v_biscuit, 80, true), (v_home, v_sugar, 80, true);

  insert into auth.users (phone) select x from unnest(array['919999915401', '919999915402', '919999915403', '919999915404', '919999915405', '919999915406', '919999915407']) x;
  v_biz := (select id from public.profiles where phone = '919999915401');
  v_b2 := (select id from public.profiles where phone = '919999915402');
  v_b3 := (select id from public.profiles where phone = '919999915403');
  v_b4 := (select id from public.profiles where phone = '919999915404');
  v_rem := (select id from public.profiles where phone = '919999915405');
  v_house := (select id from public.profiles where phone = '919999915406');
  v_nogst := (select id from public.profiles where phone = '919999915407');
  update public.profiles set role = 'customer' where id in (v_biz, v_b2, v_b3, v_b4, v_rem, v_house, v_nogst);
  insert into public.addresses (user_id, line1, city, state, pincode, lat, lng) values (v_biz, 'Shop 4, Main Road', 'Hyderabad', 'Telangana', '500084', 23.0, 88.001) returning id into v_addr;
  perform pg_temp.act(v_biz, 'authenticated');
  perform public.save_business_details(v_profile);
  perform pg_temp.act(v_b2, 'authenticated');
  perform public.save_business_details(v_profile || '{"business_name": "Second Tiffins"}');
  perform pg_temp.act(v_b3, 'authenticated');
  perform public.save_business_details(v_profile || '{"business_name": "Third Tiffins"}');
  perform pg_temp.act(v_b4, 'authenticated');
  perform public.save_business_details(v_profile || '{"business_name": "Spice Route", "business_type": "restaurant"}');
  perform pg_temp.act(v_rem, 'authenticated');
  perform public.save_business_details(v_profile || '{"business_name": "Reminder Tiffins"}');
  perform pg_temp.act(null, null);

  -- ============================================================ 1. The starting profiles
  if (select count(*) from public.b2b_type_profiles) <> 9
     or exists (select unnest(array['kirana', 'restaurant', 'tiffin', 'bakery', 'tea_cafe', 'caterer', 'hostel_pg', 'office_pantry', 'other'])
                except select business_type from public.b2b_type_profiles) then
    raise exception 'a starting profile for each of the nine types of business';
  end if;
  -- Every profile passes its own check (section 8 for the hero and the titles), and each says what, how much, how often.
  for v_res in select to_jsonb(t) from public.b2b_type_profiles t loop
    if cardinality(core.b2b_profile_problems(v_res)) > 0 then
      raise exception 'the % profile fails its check: %', v_res->>'business_type', core.b2b_profile_problems(v_res);
    end if;
    if jsonb_array_length(v_res->'items') < 5 or jsonb_array_length(v_res->'hero_tiles') <> 4 or jsonb_array_length(v_res->'hints') = 0 then
      raise exception 'the % profile is thin: %', v_res->>'business_type', v_res;
    end if;
  end loop;
  if (select hero_title from public.b2b_type_profiles where business_type = 'tiffin') <> 'Fresh stock for breakfast kitchens.'
     or (select bulk_title from public.b2b_type_profiles where business_type = 'tiffin') <> 'Bulk packs for kitchens.'
     or (select hints[1] from public.b2b_type_profiles where business_type = 'tiffin') <> 'idli rava 25 kg' then
    raise exception 'the tiffin centre''s words as the boards';
  end if;
  -- What the tiffin profile finds at the shop: the right packs, and how many make the estimate's amount.
  select jsonb_object_agg(m.label, jsonb_build_array(m.product_id, m.quantity)) into v_res from core.b2b_profile_match(v_shop, 'tiffin') m;
  if v_res->'Rava (sooji)' <> jsonb_build_array(v_rava, 1) or v_res->'Sunflower oil' <> jsonb_build_array(v_oil, 1)
     or v_res->'Urad dal' <> jsonb_build_array(v_dal, 1) or v_res->'Sugar' <> jsonb_build_array(v_sugar, 1) or v_res ? 'Idli rice' then
    raise exception 'the tiffin profile at the shop: %', v_res;
  end if;
  -- A pack smaller than the estimate's amount: as many packs as make it (a 5 kg sugar for 50 kg: 10).
  update public.b2b_type_profiles set items = items || '[{"label": "Covers", "words": ["parcel covers"], "amount": 250, "unit": "pcs", "every_days": 7}]'
   where business_type = 'tiffin';
  if (select quantity from core.b2b_profile_match(v_shop, 'tiffin') where product_id = v_covers) <> 3 then
    raise exception 'pieces: 250 covers in packs of 100 is 3 packs';
  end if;

  -- The Console: admins only; the profiles marked as estimates; a sentence that fails section 8 is refused in words.
  perform pg_temp.act(v_biz, 'authenticated');
  if pg_temp.refusal('select public.admin_b2b_home()') <> 'FORBIDDEN' then raise exception 'admin_b2b_home is for admins'; end if;
  if pg_temp.refusal(format('select public.admin_set_b2b_profile(''tiffin'', %L)', '{}')) <> 'FORBIDDEN' then raise exception 'admin_set_b2b_profile is for admins'; end if;
  perform pg_temp.act(v_admin, 'authenticated');
  v_res := public.admin_b2b_home(v_shop);
  if jsonb_array_length(v_res->'profiles') <> 9 or exists (select 1 from jsonb_array_elements(v_res->'profiles') p where not (p->>'estimate')::boolean)
     or (v_res->'store'->>'id')::uuid <> v_shop
     or (select jsonb_array_length(p->'found') from jsonb_array_elements(v_res->'profiles') p where p->>'business_type' = 'tiffin') < 4 then
    raise exception 'the Console''s profiles: %', v_res;
  end if;
  v_pl := (select to_jsonb(t) from public.b2b_type_profiles t where business_type = 'bakery');
  begin
    perform public.admin_set_b2b_profile('bakery', v_pl || '{"hero_title": "Running low on maida? Order now!"}');
    raise exception 'a hero that fails section 8 was saved';
  exception when others then
    if sqlerrm <> 'BAD_PROFILE' then raise; end if;
  end;
  begin
    perform public.admin_set_b2b_profile('bakery', jsonb_set(v_pl, '{items,0,every_days}', '0'));
    raise exception 'an item without how often was saved';
  exception when others then
    if sqlerrm <> 'BAD_PROFILE' then raise; end if;
  end;
  if pg_temp.refusal(format('select public.admin_set_b2b_profile(''shipyard'', %L)', v_pl)) <> 'NOT_FOUND' then
    raise exception 'an unknown type';
  end if;
  v_res := public.admin_set_b2b_profile('bakery', v_pl || '{"hero_title": "Bakery staples, in bakery sizes.", "noun": "Bakeries"}');
  if (select hero_title || '|' || noun from public.b2b_type_profiles where business_type = 'bakery') <> 'Bakery staples, in bakery sizes.|bakeries'
     or (select updated_by from public.b2b_type_profiles where business_type = 'bakery') <> v_admin then
    raise exception 'the bakery profile saved under the admin';
  end if;
  if not exists (select 1 from public.admin_settings_log where setting = 'b2b_profiles' and admin_id = v_admin and after->>'business_type' = 'bakery'
                    and after->>'hero_title' = 'Bakery staples, in bakery sizes.') then
    raise exception 'the profile change is in Settings changes';
  end if;
  -- The Business Home's settings: section 8 on the festival words; numbers within reason; logged.
  if pg_temp.refusal('select public.admin_set_b2b_home_settings(''{"festival_title": "Hurry, {festival} is here!"}'')') <> 'BAD_WORDS' then
    raise exception 'festival words that fail section 8';
  end if;
  if pg_temp.refusal('select public.admin_set_b2b_home_settings(''{"bulk_min_g": 5}'')') <> 'BAD_REQUEST' then
    raise exception 'bulk packs of 5 g';
  end if;
  perform public.admin_set_b2b_home_settings('{"popular_min_orders": 3, "bulk_min_g": 2000}');
  if (select popular_min_orders from public.b2b_home_settings) <> 3 then raise exception 'settings saved'; end if;
  perform pg_temp.act(null, null);

  -- ============================================================ 2. The shop's package (home_store on a B2B shop)
  -- Popular this week: two tiffin centres (3 orders), one restaurant (3 orders, the only one of its type).
  v_now := now();
  perform pg_temp.bh_order(v_b2, v_shop, v_now - interval '1 day', jsonb_build_array(jsonb_build_array(v_rava, 1), jsonb_build_array(v_sugar, 1), jsonb_build_array(v_covers, 2)));
  perform pg_temp.bh_order(v_b2, v_shop, v_now - interval '3 days', jsonb_build_array(jsonb_build_array(v_rava, 1), jsonb_build_array(v_sugar, 1), jsonb_build_array(v_covers, 2)));
  perform pg_temp.bh_order(v_b3, v_shop, v_now - interval '2 days', jsonb_build_array(jsonb_build_array(v_rava, 1), jsonb_build_array(v_sugar, 1), jsonb_build_array(v_covers, 2)));
  perform pg_temp.bh_order(v_b4, v_shop, v_now - interval '1 day', jsonb_build_array(jsonb_build_array(v_dal, 1), jsonb_build_array(v_oil, 1), jsonb_build_array(v_sugar, 1)), 'restaurant');
  perform pg_temp.bh_order(v_b4, v_shop, v_now - interval '2 days', jsonb_build_array(jsonb_build_array(v_dal, 1), jsonb_build_array(v_oil, 1), jsonb_build_array(v_sugar, 1)), 'restaurant');
  perform pg_temp.bh_order(v_b4, v_shop, v_now - interval '4 days', jsonb_build_array(jsonb_build_array(v_dal, 1), jsonb_build_array(v_oil, 1), jsonb_build_array(v_sugar, 1)), 'restaurant');

  -- The gate (0099): no package without a login and a GSTIN that passes.
  perform pg_temp.act(null, 'anon');
  if pg_temp.refusal(format('select public.home_store(%L)', v_shop)) <> 'NOT_FOUND' then raise exception 'a B2B shop''s package without a login'; end if;
  perform pg_temp.act(v_nogst, 'authenticated');
  if pg_temp.refusal(format('select public.home_store(%L)', v_shop)) <> 'NOT_FOUND' then raise exception 'a B2B shop''s package without a GSTIN'; end if;
  perform pg_temp.act(v_biz, 'authenticated');
  v_pkg := public.home_store(v_shop::text);
  if v_pkg->>'section' <> 'b2b' or v_pkg->'store'->>'id' <> v_shop::text or (v_pkg->'fees'->>'min_order')::bigint is null then
    raise exception 'the shop''s package: %', v_pkg - 'categories' - 'places';
  end if;
  -- Built as nobody, yet with the shop's shelves (the caller's role set aside while building).
  select p into v_pl from jsonb_array_elements(v_pkg->'places') p where p->>'kind' = 'bulk';
  if v_pl is null or v_pl->>'subtitle' <> 'Sacks, tins and cases, with the price per kg' or jsonb_array_length(v_pl->'items') < 4
     or exists (select 1 from jsonb_array_elements(v_pl->'items') i where (i->>'pack_g')::int < 2000) then
    raise exception 'bulk packs: %', v_pl;
  end if;
  if v_pkg::text like '%' || v_biz::text || '%' or v_pkg::text like '%' || v_b2::text || '%' or v_pkg::text like '%Annapurna%'
     or v_pkg::text like '%Second Tiffins%' then
    raise exception 'something personal in the shop''s package';
  end if;
  select p into v_pl from jsonb_array_elements(v_pkg->'places') p where p->>'kind' = 'popular' and p->>'type' is null;
  if v_pl is null or v_pl->>'title' <> 'Popular at the shop this week.' or jsonb_array_length(v_pl->'items') < 5
     or (v_pl->'items'->0->>'reason') is null then
    raise exception 'popular at the shop this week: %', v_pl;
  end if;
  select p into v_pl from jsonb_array_elements(v_pkg->'places') p where p->>'kind' = 'popular' and p->>'type' = 'tiffin';
  if v_pl is null or v_pl->>'title' <> 'Popular with {area} {noun} this week.'
     or (select array_agg((i->>'id')::uuid order by i->>'id') from jsonb_array_elements(v_pl->'items') i) <> (select array_agg(x order by x::text) from unnest(array[v_rava, v_sugar, v_covers]) x) then
    raise exception 'popular with tiffin centres (two of them): %', v_pl;
  end if;
  if exists (select 1 from jsonb_array_elements(v_pkg->'places') p where p->>'kind' = 'popular' and p->>'type' = 'restaurant') then
    raise exception 'one restaurant alone makes no popular row for restaurants';
  end if;
  if not exists (select 1 from jsonb_array_elements(v_pkg->'places') p where p->>'kind' = 'kitchen')
     or exists (select 1 from jsonb_array_elements(v_pkg->'places') p where p->>'kind' in ('combos', 'big_packs', 'regional', 'different')) then
    raise exception 'the Business Home''s places, not the household''s: %', jsonb_path_query_array(v_pkg, '$.places[*].kind');
  end if;
  -- The household Home is as it was.
  v_res := public.home_store(v_home::text);
  if v_res->>'section' <> 'ten_min' then raise exception 'the household package: %', v_res->>'section'; end if;

  -- ============================================================ 3. The business's package, on its type's estimate
  perform pg_temp.act(null, 'anon');
  if pg_temp.refusal(format('select public.home_business(%L)', v_shop)) <> 'UNAUTHENTICATED' then raise exception 'home_business without a login'; end if;
  perform pg_temp.act(v_nogst, 'authenticated');
  if pg_temp.refusal(format('select public.home_business(%L)', v_shop)) <> 'NOT_FOUND' then raise exception 'home_business without a GSTIN'; end if;
  perform pg_temp.act(v_biz, 'authenticated');
  if pg_temp.refusal(format('select public.home_business(%L)', v_home)) <> 'NOT_FOUND' then raise exception 'home_business at a household store'; end if;
  v_res := public.home_business(v_shop::text);
  if v_res->>'mode' <> 'estimate' or v_res->'business'->>'name' <> 'Annapurna Tiffins' or v_res->'business'->>'type' <> 'tiffin'
     or v_res->'profile'->'hero'->>'title' <> 'Fresh stock for breakfast kitchens.' or v_res->'profile'->>'noun' <> 'kitchens'
     or jsonb_array_length(v_res->'profile'->'hero'->'tiles') <> 4 or v_res->'standing' <> 'null'::jsonb
     or v_res->'place_order'->>0 not in ('kitchen', 'bulk') then
    raise exception 'the business''s package on its estimate: %', v_res - 'places' - 'order' - 'category_order' - 'tile_order';
  end if;
  select p into v_pl from jsonb_array_elements(v_res->'places') p where p->>'kind' = 'kitchen';
  if v_pl->>'title' <> 'Kitchen basics, a tap away.' or v_pl->'items'->0->>'id' <> v_rava::text
     or not exists (select 1 from jsonb_array_elements(v_pl->'items') i where i->>'id' = v_covers::text and (i->>'quantity')::int = 3) then
    raise exception 'kitchen basics from the tiffin profile: %', v_pl;
  end if;
  select p into v_pl from jsonb_array_elements(v_res->'places') p where p->>'kind' = 'one_tap';
  if v_pl->>'subtitle' <> 'In one tap' or v_pl->>'title' <> 'Rava (sooji), urad dal and sunflower oil' or exists (select 1 from jsonb_array_elements(v_pl->'items') i where i->>'id' = v_sugar::text) then
    raise exception 'in one tap: the weekly staples: %', v_pl;
  end if;
  -- The same version: nothing changed.
  if public.home_business(v_shop::text, v_res->>'version') <> jsonb_build_object('unchanged', true, 'version', v_res->>'version') then
    raise exception 'nothing changed';
  end if;
  -- The day's arrangement is kept with the household's (cleared with them) under its own source.
  if not exists (select 1 from public.home_personal_packages where user_id = v_biz and source = 'b2b:' || v_shop and arrangement->>'mode' = 'estimate') then
    raise exception 'the arrangement is kept';
  end if;
  if not exists (select 1 from public.b2b_business_patterns where user_id = v_biz and orders = 0) then
    raise exception 'a business with no Business order is learnt as on its estimate';
  end if;

  -- The standing order card: the next date open to changes, at today's prices; Skip this one moves it on.
  insert into public.standing_orders (user_id, store_id, address_id, frequency, days, window_from, window_to, payment, starts_on)
  values (v_biz, v_shop, v_addr, 'weekly', '{1,2,3,4,5,6,7}', '06:30', '08:00', 'cod', core.ist_today()) returning id into v_so;
  insert into public.standing_order_items (standing_order_id, day, product_id, quantity) values (v_so, 0, v_rava, 2), (v_so, 0, v_oil, 1);
  v_res := public.home_business(v_shop::text);
  v_day := core.b2b_open_from(now());
  if (v_res->'standing'->>'id')::uuid <> v_so or (v_res->'standing'->>'date')::date <> v_day or (v_res->'standing'->>'items')::int <> 2
     or (v_res->'standing'->>'amount')::bigint <> 2 * 120000 + 200000 or v_res->'standing'->>'window_from' <> '06:30' then
    raise exception 'the standing order card: %', v_res->'standing';
  end if;
  perform public.b2b_standing_skip(v_so, v_day, true);
  if (public.home_business(v_shop::text)->'standing'->>'date')::date <> v_day + 1 then
    raise exception 'Skip this one: the card shows the next date';
  end if;

  -- ============================================================ 4. From the estimate to its own patterns
  -- One delivered Business order: the item lasts as its type's estimate says (oil: 15 L every 7 days); its Home
  -- now comes from its own buying.
  perform pg_temp.act(null, null);
  perform pg_temp.bh_order(v_biz, v_shop, now() - interval '20 days', jsonb_build_array(jsonb_build_array(v_oil, 1)));
  -- A household order of its own (another section): never in its Business Buy again.
  perform pg_temp.bh_order(v_biz, v_home, now() - interval '3 days', jsonb_build_array(jsonb_build_array(v_biscuit, 2)), null, 'delivered', 'ten_min');
  perform pg_temp.act(v_biz, 'authenticated');
  v_res := public.home_business(v_shop::text);
  select * into ip from public.b2b_item_patterns where user_id = v_biz and product_id = v_oil;
  if ip.source <> 'estimate' or ip.usual_gap_days <> 7 or ip.buys <> 1 then
    raise exception 'one buy: the type''s estimate: % %', ip.source, ip.usual_gap_days;
  end if;
  if v_res->>'mode' <> 'own' then raise exception 'the first delivered Business order switches the Home to its own buying'; end if;
  select p into v_pl from jsonb_array_elements(v_res->'places') p where p->>'kind' = 'kitchen';
  if v_pl->'items'->0->>'id' <> v_oil::text or exists (select 1 from jsonb_array_elements(v_pl->'items') i where i->>'id' = v_biscuit::text) then
    raise exception 'kitchen basics from its own Business orders only: %', v_pl;
  end if;
  if exists (select 1 from public.b2b_buy_again(50) b where b.product_id = v_biscuit)
     or exists (select 1 from public.customer_buy_again(50) c where c.product_id in (v_oil, v_rava)) then
    raise exception 'Buy again for Business stays apart from the household''s';
  end if;
  -- Three buys six days apart, on Mondays... (own: the median gap); the weekly pattern.
  perform pg_temp.act(null, null);
  perform pg_temp.bh_order(v_biz, v_shop, now() - interval '14 days', jsonb_build_array(jsonb_build_array(v_oil, 1)));
  perform pg_temp.bh_order(v_biz, v_shop, now() - interval '8 days', jsonb_build_array(jsonb_build_array(v_oil, 1), jsonb_build_array(v_dal, 1)));
  perform pg_temp.bh_order(v_biz, v_shop, now() - interval '2 days', jsonb_build_array(jsonb_build_array(v_oil, 1)));
  perform core.b2b_learn(v_biz, now());
  select * into ip from public.b2b_item_patterns where user_id = v_biz and product_id = v_oil;
  if ip.source <> 'own' or ip.usual_gap_days <> 6 or ip.buys <> 4 or ip.status <> 'waiting'
     or ip.due_at <> (select max(delivered_at) from public.orders where user_id = v_biz and channel = 'b2b') + interval '6 days' then
    raise exception 'own pattern: % gap % buys % %', ip.source, ip.usual_gap_days, ip.buys, ip.status;
  end if;
  -- Urad dal, bought once (30 kg against the estimate's 10 kg a week): it lasts three weeks.
  if (select usual_gap_days from public.b2b_item_patterns where user_id = v_biz and product_id = v_dal) <> 21 then
    raise exception 'the estimate scaled by the amount bought: %', (select usual_gap_days from public.b2b_item_patterns where user_id = v_biz and product_id = v_dal);
  end if;
  select * into bp from public.b2b_business_patterns where user_id = v_biz;
  if bp.orders <> 4 then raise exception 'its orders: %', bp.orders; end if;
  if bp.order_days <> array(select distinct extract(isodow from (now() - x) at time zone 'Asia/Kolkata')::smallint
                              from unnest(array[interval '20 days', interval '14 days', interval '8 days', interval '2 days']) x
                             group by 1 having count(*) >= 1 order by 1) then
    raise exception 'the weekly pattern: %', bp.order_days;
  end if;
  -- The monthly pattern: 40% of its spend in the first five days of the month.
  perform pg_temp.act(null, null);
  perform pg_temp.bh_order(v_b2, v_shop, pg_temp.ist(to_char(now() at time zone 'Asia/Kolkata' - interval '1 month', 'YYYY-MM') || '-02 10:00'), jsonb_build_array(jsonb_build_array(v_rava, 10)));
  perform core.b2b_learn(v_b2, now());
  if not (select month_start from public.b2b_business_patterns where user_id = v_b2) then
    raise exception 'the monthly pattern: % orders', (select orders from public.b2b_business_patterns where user_id = v_b2);
  end if;
  -- The Home follows its patterns from the next open (learnt since: the day's arrangement is made again).
  perform pg_temp.act(v_biz, 'authenticated');
  v_res := public.home_business(v_shop::text);
  if (select arrangement->>'learned_at' from public.home_personal_packages where user_id = v_biz and source = 'b2b:' || v_shop)
     is distinct from (select to_jsonb(learned_at) #>> '{}' from public.b2b_business_patterns where user_id = v_biz) then
    raise exception 'the arrangement follows the newest learning';
  end if;
  select p into v_pl from jsonb_array_elements(v_res->'places') p where p->>'kind' = 'one_tap';
  if v_pl is not null and exists (select 1 from jsonb_array_elements(v_pl->'items') i where i->>'id' = v_dal::text) then
    raise exception 'in one tap: urad dal is not due for three weeks';
  end if;
  -- Changing the profile of its type arranges those Homes again.
  perform pg_temp.act(v_admin, 'authenticated');
  perform public.admin_set_b2b_profile('tiffin', (select to_jsonb(t) from public.b2b_type_profiles t where business_type = 'tiffin'));
  if exists (select 1 from public.home_personal_packages where user_id = v_biz and source = 'b2b:' || v_shop) then
    raise exception 'a profile change clears the arrangements of its type';
  end if;
  perform pg_temp.act(null, null);

  -- ============================================================ 5. Reminders for Business buyers
  update public.notify_settings set is_on = true, store_hours_only = true, min_gap_hours = 6, per_occasion = 1, no_same_hook = true;
  insert into public.push_tokens (user_id, token, platform) values (v_rem, 'ExponentPushToken[bh-rem]', 'android'), (v_house, 'ExponentPushToken[bh-house]', 'android'),
                                                                  (v_b3, 'ExponentPushToken[bh-b3]', 'android');
  -- A winter day (12 Jan 2027): the business bought oil every 10 days (due now); a household customer bought sugar
  -- every 10 days at the household store; the third tiffin centre has one buy (its estimate only).
  v_now := pg_temp.ist('2027-01-12 11:00');
  perform pg_temp.bh_order(v_rem, v_shop, v_now - interval '30 days', jsonb_build_array(jsonb_build_array(v_oil, 1)));
  perform pg_temp.bh_order(v_rem, v_shop, v_now - interval '20 days', jsonb_build_array(jsonb_build_array(v_oil, 1)));
  perform pg_temp.bh_order(v_rem, v_shop, v_now - interval '10 days 2 hours', jsonb_build_array(jsonb_build_array(v_oil, 1)));
  perform pg_temp.bh_order(v_house, v_home, v_now - interval '30 days', jsonb_build_array(jsonb_build_array(v_sugar, 1)), null, 'delivered', 'ten_min');
  perform pg_temp.bh_order(v_house, v_home, v_now - interval '20 days', jsonb_build_array(jsonb_build_array(v_sugar, 1)), null, 'delivered', 'ten_min');
  perform pg_temp.bh_order(v_house, v_home, v_now - interval '10 days 2 hours', jsonb_build_array(jsonb_build_array(v_sugar, 1)), null, 'delivered', 'ten_min');
  -- Off until the lawyer check: nothing planned.
  update public.notify_settings set is_on = false;
  perform core.notify_learn(null, v_now);
  perform core.b2b_learn(null, v_now);
  if core.notify_plan(v_now) <> 0 then raise exception 'the sender stays Off'; end if;
  update public.notify_settings set is_on = true;
  -- The household's learning leaves Business orders out; the Business learning has them.
  if exists (select 1 from public.notify_habits where user_id = v_rem) then raise exception 'household habits from Business orders'; end if;
  if (select source from public.b2b_item_patterns where user_id = v_rem and product_id = v_oil) <> 'own' then raise exception 'the business''s own oil'; end if;
  perform core.notify_plan(v_now);
  select * into v_send from public.notify_sends where user_id = v_rem;
  if v_send.id is null or v_send.hook not like 'b2b_%' or v_send.opens->>'section' <> 'b2b' or v_send.store_id <> v_shop
     or v_send.product_ids <> array[v_oil] then
    raise exception 'a business gets a business message about its own item: %', to_jsonb(v_send);
  end if;
  if not exists (select 1 from public.notify_phrases p join public.notify_topics t on t.id = p.topic_id
                  where p.id = v_send.phrase_id and t.audience = 'business') or cardinality(core.notify_phrase_problems(v_send.body)) > 0 then
    raise exception 'business words that pass section 8: %', v_send.body;
  end if;
  select * into v_send from public.notify_sends where user_id = v_house;
  if v_send.id is null or v_send.hook like 'b2b_%' or v_send.opens ? 'section'
     or exists (select 1 from public.notify_topics t where t.id = v_send.topic_id and t.audience <> 'household') then
    raise exception 'a household gets household words only: %', to_jsonb(v_send);
  end if;
  if exists (select 1 from public.notify_sends where user_id = v_b3) then
    raise exception 'never from a type''s estimate: only its own learnt items';
  end if;
  -- One message per run and person, then the least time between two.
  if core.notify_plan(v_now + interval '1 hour') <> 0 then raise exception 'the least time between two messages'; end if;
  -- The run learns Business buyers too (hourly: those with a Business delivery since).
  update public.notify_state set learned_at = v_now - interval '3 hours', full_learned_at = v_now - interval '4 hours';
  update public.b2b_item_patterns set learned_at = '2001-01-01' where user_id in (v_rem, v_biz);
  perform pg_temp.bh_order(v_rem, v_shop, v_now - interval '2 hours 30 minutes', jsonb_build_array(jsonb_build_array(v_dal, 1)));
  perform public.run_notifier(v_now);
  if (select learned_at from public.b2b_item_patterns where user_id = v_rem and product_id = v_oil) = '2001-01-01'
     or not exists (select 1 from public.b2b_item_patterns where user_id = v_rem and product_id = v_dal) then
    raise exception 'the business with a new Business delivery is learnt again';
  end if;
  if (select learned_at from public.b2b_item_patterns where user_id = v_biz and product_id = v_oil) <> '2001-01-01' then
    raise exception 'the hourly learning read a business with no new delivery';
  end if;
  -- Business topics: three, on; an admin's own topic can write to businesses (the system topics keep theirs).
  if (select count(*) from public.notify_topics where audience = 'business' and is_system and status = 'on') <> 3
     or exists (select 1 from public.notify_topics where key in ('store_news', 'morning', 'weekend', 'month', 'winter', 'festival', 'cooking') and audience <> 'household') then
    raise exception 'the topics'' audiences';
  end if;
  perform pg_temp.act(v_admin, 'authenticated');
  if pg_temp.refusal(format('select public.admin_notifier_topic_audience(%L, ''household'')', (select id from public.notify_topics where key = 'b2b_winter'))) <> 'SYSTEM_TOPIC' then
    raise exception 'a system topic keeps its audience';
  end if;
  insert into public.notify_topics (key, name, occasion, date_from, date_to, opens, created_by) values ('bh_monsoon', 'Monsoon kitchens', 'dates', '06-01', '09-30', 'search', v_admin)
  returning id into v_topic;
  perform public.admin_notifier_topic_audience(v_topic, 'business');
  if (select audience from public.notify_topics where id = v_topic) <> 'business'
     or not exists (select 1 from public.notify_log where topic_id = v_topic and action = 'topic_audience' and admin_id = v_admin) then
    raise exception 'an admin''s topic for businesses, logged';
  end if;
  if not exists (select 1 from jsonb_array_elements(public.admin_notifier()->'topics') t where t->>'key' = 'b2b_winter' and t->>'audience' = 'business') then
    raise exception 'the Console sees each topic''s audience';
  end if;
  perform pg_temp.act(v_biz, 'authenticated');
  if pg_temp.refusal(format('select public.admin_notifier_topic_audience(%L, ''household'')', v_topic)) <> 'FORBIDDEN' then
    raise exception 'admin_notifier_topic_audience is for admins';
  end if;
  perform pg_temp.act(null, null);

  -- ============================================================ 6. Who may call what
  foreach v_txt in array array['public.home_business(text, text)', 'public.admin_b2b_home(uuid)', 'public.admin_set_b2b_profile(text, jsonb)',
                               'public.admin_set_b2b_home_settings(jsonb)', 'public.admin_notifier_topic_audience(uuid, text)'] loop
    if has_function_privilege('anon', v_txt, 'execute') or not has_function_privilege('authenticated', v_txt, 'execute') then
      raise exception '% must need a login', v_txt;
    end if;
  end loop;
  foreach v_txt in array array['core.b2b_learn(uuid, timestamptz)', 'core.home_b2b_store_body(uuid)', 'core.home_b2b_arrange(uuid, uuid, text)',
                               'core.b2b_profile_match(uuid, text)', 'core.notify_b2b_audience()', 'core.home_b2b_standing(uuid, uuid)'] loop
    if has_function_privilege('anon', v_txt, 'execute') or has_function_privilege('authenticated', v_txt, 'execute') then
      raise exception '% is for the database only', v_txt;
    end if;
  end loop;
  foreach v_txt in array array['public.b2b_type_profiles', 'public.b2b_home_settings', 'public.b2b_item_patterns', 'public.b2b_business_patterns'] loop
    if has_table_privilege('anon', v_txt, 'select') or has_table_privilege('authenticated', v_txt, 'select') then
      raise exception '% is read through the functions only', v_txt;
    end if;
  end loop;
end $$;

rollback;
