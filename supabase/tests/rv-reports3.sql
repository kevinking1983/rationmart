-- Review rv-reports3 (0201): fixes in the pause's reports and AI pieces.
-- 1. An expired AI suggestion (0196) loses its texts after 30 days like every unused one (ai_purge_readings).
-- 2. Forecast: "learn month start after" over 365 days learns once the history is that long (it never did).
-- 3. Forecast: with one item asked for, "the festival's items together" still adds up all the festival's items, so
--    the item card answers as the list does.
-- Everything is rolled back.
\set ON_ERROR_STOP on
begin;

create function pg_temp.at_ist(p_day date, p_hour integer default 12) returns timestamptz language sql immutable as $$
  select (p_day + make_time(p_hour, 0, 0))::timestamp at time zone 'Asia/Kolkata';
$$;

create function pg_temp.sale(p_store uuid, p_user uuid, p_day date, p_product uuid, p_qty integer) returns void language plpgsql as $$
declare
  v uuid;
begin
  insert into public.orders (user_id, store_id, address_snapshot, status, payment_method, subtotal, total, created_at, delivered_at, channel)
  values (p_user, p_store, jsonb_build_object('pincode', '560001', 'city', 'Test'), 'delivered', 'cod', p_qty * 1000, p_qty * 1000,
          pg_temp.at_ist(p_day), pg_temp.at_ist(p_day) + interval '20 minutes', 'ten_min')
  returning id into v;
  insert into public.order_items (order_id, product_id, name, unit_label, quantity, unit_price, mrp, line_total)
  values (v, p_product, 'Review test item', '1 pc', p_qty, 1000, 1000, p_qty * 1000);
end;
$$;

-- ============================================================ 1. Expired suggestions' texts go after 30 days
do $$
declare
  v_exp uuid;
  v_ok uuid;
  r record;
begin
  insert into public.ai_recommendations (feature, subject_type, subject_id, input_summary, output, final_output, service_version, provider, status, created_at)
  values ('list_to_cart', 'list', 'rv3', '{"lines": 3, "text": "2 kg rice for Asha, flat 4B"}', '{"items": ["rice"]}', '{"x": 1}', 't', 'local', 'pending',
          now() - interval '15 days')
  returning id into v_exp;
  insert into public.ai_recommendations (feature, subject_type, subject_id, input_summary, output, service_version, provider, status, created_at, decided_at)
  values ('list_to_cart', 'list', 'rv3b', '{"lines": 1, "text": "used"}', '{"items": ["dal"]}', 't', 'local', 'accepted', now() - interval '40 days', now() - interval '40 days')
  returning id into v_ok;
  perform public.purge_housekeeping();
  select * into r from public.ai_recommendations where id = v_exp;
  if r.status <> 'expired' or r.output is null then raise exception 'expired at 15 days, texts kept until 30: %', to_jsonb(r); end if;
  -- 31 days on: the nightly job deletes its texts as it does a rejected one's (the record stays, Expired).
  update public.ai_recommendations set created_at = now() - interval '31 days' where id = v_exp;
  perform public.purge_housekeeping();
  select * into r from public.ai_recommendations where id = v_exp;
  if r.status <> 'expired' or r.output is not null or r.final_output is not null or r.text_deleted_at is null
     or r.input_summary <> '{"lines": 3}'::jsonb then
    raise exception 'an expired suggestion''s texts must go after 30 days: %', to_jsonb(r);
  end if;
  -- A used one keeps its texts (as before).
  if (select output is null from public.ai_recommendations where id = v_ok) then raise exception 'a used suggestion lost its texts'; end if;
  raise notice 'expired texts purged OK';
end $$;

-- ============================================================ 2 and 3. The forecast's calendar
do $$
declare
  v_user uuid;
  v_cat uuid;
  v_a date := (now() at time zone 'Asia/Kolkata')::date - 1;
  se uuid; sf uuid;
  pe uuid; pf1 uuid; pf2 uuid;
  v_fest uuid;
  d date;
  i integer;
  v_one numeric;
  v_all numeric;
begin
  insert into auth.users (phone) values ('919999920301') returning id into v_user;
  insert into public.categories (name, slug) values ('Review rv3 shelf', 'rv3-test-shelf') returning id into v_cat;
  insert into public.stores (name, code, address, lat, lng, kind) values ('Rv3 Old Store', 'RV3E', 'Test road', 12.95, 77.5, 'dark_store') returning id into se;
  insert into public.stores (name, code, address, lat, lng, kind) values ('Rv3 Festival Store', 'RV3F', 'Test road', 12.96, 77.5, 'godown') returning id into sf;
  insert into public.products (category_id, name, slug, unit_label, mrp, price) values (v_cat, 'Rv3 Qzmonth One', 'rv3-qzmonth-one', '1 pc', 1000, 1000) returning id into pe;
  insert into public.products (category_id, name, slug, unit_label, mrp, price) values (v_cat, 'Rv3 Vqfest Barfi', 'rv3-vqfest-barfi', '1 pc', 1000, 1000) returning id into pf1;
  insert into public.products (category_id, name, slug, unit_label, mrp, price) values (v_cat, 'Rv3 Vqfest Halwa', 'rv3-vqfest-halwa', '1 pc', 1000, 1000) returning id into pf2;

  -- ---- 2. Store E: one sale 450 days ago, then a sale every other day for the last 100 days (13 on the 1st to the
  --         5th, 10 on other days). Learning set to need 400 days: 451 days of history is enough.
  perform pg_temp.sale(se, v_user, v_a - 450, pe, 10);
  for i in 0 .. 99 loop
    d := v_a - i;
    if i % 2 = 0 or extract(day from d) <= 5 then
      perform pg_temp.sale(se, v_user, d, pe, case when extract(day from d) <= 5 then 13 else 10 end);
    end if;
  end loop;
  update public.forecast_settings set learn_month_days = 400;
  if not exists (select 1 from core.forecast_month_factors(se, null, v_a) x where x.product_id is null and x.basis = 'store' and x.factor > 1) then
    raise exception 'a location with 451 days of history must learn its month start at 400 days: %',
      (select jsonb_agg(to_jsonb(x)) from core.forecast_month_factors(se, null, v_a) x);
  end if;
  if not exists (select 1 from core.forecast_month_factors(se, pe, v_a) x where x.product_id = pe and x.basis = 'item') then
    raise exception 'the item (51 days sold, first 451 days ago) must learn its own: %', (select jsonb_agg(to_jsonb(x)) from core.forecast_month_factors(se, pe, v_a) x);
  end if;
  -- 500 days: not yet.
  update public.forecast_settings set learn_month_days = 500;
  if exists (select 1 from core.forecast_month_factors(se, null, v_a)) then raise exception 'learned before 500 days of history'; end if;
  -- Under a year: as before (the year's own history; the item's first sale in it is 100 days ago).
  update public.forecast_settings set learn_month_days = 120;
  if exists (select 1 from core.forecast_month_factors(se, pe, v_a) x where x.product_id = pe) then raise exception 'an item with 100 days learned at 120'; end if;
  update public.forecast_settings set learn_month_days = 90;
  if not exists (select 1 from core.forecast_month_factors(se, pe, v_a) x where x.product_id = pe) then raise exception 'an item with 100 days did not learn at 90'; end if;

  -- ---- 3. Store F (a godown with over a year of orders), a festival 10 days on with last year's day: last year the
  --         barfi sold 20 a day on the 3 days before it against 10 a day in the 28 before; the halwa 1 unit in each.
  --         The halwa (too little of its own) takes the festival's items together, whether asked alone or with all.
  insert into public.festivals (slug, name) values ('rv3-test-fest', 'Rv3 Test Festival') returning id into v_fest;
  insert into public.festival_dates (festival_id, day) values (v_fest, v_a + 10), (v_fest, v_a + 10 - 364);
  insert into public.festival_items (festival_id, label, words, quantity, unit) values (v_fest, 'Vqfest sweets', array['vqfest'], 1, 'piece');
  perform pg_temp.sale(sf, v_user, v_a + 10 - 400, pf1, 1);
  for i in 1 .. 31 loop
    d := v_a + 10 - 364 - i;
    perform pg_temp.sale(sf, v_user, d, pf1, case when i <= 3 then 20 else 10 end);
    if i in (2, 20) then perform pg_temp.sale(sf, v_user, d, pf2, 1); end if;
  end loop;
  select max(x.factor) into v_one from core.forecast_festival_days(sf, pf2, v_a + 7, v_a + 9) x where x.basis = 'store';
  select max(x.factor) into v_all from core.forecast_festival_days(sf, null, v_a + 7, v_a + 9) x where x.product_id = pf2 and x.basis = 'store';
  -- Together: (61 / 3) / (281 / 28) = 2.026.
  if v_all is null or v_all <> 2.026 or v_one is distinct from v_all then
    raise exception 'the halwa alone (%) must take the festival''s items together as in the list (%), 2.026', v_one, v_all;
  end if;
  if exists (select 1 from core.forecast_festival_days(sf, pf2, v_a + 7, v_a + 9) x where x.product_id <> pf2) then
    raise exception 'one item asked for: only its days';
  end if;
  raise notice 'forecast calendar fixes OK';
end $$;

rollback;
