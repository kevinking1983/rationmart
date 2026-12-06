-- Runs after smoke.sql (pricing build, 0141). Console > Pricing and margins and the delivery-fee
-- model: the decided city-wide values on stores of this test's own (no overrides): 10-minute at every
-- threshold (minimum ₹99, small cart fee ₹20 below ₹149, delivery ₹30 below ₹349, free from ₹349),
-- carry bags by choice (old apps get bags), a store's override, the 2-day minimum and the lower
-- minimum in a slot where a van already passes nearby, B2B for our own deliveries and a shop that
-- delivers itself, the legacy numbers old apps read, the admin functions and their log, rider pay as
-- one source, and true profit per order with a shared trip. Everything here is rolled back.
\set ON_ERROR_STOP on
begin;
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_other uuid := (select id from public.profiles where phone = '919999900071');
  v_rider uuid := (select id from public.profiles where phone = '919999900011');
  v_cat uuid := (select id from public.categories order by sort_order nulls last, name limit 1);
  v_dark uuid; v_gd uuid; v_shop uuid; v_self uuid;
  v_addr uuid; v_near uuid; v_far uuid; v_oaddr uuid; v_baddr uuid;
  p jsonb := '{}'::jsonb;
  v_res jsonb;
  v_rules jsonb;
  v_bill jsonb;
  v_o uuid; v_o2 uuid;
  v_slot1 timestamptz; v_slot2 timestamptz;
  v_err text;
  v_n integer;
  v_route uuid; v_plan uuid;
  v_da double precision; v_db double precision;
  v_pa record; v_pb record;
  v_rep jsonb;
  v_price bigint;
begin
  if v_admin is null or v_user is null or v_other is null or v_rider is null or v_cat is null then
    raise exception 'test data missing (run after smoke.sql)';
  end if;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);

  -- ============================================================ 0. The values as decided, to review
  if (select count(*) from public.pricing_values where store_id is null) <> (select count(*) from public.pricing_keys) then
    raise exception 'every value should have a city-wide row';
  end if;
  if exists (select 1 from public.pricing_values where store_id is null and source = 'migration' and not to_review) then
    raise exception 'every value starts "to review"';
  end if;
  if core.pricing_value('ten_min.min_order') <> 9900 or core.pricing_value('ten_min.small_cart_fee') <> 2000 or core.pricing_value('ten_min.small_cart_below') <> 14900
     or core.pricing_value('ten_min.delivery_fee') <> 3000 or core.pricing_value('ten_min.free_delivery_from') <> 34900
     or core.pricing_value('two_day.min_order') <> 49900 or core.pricing_value('two_day.delivery_fee') <> 0 or core.pricing_value('two_day.van_min_order') <> 29900
     or core.pricing_value('two_day.van_nearby_m') <> 1000 or core.pricing_value('b2b.min_order') <> 150000 or core.pricing_value('b2b.delivery_fee') <> 0
     or core.pricing_value('morning.stop_cost') <> 2000 or core.pricing_value('morning.margin_pct') <> 25 or core.pricing_value('morning.free_from_deliveries') <> 30
     or core.pricing_value('morning.break_even_override') is not null or core.pricing_value('shared.bag_fee') <> 500 then
    raise exception 'the starting values are not the decided ones';
  end if;
  -- Rider pay: the very values of Riders > Delivery rules.
  if core.pricing_value('shared.rider_own_per_drop') <> (select own_per_drop from public.rider_pay_rates where id)
     or core.pricing_value('shared.rider_company_per_km') <> (select company_per_km from public.rider_pay_rates where id) then
    raise exception 'rider pay must be read from rider_pay_rates';
  end if;

  -- ============================================================ Setup: stores of our own, far from the others
  insert into public.stores (name, code, address, lat, lng, service_radius_m, opens_at, closes_at)
  values ('Pricing Dark', 'PRC1', '1 Price Street', 23.0, 88.0, 5000, '00:00', '00:00') returning id into v_dark;
  insert into public.stores (name, code, address, lat, lng, service_radius_m, kind, promised_minutes, opens_at, closes_at, slot_lead_days, slot_days)
  values ('Pricing Godown', 'PRG1', '1 Godown Road', 23.0, 88.02, 30000, 'godown', 2880, '00:00', '00:00', 1, 3) returning id into v_gd;
  update public.stores set slots_from_roster = false where id = v_gd;
  insert into public.delivery_slot_windows (store_id, start_time, end_time, capacity)
  values (v_gd, '09:00', '13:00', 30), (v_gd, '14:00', '18:00', 30);
  insert into public.stores (name, code, address, lat, lng, service_radius_m, kind, delivery_mode, order_mode, min_order_amount, delivery_fee, free_delivery_above, opens_at, closes_at, gstin)
  values ('Pricing Wholesale', 'PRB1', 'Market', 23.0, 88.0, 10000, 'retailer', 'ration', 'review', 10000, 3000, 200000, '00:00', '00:00', '29AAACR1234A1Z5') returning id into v_shop;
  insert into public.stores (name, code, address, lat, lng, service_radius_m, kind, delivery_mode, order_mode, min_order_amount, delivery_fee, free_delivery_above, opens_at, closes_at, gstin)
  values ('Pricing Own Delivery', 'PRS1', 'Market', 23.0, 88.0, 10000, 'retailer', 'self', 'review', 20000, 4000, 300000, '00:00', '00:00', '29AAACR1234A1Z5') returning id into v_self;

  insert into public.addresses (user_id, line1, city, state, pincode, lat, lng) values (v_user, '2 Price Lane', 'Kolkata', 'WB', '700001', 23.0, 88.001) returning id into v_addr;
  -- About 500 m from the other customer's address; and one about 5 km away.
  insert into public.addresses (user_id, line1, city, state, pincode, lat, lng) values (v_user, '3 Price Lane', 'Kolkata', 'WB', '700001', 23.0, 88.015) returning id into v_near;
  insert into public.addresses (user_id, line1, city, state, pincode, lat, lng) values (v_user, '4 Far Lane', 'Kolkata', 'WB', '700001', 23.05, 88.06) returning id into v_far;
  insert into public.addresses (user_id, line1, city, state, pincode, lat, lng) values (v_other, '5 Other Lane', 'Kolkata', 'WB', '700001', 23.0, 88.0199) returning id into v_oaddr;
  v_baddr := v_addr;

  -- Products at the threshold prices (one unit each makes the subtotal).
  for v_price in select unnest(array[9899, 9900, 14899, 14900, 34899, 34900, 29899, 29900, 49899, 49900, 149999, 150000, 19999, 20000]::bigint[]) loop
    insert into public.products (category_id, name, slug, unit_label, mrp, price, images)
    values (v_cat, 'Price ' || v_price, 'pricing-test-' || v_price, '1 pc', v_price, v_price, array['https://img.test/pricing-' || v_price || '.jpg'])
    returning jsonb_set(p, array[v_price::text], to_jsonb(id)) into p;
  end loop;
  insert into public.inventory (store_id, product_id, quantity, listed)
  select s, (v.value #>> '{}')::uuid, 50, true from unnest(array[v_dark, v_gd, v_shop, v_self]) s cross join jsonb_each(p) v
  on conflict (store_id, product_id) do update set quantity = 50, listed = true, reserved = 0;

  -- ============================================================ 1. 10-minute at every threshold
  -- Below the minimum: refused, saying the minimum.
  begin
    perform public.place_order(v_user, v_dark, v_addr, jsonb_build_array(jsonb_build_object('product_id', p->>'9899', 'quantity', 1)), 'cod');
    raise exception 'expected BELOW_MINIMUM';
  exception when others then
    if sqlerrm <> 'BELOW_MINIMUM:9900' then raise; end if;
  end;
  -- ₹99: small cart fee, delivery, bags.
  v_res := public.place_order(v_user, v_dark, v_addr, jsonb_build_array(jsonb_build_object('product_id', p->>'9900', 'quantity', 1)), 'cod');
  if (v_res->>'total')::bigint <> 9900 + 2000 + 3000 + 500 or (v_res->>'small_order_fee')::bigint <> 2000 or (v_res->>'bag_fee')::bigint <> 500
     or (v_res->>'delivery_fee')::bigint <> 3000 or (v_res->>'handling_fee')::bigint <> 2500 or not (v_res->>'carry_bags')::boolean then
    raise exception '₹99 cart: %', v_res;
  end if;
  v_o := (v_res->>'order_id')::uuid;
  if (select (small_order_fee, bag_fee, carry_bags, handling_fee) from public.orders where id = v_o) is distinct from (2000::bigint, 500::bigint, true, 2500::bigint) then
    raise exception 'the order does not keep its fee parts';
  end if;
  -- The bill shows the small cart fee and the bags apart (kind handling, as older apps add up).
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v_bill := public.order_bill(v_o);
  perform set_config('request.jwt.claim.sub', '', true);
  if (select jsonb_agg(f->>'label' order by f->>'label') from jsonb_array_elements(v_bill->'fees') f) <> '["Carry bags", "Delivery fee", "Small cart fee"]'::jsonb
     or exists (select 1 from jsonb_array_elements(v_bill->'fees') f where f->>'part' is not null and f->>'kind' <> 'handling') then
    raise exception 'bill fees: %', v_bill->'fees';
  end if;
  -- ₹148.99: still the small cart fee; ₹149: none.
  v_res := public.place_order(v_user, v_dark, v_addr, jsonb_build_array(jsonb_build_object('product_id', p->>'14899', 'quantity', 1)), 'cod');
  if (v_res->>'total')::bigint <> 14899 + 2000 + 3000 + 500 then raise exception '₹148.99 cart: %', v_res; end if;
  v_res := public.place_order(v_user, v_dark, v_addr, jsonb_build_array(jsonb_build_object('product_id', p->>'14900', 'quantity', 1)), 'cod');
  if (v_res->>'total')::bigint <> 14900 + 3000 + 500 or (v_res->>'small_order_fee')::bigint <> 0 then raise exception '₹149 cart: %', v_res; end if;
  -- ₹348.99: delivery ₹30; ₹349: free.
  v_res := public.place_order(v_user, v_dark, v_addr, jsonb_build_array(jsonb_build_object('product_id', p->>'34899', 'quantity', 1)), 'cod');
  if (v_res->>'total')::bigint <> 34899 + 3000 + 500 then raise exception '₹348.99 cart: %', v_res; end if;
  v_res := public.place_order(v_user, v_dark, v_addr, jsonb_build_array(jsonb_build_object('product_id', p->>'34900', 'quantity', 1)), 'cod');
  if (v_res->>'total')::bigint <> 34900 + 500 or (v_res->>'delivery_fee')::bigint <> 0 then raise exception '₹349 cart: %', v_res; end if;
  if (select bag_cost from public.order_bag_costs where order_id = (v_res->>'order_id')::uuid) is distinct from 0::bigint then
    raise exception 'the bags'' cost is kept per order';
  end if;
  -- Bags unticked: no bag charge, no bags' cost; the order says so (the rider's "No bags" line).
  v_res := public.place_order(v_user, v_dark, v_addr, jsonb_build_array(jsonb_build_object('product_id', p->>'34900', 'quantity', 1)), 'cod',
                              null, 0, null, null, null, false, false);
  if (v_res->>'total')::bigint <> 34900 or (v_res->>'bag_fee')::bigint <> 0 or (v_res->>'carry_bags')::boolean
     or (select carry_bags from public.orders where id = (v_res->>'order_id')::uuid)
     or exists (select 1 from public.order_bag_costs where order_id = (v_res->>'order_id')::uuid) then
    raise exception 'no bags: %', v_res;
  end if;
  -- An old app's total (its ₹5 handling fee = the bags) is accepted as it is.
  v_res := public.place_order(v_user, v_dark, v_addr, jsonb_build_array(jsonb_build_object('product_id', p->>'14900', 'quantity', 1)), 'cod',
                              null, 0, null, 14900 + 3000 + 500);
  if not (v_res->>'carry_bags')::boolean then raise exception 'an order without the choice gets bags'; end if;
  begin
    perform public.place_order(v_user, v_dark, v_addr, jsonb_build_array(jsonb_build_object('product_id', p->>'14900', 'quantity', 1)), 'cod',
                               null, 0, null, 14900 + 3000 + 500, null, false, false);
    raise exception 'expected PRICE_CHANGED';
  exception when others then
    if sqlerrm <> 'PRICE_CHANGED:17900' then raise; end if;
  end;

  -- What old app versions read: the small cart limit as min_order_amount, the delivery fee and free-delivery value.
  if (select (min_order_amount, delivery_fee, free_delivery_above) from public.serving_locations(23.0, 88.001) where channel = 'ten_min')
     is distinct from (14900::bigint, 3000::bigint, 34900::bigint) then
    raise exception 'legacy ten_min numbers: %', (select to_jsonb(x) from public.serving_locations(23.0, 88.001) x where channel = 'ten_min');
  end if;
  if (select (min_order_amount, delivery_fee, free_delivery_above) from public.serving_locations(23.0, 88.001) where channel = 'two_day')
     is distinct from (0::bigint, 0::bigint, 0::bigint) then
    raise exception 'legacy two_day numbers';
  end if;

  -- A store's own value (an override) wins over the city-wide one, for that store only.
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v_res := public.admin_set_pricing_value('ten_min.delivery_fee', 2500, v_dark);
  perform set_config('request.jwt.claim.sub', '', true);
  if not exists (select 1 from jsonb_array_elements(v_res->'overrides') o where o->>'store_code' = 'PRC1' and (o->>'value')::numeric = 2500) then
    raise exception 'override not answered: %', v_res;
  end if;
  v_res := public.place_order(v_user, v_dark, v_addr, jsonb_build_array(jsonb_build_object('product_id', p->>'14900', 'quantity', 1)), 'cod');
  if (v_res->>'delivery_fee')::bigint <> 2500 then raise exception 'the store override is not used: %', v_res; end if;
  if core.pricing_value('ten_min.delivery_fee') <> 3000 then raise exception 'an override must not change the city-wide value'; end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.admin_clear_pricing_override('ten_min.delivery_fee', v_dark);
  perform set_config('request.jwt.claim.sub', '', true);
  if core.pricing_value('ten_min.delivery_fee', v_dark) <> 3000 then raise exception 'removing the override goes back to the city-wide value'; end if;

  -- recompute_order_totals keeps an order from before the bag choice at its ₹5 handling fee.
  update public.orders set carry_bags = null, bag_fee = 0 where id = v_o;
  perform public.recompute_order_totals(v_o);
  if (select (handling_fee, small_order_fee, bag_fee, total) from public.orders where id = v_o) is distinct from (2500::bigint, 2000::bigint, 0::bigint, 9900 + 3000 + 2000 + 500::bigint) then
    raise exception 'an old order recomputed: %', (select to_jsonb(o) from public.orders o where id = v_o);
  end if;

  -- ============================================================ 2. 2-day: the minimum and the van nearby
  select min(slot_start), max(slot_start) into v_slot1, v_slot2 from public.available_slots(v_gd);
  if v_slot1 is null or v_slot1 = v_slot2 then raise exception 'the test godown needs two slots'; end if;
  begin
    perform public.place_order(v_user, v_gd, v_near, jsonb_build_array(jsonb_build_object('product_id', p->>'49899', 'quantity', 1)), 'cod', null, 0, null, null, v_slot1);
    raise exception 'expected BELOW_MINIMUM';
  exception when others then
    if sqlerrm <> 'BELOW_MINIMUM:49900' then raise; end if;
  end;
  -- (from the first address, about 1.4 km from the near one: its own order counts as a van passing by)
  v_res := public.place_order(v_user, v_gd, v_addr, jsonb_build_array(jsonb_build_object('product_id', p->>'49900', 'quantity', 1)), 'cod', null, 0, null, null, v_slot2);
  if (v_res->>'total')::bigint <> 49900 + 500 or (v_res->>'delivery_fee')::bigint <> 0 then raise exception '2-day ₹499: %', v_res; end if;
  -- The other customer's order in slot 1, about 500 m from the near address: a van passes nearby.
  v_res := public.place_order(v_other, v_gd, v_oaddr, jsonb_build_array(jsonb_build_object('product_id', p->>'49900', 'quantity', 1)), 'cod', null, 0, null, null, v_slot1);
  -- The customer sees the slot (only its time) for their own address; not for an address far away, nor someone else's.
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  v_rules := public.pricing_fee_rules(array[v_gd], v_near)->0;
  if not exists (select 1 from jsonb_array_elements_text(v_rules->'van_slots') x where x::timestamptz = v_slot1)
     or exists (select 1 from jsonb_array_elements_text(v_rules->'van_slots') x where x::timestamptz = v_slot2)
     or (v_rules->>'van_min_order')::bigint <> 29900 or (v_rules->>'min_order')::bigint <> 49900 then
    raise exception 'van slots for the near address: %', v_rules;
  end if;
  if jsonb_array_length(public.pricing_fee_rules(array[v_gd], v_far)->0->'van_slots') <> 0 then raise exception 'a far address has no van nearby'; end if;
  if jsonb_array_length(public.pricing_fee_rules(array[v_gd], v_oaddr)->0->'van_slots') <> 0 then raise exception 'someone else''s address must not answer'; end if;
  perform set_config('request.jwt.claim.sub', '', true);
  -- ₹299 in the van slot; not in the other slot; not from the far address.
  begin
    perform public.place_order(v_user, v_gd, v_near, jsonb_build_array(jsonb_build_object('product_id', p->>'29899', 'quantity', 1)), 'cod', null, 0, null, null, v_slot1);
    raise exception 'expected BELOW_MINIMUM';
  exception when others then
    if sqlerrm <> 'BELOW_MINIMUM:29900' then raise; end if;
  end;
  -- "Nearby" is a setting: 100 m and the other customer's stop no longer counts.
  update public.pricing_values set value = 100 where key = 'two_day.van_nearby_m' and store_id is null;
  begin
    perform public.place_order(v_user, v_gd, v_near, jsonb_build_array(jsonb_build_object('product_id', p->>'29900', 'quantity', 1)), 'cod', null, 0, null, null, v_slot1);
    raise exception 'expected BELOW_MINIMUM with a 100 m nearby';
  exception when others then
    if sqlerrm <> 'BELOW_MINIMUM:49900' then raise; end if;
  end;
  update public.pricing_values set value = 1000 where key = 'two_day.van_nearby_m' and store_id is null;
  v_res := public.place_order(v_user, v_gd, v_near, jsonb_build_array(jsonb_build_object('product_id', p->>'29900', 'quantity', 1)), 'cod', null, 0, null, null, v_slot1);
  if (v_res->>'total')::bigint <> 29900 + 500 then raise exception 'van-nearby ₹299: %', v_res; end if;
  begin
    perform public.place_order(v_user, v_gd, v_near, jsonb_build_array(jsonb_build_object('product_id', p->>'29900', 'quantity', 1)), 'cod', null, 0, null, null, v_slot2);
    raise exception 'expected BELOW_MINIMUM in a slot without a van nearby';
  exception when others then
    if sqlerrm <> 'BELOW_MINIMUM:49900' then raise; end if;
  end;
  begin
    perform public.place_order(v_user, v_gd, v_far, jsonb_build_array(jsonb_build_object('product_id', p->>'29900', 'quantity', 1)), 'cod', null, 0, null, null, v_slot1);
    raise exception 'expected BELOW_MINIMUM from a far address';
  exception when others then
    if sqlerrm <> 'BELOW_MINIMUM:49900' then raise; end if;
  end;

  -- ============================================================ 3. B2B
  if not exists (select 1 from public.business_profiles where user_id = v_user) then
    insert into public.business_profiles (user_id, business_name, gstin, business_type) values (v_user, 'Pricing Cafe', '29ABCDE1234F1ZW', 'tea_cafe');
  end if;
  update public.sections set is_enabled = true, invite_only = false where channel = 'b2b';
  -- Our own deliveries: minimum ₹1,500, delivery free.
  begin
    perform public.b2b_place_order(v_user, v_shop, v_baddr, jsonb_build_array(jsonb_build_object('product_id', p->>'149999', 'quantity', 1)), 'cod');
    raise exception 'expected BELOW_MINIMUM';
  exception when others then
    if sqlerrm <> 'BELOW_MINIMUM:150000' then raise; end if;
  end;
  v_res := public.b2b_place_order(v_user, v_shop, v_baddr, jsonb_build_array(jsonb_build_object('product_id', p->>'150000', 'quantity', 1)), 'cod');
  if (v_res->>'total')::bigint <> 150000 or (v_res->>'delivery_fee')::bigint <> 0 or (select carry_bags or bag_fee > 0 from public.orders where id = (v_res->>'order_id')::uuid) then
    raise exception 'B2B our delivery: %', v_res;
  end if;
  -- A shop that delivers itself keeps its own minimum (₹200) and fee (₹40 below ₹3,000).
  begin
    perform public.b2b_place_order(v_user, v_self, v_baddr, jsonb_build_array(jsonb_build_object('product_id', p->>'19999', 'quantity', 1)), 'cod');
    raise exception 'expected BELOW_MINIMUM';
  exception when others then
    if sqlerrm <> 'BELOW_MINIMUM:20000' then raise; end if;
  end;
  v_res := public.b2b_place_order(v_user, v_self, v_baddr, jsonb_build_array(jsonb_build_object('product_id', p->>'20000', 'quantity', 1)), 'cod');
  if (v_res->>'total')::bigint <> 20000 + 4000 or (v_res->>'delivery_fee')::bigint <> 4000 then raise exception 'B2B self delivery: %', v_res; end if;
  if (select (r->>'self_delivery')::boolean and (r->>'min_order')::bigint = 20000 from (select public.pricing_fee_rules(array[v_self])->0 as r) x) is not true then
    raise exception 'self delivery rules';
  end if;

  -- ============================================================ 4. The admin functions and the log
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform public.admin_set_pricing_value('ten_min.delivery_fee', 1000);
    raise exception 'expected FORBIDDEN';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  begin
    perform public.admin_pricing_margins();
    raise exception 'expected FORBIDDEN';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  begin
    perform public.admin_set_pricing_value('ten_min.delivery_fee', 99999999);
    raise exception 'expected BAD_VALUE';
  exception when others then
    if sqlerrm <> 'BAD_VALUE' then raise; end if;
  end;
  begin
    perform public.admin_set_pricing_value('ten_min.delivery_fee', 2500, v_gd);
    raise exception 'expected NOT_FOR_STORE';
  exception when others then
    if sqlerrm <> 'NOT_FOR_STORE' then raise; end if;
  end;
  begin
    perform public.admin_set_pricing_value('shared.rider_own_per_km', 500, v_dark);
    raise exception 'expected NOT_FOR_STORE for rider pay';
  exception when others then
    if sqlerrm <> 'NOT_FOR_STORE' then raise; end if;
  end;
  -- "Use this value" from the What-if page: the value changes, keeps "to review", logged as from What-if under the admin.
  v_res := public.admin_set_pricing_value('ten_min.free_delivery_from', 39900, null, 'what_if');
  if (v_res->>'value')::numeric <> 39900 or not (v_res->>'to_review')::boolean or v_res->>'source' <> 'what_if' then raise exception 'what-if value: %', v_res; end if;
  if not exists (select 1 from public.admin_settings_log where setting = 'pricing_margins' and admin_id = v_admin
                   and after->>'value_name' = '10-minute · Free delivery from · city-wide' and before->>'value' = '₹349' and after->>'value' = '₹399'
                   and after->>'from' = 'What-if page') then
    raise exception 'the change is not logged: %', (select jsonb_agg(to_jsonb(l)) from public.admin_settings_log l where setting = 'pricing_margins');
  end if;
  -- The owner's review.
  v_res := public.admin_mark_pricing_reviewed('ten_min.free_delivery_from', null, true);
  if (v_res->>'to_review')::boolean then raise exception 'not marked reviewed'; end if;
  -- Rider pay: one source with Riders > Delivery rules.
  v_res := public.admin_set_pricing_value('shared.rider_own_per_km', 1000);
  if (select own_per_km from public.rider_pay_rates where id) <> 1000 or (v_res->>'value')::numeric <> 1000 then raise exception 'rider pay not written to rider_pay_rates'; end if;
  if (public.admin_rider_pay_rates()->>'own_per_km')::bigint <> 1000 then raise exception 'Riders page must show the same value'; end if;
  v_res := public.admin_pricing_margins();
  if jsonb_array_length(v_res->'values') <> (select count(*) from public.pricing_keys)
     or not exists (select 1 from jsonb_array_elements(v_res->'stores') s where s->>'code' = 'PRB1')
     or exists (select 1 from jsonb_array_elements(v_res->'stores') s where s->>'code' = 'PRS1') then
    raise exception 'admin_pricing_margins: %', v_res->'stores';
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
  update public.rider_pay_rates set own_per_km = 900, own_per_drop = 2500, own_minimum = 3500 where id;

  -- ============================================================ 5. True profit with a shared trip
  -- Two 2-day orders on one van route: the drop pay to each, the trip's km pay split by each
  -- order's share of the distance (godown to door), whatever each line's own km pay was.
  v_res := public.place_order(v_user, v_gd, v_addr, jsonb_build_array(jsonb_build_object('product_id', p->>'49900', 'quantity', 1)), 'cod', null, 0, null, null, v_slot2);
  v_o := (v_res->>'order_id')::uuid;
  v_res := public.place_order(v_user, v_gd, v_far, jsonb_build_array(jsonb_build_object('product_id', p->>'49900', 'quantity', 2)), 'cod', null, 0, null, null, v_slot2,
                              false, false);
  v_o2 := (v_res->>'order_id')::uuid;
  update public.orders set rider_id = v_rider where id in (v_o, v_o2);
  if (select count(*) from public.rider_tab_lines where order_id in (v_o, v_o2) and status <> 'void') <> 2 then raise exception 'no tab lines for the trip'; end if;
  update public.rider_tab_lines set drop_pay = 2500, km_pay = 3000, pay = 5500 where order_id = v_o and status <> 'void';
  update public.rider_tab_lines set drop_pay = 2500, km_pay = 1000, pay = 3500 where order_id = v_o2 and status <> 'void';
  insert into public.two_day_plans (store_id, window_id, slot_start, slot_end, status, travel, depart_at, release_at)
  select v_gd, w.id, v_slot2, v_slot2 + interval '4 hours', 'released', 'straight_line', v_slot2 - interval '30 minutes', v_slot2 - interval '10 hours'
    from public.delivery_slot_windows w where w.store_id = v_gd and w.start_time = (v_slot2 at time zone 'Asia/Kolkata')::time
  returning id into v_plan;
  insert into public.two_day_routes (plan_id, rider_id, vehicle_type, drops, kg, max_drops, max_kg, distance_m, finish_at)
  values (v_plan, v_rider, 'van', 2, 3, 20, 500, 12000, v_slot2 + interval '3 hours') returning id into v_route;
  insert into public.two_day_stops (plan_id, route_id, order_id, seq, eta, drops, kg)
  values (v_plan, v_route, v_o, 1, v_slot2 + interval '1 hour', 1, 1), (v_plan, v_route, v_o2, 2, v_slot2 + interval '2 hours', 1, 2);
  -- Item costs: ₹400 a unit.
  insert into public.order_item_costs (order_item_id, order_id, unit_cost)
  select i.id, i.order_id, 40000 from public.order_items i where i.order_id in (v_o, v_o2)
  on conflict (order_item_id) do update set unit_cost = 40000;
  update public.pricing_values set value = 300 where key = 'shared.bag_cost' and store_id is null;
  -- (the bags' cost is kept when the order is placed: this order's was ₹0; set it as if ₹3 then)
  update public.order_bag_costs set bag_cost = 300 where order_id = v_o;
  v_da := extensions.st_distance(extensions.st_point(88.02, 23.0)::extensions.geography, extensions.st_point(88.001, 23.0)::extensions.geography);
  v_db := extensions.st_distance(extensions.st_point(88.02, 23.0)::extensions.geography, extensions.st_point(88.06, 23.05)::extensions.geography);
  select * into v_pa from core.order_true_profit(array[v_o]);
  select * into v_pb from core.order_true_profit(array[v_o2]);
  if not v_pa.shared_trip or v_pa.trip_orders <> 2 or v_pa.drop_pay <> 2500 or v_pb.drop_pay <> 2500
     or v_pa.km_pay <> round(4000 * v_da / (v_da + v_db)) or v_pb.km_pay <> round(4000 * v_db / (v_da + v_db))
     or v_pa.minimum_top_up <> 0 or v_pa.delivery_cost <> v_pa.drop_pay + v_pa.km_pay then
    raise exception 'shared trip split: % / % (distances % and %)', to_jsonb(v_pa), to_jsonb(v_pb), v_da, v_db;
  end if;
  -- profit = items + fees + bags charged - discount - item costs - delivery cost - bags' cost
  -- money build (0161, R4): less the GST to pay (these items are at 0 %: the carry-bag charge's 18 %, ₹0.76).
  if v_pa.items <> 49900 or v_pa.fees <> 0 or v_pa.bag_charge <> 500 or v_pa.item_cost <> 40000 or not v_pa.cost_known or v_pa.bag_cost <> 300
     or v_pa.sale_gst <> 76 or v_pa.cost_gst <> 0
     or v_pa.profit <> 49900 + 500 - 40000 - v_pa.delivery_cost - 300 - 76 then
    raise exception 'true profit A: %', to_jsonb(v_pa);
  end if;
  if v_pb.bag_charge <> 0 or v_pb.bag_cost <> 0 or v_pb.item_cost <> 80000 or v_pb.sale_gst <> 0 or v_pb.profit <> 99800 - 80000 - v_pb.delivery_cost then
    raise exception 'true profit B: %', to_jsonb(v_pb);
  end if;
  -- A minimum top-up goes to its own order; a superseded plan is no trip.
  update public.rider_tab_lines set pay = 7000 where order_id = v_o and status <> 'void';
  select * into v_pa from core.order_true_profit(array[v_o]);
  if v_pa.minimum_top_up <> 1500 or v_pa.delivery_cost <> 2500 + v_pa.km_pay + 1500 then raise exception 'top-up: %', to_jsonb(v_pa); end if;
  update public.two_day_plans set status = 'superseded' where id = v_plan;
  select * into v_pa from core.order_true_profit(array[v_o]);
  if v_pa.shared_trip or v_pa.km_pay <> 3000 then raise exception 'a superseded plan is no trip: %', to_jsonb(v_pa); end if;
  update public.two_day_plans set status = 'released' where id = v_plan;
  -- A free-delivery coupon is not counted twice: no delivery fee, and no discount on top.
  insert into public.coupons (code, title, discount_type, discount_value, min_order_amount, first_order_only) values ('PRFREE', 'Free delivery', 'free_delivery', 0, 0, false);
  v_res := public.place_order(v_user, v_dark, v_addr, jsonb_build_array(jsonb_build_object('product_id', p->>'14900', 'quantity', 1)), 'cod', 'PRFREE');
  select * into v_pa from core.order_true_profit(array[(v_res->>'order_id')::uuid]);
  if (v_res->>'total')::bigint <> 14900 + 500 or v_pa.fees <> 0 or v_pa.discount <> 0 or v_pa.bag_charge <> 500 then
    raise exception 'free-delivery coupon: % / %', v_res, to_jsonb(v_pa);
  end if;
  -- The order page (admins only) and Reports > Margin (lowest first; Console 2 calls the same core).
  update public.orders set status = 'delivered', delivered_at = now() where id in (v_o, v_o2);
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform public.admin_order_profit(v_o);
    raise exception 'expected FORBIDDEN';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  if (public.admin_order_profit(v_o)->>'profit')::bigint <> (select profit from core.order_true_profit(array[v_o])) then raise exception 'admin_order_profit'; end if;
  v_rep := public.admin_margin_report((now() at time zone 'Asia/Kolkata')::date, (now() at time zone 'Asia/Kolkata')::date, v_gd);
  if (v_rep->>'orders_count')::int <> 2 or (v_rep->'orders'->0->>'profit')::bigint > (v_rep->'orders'->1->>'profit')::bigint
     or (select (s->>'true_profit')::bigint from jsonb_array_elements(v_rep->'stores') s where s->>'code' = 'PRG1')
        <> (select sum(profit) from core.order_true_profit(array[v_o, v_o2])) then
    raise exception 'margin report: %', v_rep;
  end if;
  -- Console 2's real figures: an order left out is left out of the list too.
  if jsonb_array_length(public.report_admin_margin_report_core((now() at time zone 'Asia/Kolkata')::date, (now() at time zone 'Asia/Kolkata')::date, v_gd, array[v_o], null)->'orders') <> 1 then
    raise exception 'the real figures must leave the order out';
  end if;
  perform set_config('request.jwt.claim.sub', '', true);

  -- ============================================================ 6. Grants
  if not has_function_privilege('anon', 'public.pricing_fee_rules(uuid[], uuid)', 'execute') then raise exception 'visitors read the prices'; end if;
  if has_function_privilege('anon', 'public.admin_set_pricing_value(text, numeric, uuid, text, boolean)', 'execute')
     or has_function_privilege('anon', 'public.admin_order_profit(uuid)', 'execute')
     or has_function_privilege('authenticated', 'public.place_order(uuid, uuid, uuid, jsonb, public.payment_method, text, bigint, text, bigint, timestamptz, boolean, boolean)', 'execute') then
    raise exception 'grants too wide';
  end if;
  if has_table_privilege('authenticated', 'public.order_bag_costs', 'select') and exists (
       select 1 from pg_policies where tablename = 'order_bag_costs' and qual not like '%is_admin%') then
    raise exception 'bag costs are for admins only';
  end if;
  raise notice 'pricing ok';
end $$;
rollback;
