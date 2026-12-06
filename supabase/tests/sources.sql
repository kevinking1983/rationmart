-- sources build (0190): next-level review points 151 and 152. Runs after smoke.sql; everything is rolled back.
-- 1. Point 151, the links: admins only make them (label rules), an account keeps the first label of a link an admin
--    made (not an unknown or archived one) and the first app, only until its first order.
-- 2. Saved once at the first order (place_order, untouched): the link's label, else a friend's invite, else the
--    coupon, else the Play Store, else don't know; an online order once paid; a B2B order never; a second order
--    changes nothing.
-- 3. "How did you hear about us?": asked after the first order only, answered or skipped once.
-- 4. Reports > Where customers came from: per source new customers by week, first order amount, ordered again within
--    30 days; per coupon used, new, discount and came back; the answers; Console 2's lists; admins only.
-- 5. Point 152, Off: nothing changes (a second account at one home gets the welcome coupon and the referral reward).
--    On: the welcome coupon is refused at a shared home (WELCOME_USED_AT_HOME), not at another flat of the building
--    or the same door elsewhere, nor for a coupon that is not first-order; the server notes the refusal; no referral
--    reward inside one home; an admin allows one by hand (reason, logged under them; the reward then paid); the
--    settings are admins only, kept in range and logged.
\set ON_ERROR_STOP on
begin;

create function pg_temp.act(p_sub uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', case when p_sub is null then '' else json_build_object('role', 'authenticated')::text end, true);
  perform set_config('request.jwt.claim.role', case when p_sub is null then '' else 'authenticated' end, true);
  perform set_config('request.jwt.claim.sub', coalesce(p_sub::text, ''), true);
end;
$$;

create function pg_temp.refused(p_sql text, p_code text) returns void language plpgsql as $$
begin
  execute p_sql;
  raise exception 'expected % from: %', p_code, p_sql;
exception when others then
  if sqlerrm not like p_code || '%' then
    raise exception 'expected % from %, got %', p_code, p_sql, sqlerrm;
  end if;
end;
$$;

-- A new customer with a home (line1 at a point near RC01).
create function pg_temp.customer(p_phone text, p_line1 text, p_lat double precision, p_lng double precision) returns uuid language plpgsql as $$
declare
  v uuid;
begin
  insert into auth.users (phone) values (p_phone) returning id into v;
  update public.profiles set role = 'customer', full_name = 'Src ' || right(p_phone, 3) where id = v;
  insert into public.addresses (user_id, line1, line2, city, state, pincode, lat, lng) values (v, p_line1, 'Source Street', 'Bengaluru', 'Karnataka', '560001', p_lat, p_lng);
  return v;
end;
$$;

create function pg_temp.addr(p_user uuid) returns uuid language sql as $$
  select id from public.addresses where user_id = p_user order by created_at limit 1;
$$;

-- place_order as the server calls it: 4 toned milks at RC01, cash on delivery or online.
create function pg_temp.order_for(p_user uuid, p_coupon text default null, p_method text default 'cod') returns uuid language sql as $$
  select (public.place_order(p_user, (select id from public.stores where code = 'RC01'), pg_temp.addr(p_user),
                             jsonb_build_array(jsonb_build_object('product_id', (select id from public.products where slug = 'toned-milk'), 'quantity', 4)),
                             p_method::public.payment_method, p_coupon)->>'order_id')::uuid;
$$;

create function pg_temp.src(p_user uuid) returns public.customer_sources language sql as $$
  select s from public.customer_sources s where s.user_id = p_user;
$$;

create temp table sx (k text primary key, id uuid);
grant all on sx to authenticated;

-- ============================================================ Setup
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_staff uuid := (select id from public.profiles where phone = '919999900098');
  v_store uuid := (select id from public.stores where code = 'RC01');
  v_milk uuid := (select id from public.products where slug = 'toned-milk');
begin
  if v_admin is null or v_staff is null or v_store is null or v_milk is null then
    raise exception 'test people or RC01 missing (run after smoke.sql)';
  end if;
  -- Earlier tests opened nearer dark stores: RC01 serves these addresses here (rolled back).
  update public.stores set is_open = false where kind = 'dark_store' and id <> v_store;
  update public.stores set is_open = true where id = v_store;
  perform pg_temp.act(v_admin);
  perform public.staff_record_stock(v_store, v_milk, 'intake', 400, 'sources test');
  perform pg_temp.act(null);
  update public.inventory set listed = true where store_id = v_store and product_id = v_milk;
  insert into public.coupons (code, title, discount_type, discount_value, min_order_amount, per_user_limit, first_order_only, is_active)
  values ('SRCHELLO', 'Welcome', 'flat', 2000, 0, 1, true, true), ('SRCSAVE', 'Save', 'flat', 1000, 0, 5, false, true);
  insert into sx values ('admin', v_admin), ('staff', v_staff), ('store', v_store);
  -- Customers (pins about 1 km from RC01; 0.0001 degrees is about 11 m).
  insert into sx values
    ('link', pg_temp.customer('919999919001', 'Flat 101, Sri Towers', 12.9800, 77.5946)),
    ('friend', pg_temp.customer('919999919002', '12 Friend Road', 12.9810, 77.5950)),
    ('coupon', pg_temp.customer('919999919003', '14 Coupon Road', 12.9820, 77.5950)),
    ('play', pg_temp.customer('919999919004', '16 Play Road', 12.9830, 77.5950)),
    ('none', pg_temp.customer('919999919005', '18 Plain Road', 12.9840, 77.5950)),
    ('online', pg_temp.customer('919999919006', '20 Online Road', 12.9850, 77.5950)),
    ('biz', pg_temp.customer('919999919007', '22 Business Road', 12.9860, 77.5950)),
    -- 152: a home (A), a second account at the same flat (B, pin 5 m away, door written differently), another flat of
    -- the building (C), the same door far away (D), and a referral inside a home (inviter E, friend F at E's flat).
    ('homeA', pg_temp.customer('919999919011', 'Flat 202, Lake View Apartments', 12.9750, 77.6000)),
    ('homeB', pg_temp.customer('919999919012', 'flat-202 lake view apartments', 12.97504, 77.60002)),
    ('homeC', pg_temp.customer('919999919013', 'Flat 203, Lake View Apartments', 12.97502, 77.60001)),
    ('homeD', pg_temp.customer('919999919014', 'Flat 202, Lake View Apartments', 12.9900, 77.6000)),
    ('inviter', pg_temp.customer('919999919015', 'Flat 7, Garden House', 12.9700, 77.6050)),
    ('friendHome', pg_temp.customer('919999919016', 'Flat 7 Garden House', 12.97001, 77.6050)),
    ('offFriend', pg_temp.customer('919999919017', 'Flat 9, Garden House', 12.9705, 77.6052));
  -- A B2B order never counts (customers and businesses kept apart). (The GSTIN gate is not what is tested
  -- here: off for the rest of this rolled-back test, which places no other B2B order.)
  alter table public.orders disable trigger orders_b2b_gstin;
  insert into public.orders (order_number, user_id, store_id, channel, status, address_snapshot, subtotal, total, payment_method, brand_id, legal_entity_id)
  select 'SRC-B2B-1', (select id from sx where k = 'biz'), s2.id, 'b2b', 'placed', '{"line1": "22 Business Road"}'::jsonb, 10000, 10000, 'cod', s2.brand_id, b.legal_entity_id
    from public.stores s2 join core.brands b on b.id = s2.brand_id where s2.code = 'RT01';
  update public.profiles set referred_by = (select id from sx where k = 'inviter') where id in ((select id from sx where k = 'friend'), (select id from sx where k = 'friendHome'), (select id from sx where k = 'offFriend'));
end $$;

-- ============================================================ 1. Links and the label kept until the first order
do $$
declare
  v_admin uuid := (select id from sx where k = 'admin');
  v_staff uuid := (select id from sx where k = 'staff');
  v_link uuid := (select id from sx where k = 'link');
  v jsonb;
begin
  perform pg_temp.act(v_staff);
  perform pg_temp.refused($q$select public.admin_save_source_link('poster-x', 'A poster', 'poster')$q$, 'FORBIDDEN');
  perform pg_temp.refused('select public.admin_source_links()', 'FORBIDDEN');
  perform pg_temp.refused('select public.admin_customer_sources(8)', 'FORBIDDEN');
  perform pg_temp.act(v_admin);
  perform pg_temp.refused($q$select public.admin_save_source_link('Poster Kukatpally!', 'A poster', 'poster')$q$, 'BAD_LABEL');
  perform pg_temp.refused($q$select public.admin_save_source_link('-poster', 'A poster', 'poster')$q$, 'BAD_LABEL');
  perform pg_temp.refused($q$select public.admin_save_source_link('poster-src', '', 'poster')$q$, 'BAD_LINK');
  perform pg_temp.refused($q$select public.admin_save_source_link('poster-src', 'A poster', 'billboard')$q$, 'BAD_LINK');
  v := public.admin_save_source_link('Poster-Src', 'Poster at the bus stop', 'poster');
  perform public.admin_save_source_link('leaflet-src', 'Leaflets in the flats', 'leaflet');
  perform public.admin_save_source_link('old-src', 'An old message', 'message');
  perform public.admin_archive_source_link('old-src', true);
  -- A new title for a link keeps its label.
  v := public.admin_save_source_link('poster-src', 'Poster at the main bus stop', 'poster');
  if (select count(*) from jsonb_array_elements(v->'links') e where e->>'label' = 'poster-src' and e->>'title' = 'Poster at the main bus stop') <> 1
     or jsonb_array_length(v->'links') <> 3 or (select e->>'archived_at' from jsonb_array_elements(v->'links') e where e->>'label' = 'old-src') is null then
    raise exception 'links: %', v;
  end if;
  perform pg_temp.refused($q$select public.admin_archive_source_link('nope-src')$q$, 'NOT_FOUND');

  -- Without a login: refused. An unknown or archived label is not kept; the app is.
  perform pg_temp.act(null);
  perform pg_temp.refused($q$select public.note_my_arrival('poster-src', 'web')$q$, 'UNAUTHENTICATED');
  perform pg_temp.act(v_link);
  v := public.note_my_arrival('nobody-made-this', 'web');
  if (v->>'known')::boolean or (v->>'kept')::boolean or (pg_temp.src(v_link)).link_label is not null or (pg_temp.src(v_link)).first_app <> 'web' then
    raise exception 'an unknown label was kept: % %', v, to_jsonb(pg_temp.src(v_link));
  end if;
  v := public.note_my_arrival('old-src', 'play');
  if (v->>'kept')::boolean or (pg_temp.src(v_link)).first_app <> 'web' then raise exception 'an archived label or a second app was kept: %', v; end if;
  v := public.note_my_arrival(' Poster-Src ', null);
  if not (v->>'kept')::boolean or (v->>'ordered')::boolean or (pg_temp.src(v_link)).link_label <> 'poster-src' then raise exception 'the label was not kept: %', v; end if;
  -- The first label stays.
  v := public.note_my_arrival('leaflet-src', 'web');
  if (v->>'kept')::boolean or (pg_temp.src(v_link)).link_label <> 'poster-src' then raise exception 'a second label replaced the first: %', v; end if;

  -- Others: a coupon customer also opened a link? No: their own labels set below.
  perform pg_temp.act((select id from sx where k = 'play'));
  perform public.note_my_arrival(null, 'play');
  perform pg_temp.act((select id from sx where k = 'friend'));
  perform public.note_my_arrival(null, 'play');   -- a friend's invite comes before the Play Store
  perform pg_temp.act(null);
end $$;

-- ============================================================ 2. Saved once at the first order
do $$
declare
  v_link uuid := (select id from sx where k = 'link');
  v_friend uuid := (select id from sx where k = 'friend');
  v_coupon uuid := (select id from sx where k = 'coupon');
  v_play uuid := (select id from sx where k = 'play');
  v_none uuid := (select id from sx where k = 'none');
  v_online uuid := (select id from sx where k = 'online');
  v_biz uuid := (select id from sx where k = 'biz');
  v_o uuid;
  v_o2 uuid;
  s public.customer_sources;
  v jsonb;
begin
  v_o := pg_temp.order_for(v_link, 'SRCSAVE');
  s := pg_temp.src(v_link);
  if s.source <> 'link' or s.source_detail <> 'poster-src' or s.first_order_id <> v_o then raise exception 'link: %', to_jsonb(s); end if;
  -- Saved once: a later label or order changes nothing.
  perform pg_temp.act(v_link);
  v := public.note_my_arrival('leaflet-src', 'android');
  if not (v->>'ordered')::boolean or (v->>'kept')::boolean then raise exception 'after the first order: %', v; end if;
  perform pg_temp.act(null);
  v_o2 := pg_temp.order_for(v_link);
  -- (One transaction: every order has the same now(); the second is made a minute later.)
  update public.orders set created_at = created_at + interval '1 minute' where id = v_o2;
  if (pg_temp.src(v_link)).first_order_id <> v_o or (pg_temp.src(v_link)).source <> 'link' then raise exception 'the second order changed the source'; end if;
  insert into sx values ('link_o1', v_o), ('link_o2', v_o2);

  insert into sx values ('friend_o1', pg_temp.order_for(v_friend, 'SRCHELLO'));
  s := pg_temp.src(v_friend);
  if s.source <> 'friend' or s.source_detail is not null then raise exception 'friend: %', to_jsonb(s); end if;
  insert into sx values ('coupon_o1', pg_temp.order_for(v_coupon, 'srchello'));
  s := pg_temp.src(v_coupon);
  if s.source <> 'coupon' or s.source_detail <> 'SRCHELLO' then raise exception 'coupon: %', to_jsonb(s); end if;
  insert into sx values ('play_o1', pg_temp.order_for(v_play));
  if (pg_temp.src(v_play)).source <> 'play_store' then raise exception 'play: %', to_jsonb(pg_temp.src(v_play)); end if;
  insert into sx values ('none_o1', pg_temp.order_for(v_none));
  if (pg_temp.src(v_none)).source <> 'unknown' then raise exception 'unknown: %', to_jsonb(pg_temp.src(v_none)); end if;

  -- An online order counts once paid.
  v_o := pg_temp.order_for(v_online, null, 'upi');
  if (select status from public.orders where id = v_o) <> 'pending_payment' then raise exception 'expected an unpaid online order'; end if;
  if (pg_temp.src(v_online)).source is not null then raise exception 'an unpaid order saved the source'; end if;
  update public.orders set status = 'placed' where id = v_o;
  if (pg_temp.src(v_online)).first_order_id is distinct from v_o then raise exception 'the paid order did not save the source'; end if;

  if (pg_temp.src(v_biz)).source is not null then raise exception 'a B2B order saved a source'; end if;
end $$;

-- ============================================================ 3. How did you hear about us?
do $$
declare
  v_coupon uuid := (select id from sx where k = 'coupon');
  v_link uuid := (select id from sx where k = 'link');
begin
  perform pg_temp.act(v_coupon);
  if not public.how_heard_ask((select id from sx where k = 'coupon_o1')) then raise exception 'not asked after the first order'; end if;
  if public.how_heard_ask((select id from sx where k = 'link_o1')) then raise exception 'asked about someone else''s order'; end if;
  perform pg_temp.refused($q$select public.how_heard_answer('tv')$q$, 'BAD_ANSWER');
  if not public.how_heard_answer('poster') then raise exception 'the answer was not saved'; end if;
  if public.how_heard_answer('google') or (pg_temp.src(v_coupon)).heard <> 'poster' then raise exception 'answered twice'; end if;
  if public.how_heard_ask((select id from sx where k = 'coupon_o1')) then raise exception 'asked again after answering'; end if;
  -- The second order is not the first: not asked.
  perform pg_temp.act(v_link);
  if public.how_heard_ask((select id from sx where k = 'link_o2')) then raise exception 'asked at a second order'; end if;
  if not public.how_heard_ask((select id from sx where k = 'link_o1')) then raise exception 'not asked on the first order''s page'; end if;
  if not public.how_heard_answer('skipped') then raise exception 'skip not kept'; end if;
  perform pg_temp.act(null);
end $$;

-- ============================================================ 4. Reports > Where customers came from
do $$
declare
  v_admin uuid := (select id from sx where k = 'admin');
  v jsonb;
  v2 jsonb;
  e jsonb;
  c jsonb;
begin
  -- The link customer ordered again within 30 days (their second order above).
  perform pg_temp.act(v_admin);
  v := public.admin_customer_sources(4);
  if jsonb_array_length(v->'weeks') <> 4 or (v->>'lists')::boolean then raise exception 'weeks: %', v; end if;
  e := (select x from jsonb_array_elements(v->'sources') x where x->>'source' = 'link' and x->>'detail' = 'poster-src');
  if e is null or (e->>'new_customers')::int <> 1 or (e->>'came_back')::int <> 1 or e->>'title' <> 'Poster at the main bus stop'
     or (e->'weeks'->>3)::int <> 1 or (e->>'first_order_total')::bigint <> (select total from public.orders where id = (select id from sx where k = 'link_o1')) then
    raise exception 'link row: %', e;
  end if;
  -- (Earlier tests' customers may be counted too: the other rows are checked for this test's customers at least.)
  for e in select x from jsonb_array_elements(v->'sources') x where x->>'source' in ('friend', 'coupon', 'play_store') loop
    if (e->>'new_customers')::int < 1 or (e->>'still_inside')::int < 1 then raise exception 'source row: %', e; end if;
  end loop;
  if (select count(*) from jsonb_array_elements(v->'sources') x where x->>'source' in ('friend', 'coupon', 'play_store', 'unknown')) <> 4 then raise exception 'sources: %', v->'sources'; end if;
  if (select (x->>'customers')::int from jsonb_array_elements(v->'heard') x where x->>'answer' = 'poster') <> 1
     or (select (x->>'customers')::int from jsonb_array_elements(v->'heard') x where x->>'answer' = 'skipped') <> 1 then
    raise exception 'heard: %', v->'heard';
  end if;
  -- Per coupon: SRCHELLO by two new customers (the friend and the coupon customer), SRCSAVE by the link customer (new).
  c := (select x from jsonb_array_elements(v->'coupons') x where x->>'code' = 'SRCHELLO');
  if c is null or (c->>'used')::int <> 2 or (c->>'new_customers')::int <> 2 or (c->>'discount')::bigint <> 4000 or (c->>'came_back')::int <> 0 then
    raise exception 'SRCHELLO: %', c;
  end if;
  c := (select x from jsonb_array_elements(v->'coupons') x where x->>'code' = 'SRCSAVE');
  if (c->>'used')::int <> 1 or (c->>'new_customers')::int <> 1 or (c->>'came_back')::int <> 1 then raise exception 'SRCSAVE: %', c; end if;
  if (v->'totals'->>'new_customers')::int < 6 then raise exception 'totals: %', v->'totals'; end if;

  -- Console 2's lists: without the link customer's first order, their second is their first and nobody came back.
  v2 := public.report_customer_sources_core(4, array[(select id from sx where k = 'link_o1')], null);
  e := (select x from jsonb_array_elements(v2->'sources') x where x->>'source' = 'link');
  if not (v2->>'lists')::boolean or (e->>'new_customers')::int <> 1 or (e->>'came_back')::int <> 0
     or (e->>'first_order_total')::bigint <> (select total from public.orders where id = (select id from sx where k = 'link_o2')) then
    raise exception 'with the lists: %', e;
  end if;
  c := (select x from jsonb_array_elements(v2->'coupons') x where x->>'code' = 'SRCSAVE');
  if c is not null then raise exception 'the left-out order''s coupon still counts: %', c; end if;
  -- Only these: one customer.
  v2 := public.report_customer_sources_core(4, null, array[(select id from sx where k = 'none_o1')]);
  if (v2->'totals'->>'new_customers')::int <> 1 or (v2->'sources'->0->>'source') <> 'unknown' then raise exception 'only: %', v2; end if;
  -- The links page counts its customers.
  v2 := public.admin_source_links();
  if (select (x->>'customers')::int from jsonb_array_elements(v2->'links') x where x->>'label' = 'poster-src') <> 1 then raise exception 'link counts: %', v2; end if;
  perform pg_temp.act(null);
  if has_function_privilege('anon', 'public.admin_customer_sources(integer)', 'execute')
     or has_function_privilege('authenticated', 'public.report_customer_sources_core(integer, uuid[], uuid[])', 'execute')
     or has_function_privilege('authenticated', 'public.welcome_refusal_note(uuid, uuid, text)', 'execute')
     or not has_function_privilege('service_role', 'public.welcome_refusal_note(uuid, uuid, text)', 'execute') then
    raise exception 'grants';
  end if;
end $$;

-- ============================================================ 5. Point 152: one welcome benefit per home
do $$
declare
  v_admin uuid := (select id from sx where k = 'admin');
  v_staff uuid := (select id from sx where k = 'staff');
  v_a uuid := (select id from sx where k = 'homeA');
  v_b uuid := (select id from sx where k = 'homeB');
  v_c uuid := (select id from sx where k = 'homeC');
  v_d uuid := (select id from sx where k = 'homeD');
  v_inviter uuid := (select id from sx where k = 'inviter');
  v_fh uuid := (select id from sx where k = 'friendHome');
  v_off uuid := (select id from sx where k = 'offFriend');
  v_o uuid;
  v_id bigint;
  v jsonb;
begin
  -- Settings: admins only, in range, logged; Off to start.
  perform pg_temp.act(v_staff);
  perform pg_temp.refused('select public.admin_welcome_rules()', 'FORBIDDEN');
  perform pg_temp.refused($q$select public.admin_set_welcome_rules('{"per_home_on": true}')$q$, 'FORBIDDEN');
  perform pg_temp.refused('select public.admin_welcome_refusals(10)', 'FORBIDDEN');
  perform pg_temp.act(v_admin);
  v := public.admin_welcome_rules();
  if (v->>'per_home_on')::boolean or (v->>'home_metres')::int <> 30 then raise exception 'not Off to start: %', v; end if;
  perform pg_temp.refused($q$select public.admin_set_welcome_rules('{"home_metres": 1}')$q$, 'BAD_RULES');
  perform pg_temp.refused($q$select public.admin_set_welcome_rules('{"per_home_on": "maybe"}')$q$, 'BAD_RULES');
  perform pg_temp.refused($q$select public.admin_set_welcome_rules('[]')$q$, 'BAD_RULES');
  if not exists (select 1 from core.setup_switches() x where x.key = 'welcome_rules.per_home_on' and x.feature and x.href = '/settings#welcome-per-home') then
    raise exception 'the switch is not on the Built, waiting card';
  end if;
  perform pg_temp.act(null);

  -- A uses the welcome coupon at their flat.
  insert into sx values ('a_o1', pg_temp.order_for(v_a, 'SRCHELLO'));

  -- Off: nothing changes. B (same flat) gets it too, and the friend inside the inviter's home gets the reward.
  v_o := pg_temp.order_for(v_b, 'SRCHELLO');
  if not exists (select 1 from public.coupon_redemptions r where r.order_id = v_o) then raise exception 'Off: the coupon was refused'; end if;
  delete from public.coupon_redemptions where order_id = v_o;
  update public.coupons set used_count = used_count - 1 where code = 'SRCHELLO';
  update public.orders set status = 'cancelled' where id = v_o;
  perform pg_temp.order_for(v_inviter);
  v_o := pg_temp.order_for(v_fh);
  update public.orders set status = 'delivered', delivered_at = now() where id = v_o;
  if not exists (select 1 from public.wallet_transactions where order_id = v_o and kind = 'referral')
     and not exists (select 1 from public.referral_rewards_owed where order_id = v_o) then
    raise exception 'Off: no referral reward';
  end if;
  if public.welcome_refusal_note(v_b, pg_temp.addr(v_b), 'SRCHELLO') or exists (select 1 from public.welcome_refusals) then
    raise exception 'Off: a refusal was noted';
  end if;
  -- Take the reward back out, so the same friend's delivery can be tried with the switch On.
  delete from public.wallet_transactions where order_id = v_o and kind = 'referral';
  delete from public.referral_rewards_owed where order_id = v_o;
  update public.orders set status = 'out_for_delivery', delivered_at = null where id = v_o;
  insert into sx values ('fh_o1', v_o);

  -- On.
  perform pg_temp.act(v_admin);
  v := public.admin_set_welcome_rules('{"per_home_on": true}');
  if not (v->>'per_home_on')::boolean then raise exception 'not On: %', v; end if;
  if not exists (select 1 from public.admin_settings_log where setting = 'welcome_rules' and admin_id = v_admin) then raise exception 'the change was not logged'; end if;
  perform pg_temp.act(null);

  -- B: refused at checkout, and nothing is placed.
  perform pg_temp.refused(format('select pg_temp.order_for(%L, %L)', v_b, 'SRCHELLO'), 'WELCOME_USED_AT_HOME');
  if exists (select 1 from public.orders where user_id = v_b and status <> 'cancelled') then raise exception 'the refused order was placed'; end if;
  -- B without the coupon, or with a coupon that is not a welcome one: placed.
  v_o := pg_temp.order_for(v_b, 'SRCSAVE');
  update public.orders set status = 'cancelled' where id = v_o;
  delete from public.coupon_redemptions where order_id = v_o;
  -- Console 2 bringing back an order it voided (ration.restoring) is no new welcome offer: not refused.
  v_o := pg_temp.order_for(v_b);
  perform set_config('ration.restoring', 'on', true);
  insert into public.coupon_redemptions (coupon_id, user_id, order_id) select c.id, v_b, v_o from public.coupons c where c.code = 'SRCHELLO';
  perform set_config('ration.restoring', '', true);
  delete from public.coupon_redemptions where order_id = v_o;
  update public.orders set status = 'cancelled' where id = v_o;
  -- Another flat of the building, and the same door far away: other homes.
  v_o := pg_temp.order_for(v_c, 'SRCHELLO');
  v_o := pg_temp.order_for(v_d, 'SRCHELLO');
  -- The server notes B's refusal (once a day), worked out again; nothing for C.
  if not public.welcome_refusal_note(v_b, pg_temp.addr(v_b), 'srchello') or not public.welcome_refusal_note(v_b, pg_temp.addr(v_b), 'SRCHELLO') then
    raise exception 'the refusal was not noted';
  end if;
  if public.welcome_refusal_note(v_c, pg_temp.addr(v_c), 'SRCHELLO') then raise exception 'another flat noted as refused'; end if;
  if public.welcome_refusal_note(v_b, pg_temp.addr(v_a), 'SRCHELLO') then raise exception 'someone else''s address was taken'; end if;
  if (select count(*) from public.welcome_refusals where user_id = v_b and kind = 'coupon' and coupon_code = 'SRCHELLO' and other_user_id = v_a and why = 'home_used') <> 1 then
    raise exception 'refusal row: %', (select jsonb_agg(to_jsonb(w)) from public.welcome_refusals w);
  end if;
  if (select home from public.welcome_refusals where user_id = v_b) ~ '9199' then raise exception 'a phone number in the list'; end if;

  -- The friend inside the inviter's home: no reward; listed.
  update public.orders set status = 'delivered', delivered_at = now() where id = (select id from sx where k = 'fh_o1');
  if exists (select 1 from public.wallet_transactions where order_id = (select id from sx where k = 'fh_o1') and kind = 'referral')
     or exists (select 1 from public.referral_rewards_owed where order_id = (select id from sx where k = 'fh_o1')) then
    raise exception 'On: the referral reward was paid inside one home';
  end if;
  if not exists (select 1 from public.welcome_refusals where user_id = v_fh and kind = 'referral' and why = 'inviter_home' and other_user_id = v_inviter) then
    raise exception 'the referral refusal was not listed';
  end if;
  -- A friend at another flat of the inviter's building: rewarded.
  v_o := pg_temp.order_for(v_off);
  update public.orders set status = 'delivered', delivered_at = now() where id = v_o;
  if not exists (select 1 from public.wallet_transactions where order_id = v_o and kind = 'referral')
     and not exists (select 1 from public.referral_rewards_owed where order_id = v_o) then
    raise exception 'On: a friend at another flat lost the reward';
  end if;

  -- The Console list, and an admin allowing by hand (a reason, logged under them).
  perform pg_temp.act(v_admin);
  v := public.admin_welcome_refusals(50);
  if not (v->>'on')::boolean or jsonb_array_length(v->'refusals') <> 2 then raise exception 'list: %', v; end if;
  v_id := (select id from public.welcome_refusals where user_id = v_b);
  perform pg_temp.refused(format('select public.admin_welcome_allow(%s, %L)', v_id, ''), 'REASON_REQUIRED');
  v := public.admin_welcome_allow(v_id, 'Separate family on the same floor, checked by phone');
  if (select allowed_by from public.welcome_refusals where id = v_id) <> v_admin then raise exception 'not logged under the admin'; end if;
  perform pg_temp.refused(format('select public.admin_welcome_allow(%s, %L)', v_id, 'again'), 'ALREADY_ALLOWED');
  perform pg_temp.act(null);
  v_o := pg_temp.order_for(v_b, 'SRCHELLO');
  if not exists (select 1 from public.coupon_redemptions where order_id = v_o) then raise exception 'allowed, still refused'; end if;
  -- The referral refusal allowed: the reward is paid now (or kept owed while the wallet is Off).
  perform pg_temp.act(v_admin);
  perform public.admin_welcome_allow((select id from public.welcome_refusals where user_id = v_fh), 'Brothers with their own households');
  perform pg_temp.act(null);
  if not exists (select 1 from public.wallet_transactions where order_id = (select id from sx where k = 'fh_o1') and kind = 'referral')
     and not exists (select 1 from public.referral_rewards_owed where order_id = (select id from sx where k = 'fh_o1')) then
    raise exception 'allowed referral not paid';
  end if;

  -- Off again: nothing is checked.
  update public.welcome_rules set per_home_on = false;
  if public.welcome_refusal_note(v_c, pg_temp.addr(v_c), 'SRCHELLO') then raise exception 'Off: noted'; end if;
end $$;

rollback;
