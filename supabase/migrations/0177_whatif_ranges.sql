-- 0177 (build "whatif", pause of 5 Dec 2026): Reports > What-if, next-level review points 131 and 212.
-- What-if is an AI feature by the company's definition (a forecasting model): it serves estimates
-- labelled AI and changes nothing.
--
-- Point 131: ranges that include how unsure the guesses are. Each assumption can carry an optional
-- "how sure: from ... to ..." (whatif_assumptions.sure). The simulation (Edge Function what-if, model
-- version 4) draws each such assumption within it, so the result range includes it, and ranks "What
-- moves this answer most" (each assumption moved across its range alone). For a plain number the range
-- is in the assumption's own unit (paise for money); for an assumption of several numbers (customers per
-- area, basket sizes...) it is a share of its values (80 to 120: from 80 % to 120 % of each). The order
-- hours and the morning booking mix have none (a pattern: scaling it changes nothing).
--
-- Point 212: What-if tries every price on Pricing and margins. Three it could not try: the morning
-- delivery prices (stop cost, small margin, free from N deliveries, break-even override), the 2-day
-- van minimum and the carry-bag price. admin_whatif_inputs now reads them (city-wide and each store's
-- own) and the real morning figures; seven new assumptions say how customers take them (below).
-- Information only: "Use this value" still sends only the delivery values and minimums it sent before.
--
-- New: whatif_assumptions.sure (column), seven whatif_assumptions rows, public.admin_whatif_set_sure(jsonb).
-- Replaced (latest definitions): public.admin_whatif_inputs() (0161), public.admin_whatif_set_assumptions(jsonb)
-- (0155), public.admin_whatif_reset_assumptions() (0142). Updated: ai_features 'what_if' purpose.
-- Grants as 0142/0155; the new function as admin_whatif_set_assumptions (admins; not the AI service).

-- ---------------------------------------------------------------------------------------------
-- 1. How sure (point 131)
-- ---------------------------------------------------------------------------------------------
alter table public.whatif_assumptions
  add column sure jsonb check (sure is null or (jsonb_typeof(sure) = 'object' and jsonb_typeof(sure->'from') = 'number'
                                                  and jsonb_typeof(sure->'to') = 'number'
                                                  and (sure->>'from')::numeric >= 0 and (sure->>'to')::numeric >= (sure->>'from')::numeric));
comment on column public.whatif_assumptions.sure is
  'How sure (0177): {"from", "to"}. A plain number''s range in its own unit; an assumption of several numbers: % of its values. Null: taken as exact.';

-- ---------------------------------------------------------------------------------------------
-- 2. The assumptions for the three new values (point 212)
-- ---------------------------------------------------------------------------------------------
insert into public.whatif_assumptions (key, value, seed, source, seed_source, sort) values
  -- 2-day orders placed in a slot where a van already passes nearby (they get the van minimum): a starting guess.
  ('van_nearby_share', '30', '30', 'judgement', 'judgement', 55),
  -- Carry bags are ticked by default; for each ₹1 more, this many points fewer orders keep them (a starting guess).
  ('bag_price_sensitivity', '3', '3', 'judgement', 'judgement', 185),
  -- Morning deliveries: the share of a dark store's households (customers_per_area) with a booking running.
  ('morning_households', '2', '2', 'judgement', 'judgement', 400),
  -- Mornings a booking delivers a week: the test set's patterns (every day, weekdays, Mon Wed Fri alike: 5).
  ('morning_days_per_week', '5', '5', 'test_set', 'test_set', 410),
  -- Half the mornings' items between these (paise): up to three of milk, curd, bread, eggs and paneer, one or two each.
  ('morning_value', '{"low": 8000, "high": 16000}', '{"low": 8000, "high": 16000}', 'judgement', 'judgement', 420),
  -- How long bookings are (% of bookings by deliveries): the test set books 7, 10, 14 or 30 alike.
  ('morning_booking_mix', '{"7": 25, "10": 25, "14": 25, "30": 25}', '{"7": 25, "10": 25, "14": 25, "30": 25}', 'test_set', 'test_set', 430),
  -- What a morning stop really costs us (paise): the rider's drop pay, a share of the round, the bag. Pricing and
  -- margins' "stop cost" is the estimate the fee is worked out from; trying it changes the fee, not this.
  ('morning_stop_real', '2000', '2000', 'judgement', 'judgement', 440)
on conflict (key) do nothing;

update public.ai_features
   set purpose = 'Tries a change (delivery values and minimums with the 2-day van minimum, extra riders at certain hours, a new store''s area, a price change on a group of items, the morning delivery prices, the carry-bag price, and for B2B its minimum and delivery, prices of a group of items and the standing orders'' share) on a simulation of the test set''s customers and businesses and shows the likely results as ranges (orders, average basket, profit, on time; for B2B the shops'' sales, our money from B2B "not yet"), including how sure the owner is of each assumption, with what moves the answer most. Nothing changes for real customers: "Use this value" sends a tried delivery value or minimum to Pricing and margins only after an admin says yes in the confirmation box, through Pricing and margins'' own function, logged under that admin.'
 where key = 'what_if';

-- ---------------------------------------------------------------------------------------------
-- 3. What the page and the simulation read
-- ---------------------------------------------------------------------------------------------
-- As 0161, with (whatif build, 0177): each assumption's "how sure"; the 2-day van minimum (city-wide and each
-- godown's); each store's carry-bag price; the morning delivery prices (city-wide and each dark store's, with
-- whether it takes bookings); the margin on the morning items from real costs (as core.morning_break_even works
-- it out, city-wide) and the bookings running now.
create or replace function public.admin_whatif_inputs()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_28 timestamptz := core.ist_day_start(core.ist_today() - 28);
  v_90 timestamptz := core.ist_day_start(core.ist_today() - 90);
  v_today timestamptz := core.ist_day_start(core.ist_today());
  v_morning_stores uuid[] := coalesce((core.morning_settings()).store_ids, '{}');
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'open', public.ai_feature_open('what_if'),
    'assumptions', (select jsonb_agg(jsonb_build_object('key', a.key, 'value', a.value, 'seed', a.seed, 'source', a.source, 'seed_source', a.seed_source,
                                                        'updated_at', a.updated_at,
                                                        -- whatif (0177, point 131): how sure (null: taken as exact).
                                                        'sure', a.sure,
                                                        -- 0161 (b1): the name only; the What-if service reads this, and a phone
                                                        -- number never goes to it.
                                                        'updated_by_name', (select coalesce(nullif(btrim(p.full_name), ''), 'An admin') from public.profiles p where p.id = a.updated_by))
                                     order by a.sort) from public.whatif_assumptions a),
    'real', jsonb_build_object(
      'rider_pay', (select jsonb_build_object('per_drop', r.own_per_drop, 'per_km', r.own_per_km, 'minimum', r.own_minimum,
                                              'company_per_drop', r.company_per_drop, 'company_per_km', r.company_per_km)
                      from public.rider_pay_rates r where r.id),
      'bag_fee', core.pricing_value('shared.bag_fee', null),
      'bag_cost', core.pricing_value('shared.bag_cost', null),
      'fees', jsonb_build_object(
        'ten_min', jsonb_build_object('min_order', core.pricing_value('ten_min.min_order', null), 'small_cart_fee', core.pricing_value('ten_min.small_cart_fee', null),
                                      'small_cart_below', core.pricing_value('ten_min.small_cart_below', null), 'delivery_fee', core.pricing_value('ten_min.delivery_fee', null),
                                      'free_delivery_from', core.pricing_value('ten_min.free_delivery_from', null)),
        'two_day', jsonb_build_object('min_order', core.pricing_value('two_day.min_order', null), 'small_cart_fee', core.pricing_value('two_day.small_cart_fee', null),
                                      'small_cart_below', core.pricing_value('two_day.small_cart_below', null), 'delivery_fee', core.pricing_value('two_day.delivery_fee', null),
                                      'free_delivery_from', core.pricing_value('two_day.free_delivery_from', null),
                                      -- whatif (0177, point 212): the minimum in a slot where a van already passes nearby.
                                      'van_min_order', core.pricing_value('two_day.van_min_order', null)),
        'b2b', jsonb_build_object('min_order', core.pricing_value('b2b.min_order', null), 'small_cart_fee', 0, 'small_cart_below', 0,
                                  'delivery_fee', core.pricing_value('b2b.delivery_fee', null), 'free_delivery_from', core.pricing_value('b2b.free_delivery_from', null))),
      -- Cost prices: items with a goods-received cost, and the margin on what sold in the last 28 days where the cost was known.
      'cost_items', (select count(distinct c.product_id) from public.inventory_costs c),
      'costed_lines', (select count(*) from public.orders o join public.order_items i on i.order_id = o.id join public.order_item_costs c on c.order_item_id = i.id
                        where o.status = 'delivered' and o.delivered_at >= v_28 and o.delivered_at < v_today),
      -- 0161 (R4): the margin without GST (the items' value less their GST, less the costs less theirs),
      -- as a share of what customers pay for the items, so the model's basket (with GST) times it is profit.
      'margin_pct', (select case when sum(i.line_total) > 0
                                 then round((sum(i.taxable_value) - sum(c.unit_cost * i.quantity * 100.0 / (100 + i.gst_rate))) * 100.0 / sum(i.line_total), 1) end
                       from public.orders o join public.order_items i on i.order_id = o.id join public.order_item_costs c on c.order_item_id = i.id
                      where o.status = 'delivered' and o.delivered_at >= v_28 and o.delivered_at < v_today and c.unit_cost is not null),
      'market_prices', (select count(distinct m.commodity) from public.market_prices m where m.price_date >= core.ist_today() - 30),
      'market_prices_on', (select max(m.price_date) from public.market_prices m),
      -- 0155: B2B. The saved businesses by type (the mix the What-if weighs the orders a week with), and B2B
      -- orders delivered in the last 28 days with the share that came from standing orders.
      'b2b', jsonb_build_object(
        'types', coalesce((select jsonb_object_agg(x.t, x.n) from (select business_type as t, count(*) as n from public.business_profiles
                                                                   where business_type is not null group by 1) x), '{}'::jsonb),
        'orders_28d', (select count(*) from public.orders o where o.channel = 'b2b' and o.status = 'delivered' and o.delivered_at >= v_28 and o.delivered_at < v_today),
        'avg_order_28d', (select round(avg(o.total - o.tip)) from public.orders o where o.channel = 'b2b' and o.status = 'delivered' and o.delivered_at >= v_28 and o.delivered_at < v_today),
        'standing_pct_28d', (select case when count(*) > 0 then round(count(*) filter (where o.standing_order_id is not null) * 100.0 / count(*), 1) end
                               from public.orders o where o.channel = 'b2b' and o.status = 'delivered' and o.delivered_at >= v_28 and o.delivered_at < v_today)),
      -- whatif (0177, point 212): morning deliveries. Pricing and margins' city-wide values; the margin on the morning
      -- items without GST from their latest costs (as core.morning_break_even, 0161; null while no cost is known: the
      -- fee then uses the setting for unknown costs); and the bookings running now (paid, not ended).
      'morning', jsonb_build_object(
        'stop_cost', core.pricing_value('morning.stop_cost', null),
        'margin_pct', core.pricing_value('morning.margin_pct', null),
        'free_from_deliveries', core.pricing_value('morning.free_from_deliveries', null),
        'break_even_override', core.pricing_value('morning.break_even_override', null),
        'cost_rate', (select case when sum(x.price) > 0 and sum((x.price - x.cost) * 100.0 / (100 + x.rate)) > 0
                                  then round(sum((x.price - x.cost) * 100.0 / (100 + x.rate)) / sum(x.price), 4) end
                        from (select core.morning_price(null, m.product_id) as price, coalesce(p.tax_rate, 0) as rate,
                                     (select c.last_unit_cost from public.inventory_costs c where c.product_id = m.product_id order by c.updated_at desc limit 1) as cost
                                from public.morning_items m join public.products p on p.id = m.product_id) x
                       where x.cost is not null and x.price > 0),
        'unknown_cost_margin_pct', (core.morning_settings()).unknown_cost_margin_pct,
        'bookings', (select count(*) from public.morning_bookings b where b.status = 'active'),
        'avg_morning', (select round(avg(b.each_morning)) from public.morning_bookings b where b.status = 'active'),
        'avg_fee', (select round(avg(b.fee_per_morning)) from public.morning_bookings b where b.status = 'active'))),
    'stores', coalesce((select jsonb_agg(jsonb_build_object(
        'id', s.id, 'name', s.name, 'code', s.code, 'kind', s.kind,
        'section', case s.kind when 'dark_store' then 'ten_min' else 'two_day' end,
        'fees', jsonb_build_object(
          'min_order', core.pricing_value(case s.kind when 'dark_store' then 'ten_min' else 'two_day' end || '.min_order', s.id),
          'small_cart_fee', core.pricing_value(case s.kind when 'dark_store' then 'ten_min' else 'two_day' end || '.small_cart_fee', s.id),
          'small_cart_below', core.pricing_value(case s.kind when 'dark_store' then 'ten_min' else 'two_day' end || '.small_cart_below', s.id),
          'delivery_fee', core.pricing_value(case s.kind when 'dark_store' then 'ten_min' else 'two_day' end || '.delivery_fee', s.id),
          'free_delivery_from', core.pricing_value(case s.kind when 'dark_store' then 'ten_min' else 'two_day' end || '.free_delivery_from', s.id),
          -- whatif (0177): the godown's van minimum (a dark store has none).
          'van_min_order', case when s.kind = 'godown' then core.pricing_value('two_day.van_min_order', s.id) end),
        -- whatif (0177): the store's carry-bag price (its own, else city-wide) and, for a dark store, its morning
        -- delivery prices and whether it takes bookings (Settings > Morning deliveries).
        'bag_fee', core.pricing_value('shared.bag_fee', s.id),
        'morning', case when s.kind = 'dark_store' then jsonb_build_object(
          'on', s.id = any (v_morning_stores),
          'stop_cost', core.pricing_value('morning.stop_cost', s.id),
          'margin_pct', core.pricing_value('morning.margin_pct', s.id),
          'free_from_deliveries', core.pricing_value('morning.free_from_deliveries', s.id),
          'break_even_override', core.pricing_value('morning.break_even_override', s.id)) end,
        -- Real orders, the last 28 days (they replace the assumptions after launch).
        'orders_28d', (select count(*) from public.orders o where o.store_id = s.id and o.status = 'delivered' and o.delivered_at >= v_28 and o.delivered_at < v_today),
        'avg_basket_28d', (select round(avg(o.total - o.tip)) from public.orders o where o.store_id = s.id and o.status = 'delivered' and o.delivered_at >= v_28 and o.delivered_at < v_today))
        order by s.kind desc, s.name)
      from public.stores s where s.kind in ('dark_store', 'godown')), '[]'::jsonb),
    -- 0155: the B2B shops. self_delivery: the shop delivers itself and keeps its own minimum and fee (a tried B2B
    -- minimum or delivery fee changes only our own deliveries).
    'b2b_shops', coalesce((select jsonb_agg(jsonb_build_object(
        'id', s.id, 'name', s.name, 'code', s.code, 'kind', 'retailer', 'section', 'b2b',
        'self_delivery', coalesce((r->>'self_delivery')::boolean, false),
        'fees', jsonb_build_object('min_order', coalesce((r->>'min_order')::bigint, 0), 'small_cart_fee', 0, 'small_cart_below', 0,
                                   'delivery_fee', coalesce((r->>'delivery_fee')::bigint, 0), 'free_delivery_from', coalesce((r->>'free_delivery_from')::bigint, 0)),
        'orders_28d', (select count(*) from public.orders o where o.store_id = s.id and o.status = 'delivered' and o.delivered_at >= v_28 and o.delivered_at < v_today),
        'avg_basket_28d', (select round(avg(o.total - o.tip)) from public.orders o where o.store_id = s.id and o.status = 'delivered' and o.delivered_at >= v_28 and o.delivered_at < v_today))
        order by s.name)
      from public.stores s cross join lateral (select core.fee_rules(s.id) as r) f where s.kind = 'retailer'), '[]'::jsonb),
    -- Groups of items for a price change: the top two levels of the catalogue with their share of item
    -- sales in the last 90 days (null: nothing sold, the assumption group_share is used); b2b_share: of B2B sales.
    'categories', coalesce((
      with sold as (
        select p.category_id, sum(i.line_total) as v, sum(i.line_total) filter (where o.channel = 'b2b') as b
          from public.orders o join public.order_items i on i.order_id = o.id join public.products p on p.id = i.product_id
         where o.status = 'delivered' and o.delivered_at >= v_90 and o.delivered_at < v_today
         group by 1
      ), tot as (select sum(v) as t, sum(b) as tb from sold)
      select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'parent_name', pc.name,
                                          'share', case when (select t from tot) > 0
                                                        then round(coalesce((select sum(sold.v) from sold join public.categories c2 on c2.id = sold.category_id
                                                                              where c2.id = c.id or c2.parent_id = c.id), 0) * 100.0 / (select t from tot), 1) end,
                                          'b2b_share', case when (select tb from tot) > 0
                                                            then round(coalesce((select sum(sold.b) from sold join public.categories c2 on c2.id = sold.category_id
                                                                                  where c2.id = c.id or c2.parent_id = c.id), 0) * 100.0 / (select tb from tot), 1) end)
                       order by coalesce(pc.sort_order, c.sort_order), pc.name nulls first, c.sort_order, c.name)
        from public.categories c left join public.categories pc on pc.id = c.parent_id
       where c.is_active and c.owner_store_id is null and (c.parent_id is null or pc.parent_id is null)), '[]'::jsonb));
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 4. Editing them
-- ---------------------------------------------------------------------------------------------
-- As 0155, with the new assumptions' checks (whatif, 0177): the van share, the morning households' share and the
-- booking mix's shares up to 100 %, mornings a week up to 7, the morning value low below high, a mix that is not
-- all zero, the bag sensitivity up to 100 points.
create or replace function public.admin_whatif_set_assumptions(p_values jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  k text;
  v jsonb;
  a public.whatif_assumptions%rowtype;
  v_area_keys constant text[] := array['customers_per_area', 'b2b_businesses_per_area'];
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_values) is distinct from 'object' then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  for k, v in select * from jsonb_each(p_values) loop
    select * into a from public.whatif_assumptions where key = k;
    if not found then
      raise exception 'UNKNOWN_VALUE' using errcode = 'P0001';
    end if;
    if jsonb_typeof(v) <> jsonb_typeof(a.seed)
       or (jsonb_typeof(v) = 'number' and (v::numeric < 0 or v::numeric > 100000000))
       or (jsonb_typeof(v) = 'array' and (jsonb_array_length(v) <> jsonb_array_length(a.seed)
                                         or exists (select 1 from jsonb_array_elements(v) e where jsonb_typeof(e) <> 'number' or e::numeric < 0)))
       or (jsonb_typeof(v) = 'object' and not (k = any (v_area_keys))
           and ((select array_agg(x order by x) from jsonb_object_keys(v) x) is distinct from (select array_agg(x order by x) from jsonb_object_keys(a.seed) x)
                or exists (select 1 from jsonb_each(v) e where jsonb_typeof(e.value) <> 'number' or e.value::numeric < 0)))
       or (k = 'customers_per_area' and (jsonb_typeof(v->'dark_store') is distinct from 'number' or jsonb_typeof(v->'godown') is distinct from 'number'
                                         or jsonb_typeof(coalesce(v->'stores', '{}')) <> 'object'
                                         or exists (select 1 from jsonb_each(coalesce(v->'stores', '{}')) e where jsonb_typeof(e.value) <> 'number' or e.value::numeric < 0)))
       or (k = 'b2b_businesses_per_area' and (jsonb_typeof(v->'shop') is distinct from 'number' or (v->>'shop')::numeric < 0
                                              or jsonb_typeof(coalesce(v->'stores', '{}')) <> 'object'
                                              or exists (select 1 from jsonb_each(coalesce(v->'stores', '{}')) e where jsonb_typeof(e.value) <> 'number' or e.value::numeric < 0)))
       or (k in ('fee_sensitivity', 'minimum_top_up', 'small_cart_top_up', 'group_share', 'on_time_base', 'bag_share', 'item_margin_pct', 'late_loss', 'standing_share',
                 'van_nearby_share', 'morning_households', 'bag_price_sensitivity')
           and v::numeric > 100)
       or (k in ('free_delivery_pull') and (v->>'share')::numeric > 100)
       or (k = 'b2b_orders_per_week' and exists (select 1 from jsonb_each(v) e where e.value::numeric > 50))
       or (k = 'morning_days_per_week' and v::numeric > 7)
       or (k = 'morning_booking_mix' and (exists (select 1 from jsonb_each(v) e where e.value::numeric > 100)
                                          or (select sum(e.value::numeric) from jsonb_each(v) e) <= 0))
       or (k in ('basket_ten_min', 'basket_two_day', 'basket_b2b', 'morning_value') and ((v->>'low')::numeric <= 0 or (v->>'high')::numeric <= (v->>'low')::numeric)) then
      raise exception 'BAD_VALUE:%', k using errcode = 'P0001';
    end if;
    update public.whatif_assumptions set value = v, source = 'owner', updated_by = auth.uid(), updated_at = now()
     where key = k and value is distinct from v;
  end loop;
  return public.admin_whatif_inputs();
end;
$$;

-- How sure (whatif, 0177, point 131): {key: {"from": n, "to": n}, or null to take it as exact}. A plain number's
-- range in its own unit, within what the value may be (a % up to 100, mornings a week up to 7); an assumption of
-- several numbers: % of its values, up to 1000. The value itself need not lie inside: the simulation stretches the
-- range to take it in. The order hours and the booking mix have none. Logged under the admin (settings log); the
-- value's source stays as it was (the range is not the value).
create or replace function public.admin_whatif_set_sure(p_sure jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  k text;
  v jsonb;
  a public.whatif_assumptions%rowtype;
  v_from numeric;
  v_to numeric;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_sure) is distinct from 'object' then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  for k, v in select * from jsonb_each(p_sure) loop
    select * into a from public.whatif_assumptions where key = k;
    if not found then
      raise exception 'UNKNOWN_VALUE' using errcode = 'P0001';
    end if;
    if jsonb_typeof(v) = 'null' then
      update public.whatif_assumptions set sure = null, updated_by = auth.uid(), updated_at = now() where key = k and sure is not null;
      continue;
    end if;
    if k in ('order_hours', 'morning_booking_mix') or jsonb_typeof(v) <> 'object'
       or jsonb_typeof(v->'from') is distinct from 'number' or jsonb_typeof(v->'to') is distinct from 'number'
       or exists (select 1 from jsonb_object_keys(v) x where x not in ('from', 'to')) then
      raise exception 'BAD_VALUE:%', k using errcode = 'P0001';
    end if;
    v_from := (v->>'from')::numeric;
    v_to := (v->>'to')::numeric;
    if v_from < 0 or v_to < v_from
       or (jsonb_typeof(a.seed) = 'number' and v_to > 100000000)
       or (jsonb_typeof(a.seed) = 'object' and v_to > 1000)
       or (k in ('fee_sensitivity', 'minimum_top_up', 'small_cart_top_up', 'group_share', 'on_time_base', 'bag_share', 'item_margin_pct', 'late_loss', 'standing_share',
                 'van_nearby_share', 'morning_households', 'bag_price_sensitivity') and v_to > 100)
       or (k = 'morning_days_per_week' and v_to > 7) then
      raise exception 'BAD_VALUE:%', k using errcode = 'P0001';
    end if;
    update public.whatif_assumptions set sure = jsonb_build_object('from', v_from, 'to', v_to), updated_by = auth.uid(), updated_at = now()
     where key = k and sure is distinct from jsonb_build_object('from', v_from, 'to', v_to);
  end loop;
  return public.admin_whatif_inputs();
end;
$$;

-- "Back to the test set's patterns": as 0142, every assumption to its seed, and (whatif, 0177) taken as exact again
-- (the seeds carry no "how sure"). Logged.
create or replace function public.admin_whatif_reset_assumptions()
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  update public.whatif_assumptions set value = seed, source = seed_source, sure = null, updated_by = auth.uid(), updated_at = now()
   where value is distinct from seed or source <> seed_source or sure is not null;
  return public.admin_whatif_inputs();
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 5. Grants (as 0142 and 0155: admins through their login; the What-if service reads its inputs only)
-- ---------------------------------------------------------------------------------------------
revoke execute on function public.admin_whatif_inputs(), public.admin_whatif_set_assumptions(jsonb), public.admin_whatif_set_sure(jsonb),
  public.admin_whatif_reset_assumptions()
  from public, anon;
grant execute on function public.admin_whatif_inputs(), public.admin_whatif_set_assumptions(jsonb), public.admin_whatif_set_sure(jsonb),
  public.admin_whatif_reset_assumptions()
  to authenticated, service_role;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'ai_service') then
    execute 'grant execute on function public.admin_whatif_inputs() to ai_service';
    execute 'revoke execute on function public.admin_whatif_set_sure(jsonb) from ai_service';
  end if;
end;
$$;
