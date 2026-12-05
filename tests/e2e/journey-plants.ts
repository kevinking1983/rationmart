// journeys build (point 213): the data each browser journey starts from, as SQL the test runs against the
// stack's database (journey-helpers.ts, plant()). Only what a person could not do on a screen in a few seconds
// (an order delivered last week, a refund the gateway gave up on, a 2-day plan) is put in this way; everything
// the journey is about is then done on the screen.
//
// Plain functions that return SQL text (no Playwright here), so each one can be tried on its own against any
// database built from the migrations and seeds. Each plant:
// * makes its own stores, people and items with the run's tag in their names (a retry or a second run never
//   meets the first one's rows), far from the seeded stores (lat 23-26, lng 70-89: nobody's address is there);
// * runs as the database's superuser in one psql session, like the SQL tests (supabase/tests), and ends by
//   printing one line of JSON with the ids and numbers the journey needs.
// Phone numbers of people who never log in are random 9170xxxxxxxx numbers; the people who log in are made
// through Auth by the journey itself (console-helpers.ts, ensurePerson) and their ids passed in here.

/** A value for SQL: quoted text, a number, or null. */
const q = (v: string | number | null | undefined): string =>
  v === null || v === undefined ? "null" : typeof v === "number" ? String(v) : `'${String(v).replace(/'/g, "''")}'`;

/** A uuid passed in from the journey (checked, so nothing else reaches the SQL). */
const id = (v: string): string => {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)) throw new Error(`not an id: ${v}`);
  return `'${v}'::uuid`;
};

/** The run's tag: 5 capital letters and digits (store codes and names). */
const tagOf = (tag: string): string => {
  if (!/^[A-Z0-9]{5}$/.test(tag)) throw new Error(`a tag is 5 capital letters or digits: ${tag}`);
  return tag;
};

/**
 * Helpers every plant uses, as temporary functions of the session:
 * e2e_user (a person with no login: random number, a name and a role), e2e_store (a store of ours far away),
 * e2e_product (an item in the first category), e2e_address (the person's address beside the store),
 * e2e_ord and e2e_line (orders as the stores leave them, as supabase/tests/opsreports.sql writes them).
 */
const PRELUDE = `
\\set ON_ERROR_STOP on
create function pg_temp.e2e_user(p_name text, p_role text default 'customer') returns uuid language plpgsql as $f$
declare v uuid := gen_random_uuid(); c text;
begin
  insert into auth.users (id, phone) values (v, '9170' || lpad(floor(random() * 100000000)::bigint::text, 8, '0'));
  -- The login service reads these text columns as text and fails on a NULL (as ration-test's LOGIN_FIX_SQL
  -- says): empty text, as it writes itself, only the columns this Auth version has.
  foreach c in array array['confirmation_token', 'recovery_token', 'email_change_token_new', 'email_change', 'email_change_token_current',
                           'phone_change', 'phone_change_token', 'reauthentication_token'] loop
    if exists (select 1 from information_schema.columns where table_schema = 'auth' and table_name = 'users' and column_name = c) then
      execute format('update auth.users set %I = '''' where id = $1 and %I is null', c, c) using v;
    end if;
  end loop;
  update public.profiles set full_name = p_name, role = p_role::public.user_role where id = v;
  return v;
end $f$;
create function pg_temp.e2e_store(p_name text, p_code text, p_kind text, p_lat double precision, p_lng double precision) returns uuid language plpgsql as $f$
declare v uuid;
begin
  insert into public.stores (name, code, address, lat, lng, service_radius_m, kind, opens_at, closes_at, delivery_fee, free_delivery_above, min_order_amount,
                             promised_minutes)
  values (p_name, p_code, p_name || ' Road', p_lat, p_lng, case p_kind when 'godown' then 30000 else 5000 end, p_kind, '00:00', '00:00', 3000, 100000, 0,
          case p_kind when 'godown' then 2880 else 10 end)
  returning id into v;
  perform core.pricing_keep_store_fees(v);
  return v;
end $f$;
create function pg_temp.e2e_product(p_name text, p_slug text, p_price bigint, p_unit text default '1 kg') returns uuid language plpgsql as $f$
declare v uuid;
begin
  insert into public.products (category_id, name, slug, unit_label, mrp, price, tax_rate, hsn_code, is_veg)
  values ((select id from public.categories order by sort_order nulls last, name limit 1), p_name, p_slug, p_unit, p_price, p_price, 0, '1006', true)
  returning id into v;
  return v;
end $f$;
create function pg_temp.e2e_address(p_user uuid, p_store uuid) returns uuid language plpgsql as $f$
declare v uuid;
begin
  insert into public.addresses (user_id, line1, city, state, pincode, lat, lng)
  select p_user, '1 Journey Lane', 'Journey Town', 'Madhya Pradesh', '471001', s.lat + 0.001, s.lng + 0.001 from public.stores s where s.id = p_store
  returning id into v;
  return v;
end $f$;
create function pg_temp.e2e_ord(p_number text, p_store uuid, p_user uuid, p_status text, p_channel text, p_slot timestamptz default null,
                                p_rider uuid default null, p_created timestamptz default now(), p_delivered timestamptz default null,
                                p_promised timestamptz default null, p_total bigint default 10000) returns uuid language plpgsql as $f$
declare v uuid;
begin
  insert into public.orders (order_number, user_id, store_id, channel, status, address_snapshot, subtotal, total, payment_method,
                             created_at, delivered_at, promised_at, slot_start, slot_end, rider_id, brand_id, legal_entity_id)
  select p_number, p_user, s.id, p_channel, p_status::public.order_status,
         jsonb_build_object('line1', '1 Journey Lane', 'pincode', '471001', 'lat', s.lat + 0.001, 'lng', s.lng + 0.001),
         p_total, p_total, 'cod', p_created, p_delivered, p_promised, p_slot, p_slot + interval '4 hours', p_rider, s.brand_id, b.legal_entity_id
    from public.stores s join core.brands b on b.id = s.brand_id where s.id = p_store
  returning id into v;
  return v;
end $f$;
create function pg_temp.e2e_line(p_order uuid, p_product uuid, p_qty integer) returns void language sql as $f$
  insert into public.order_items (order_id, product_id, name, unit_label, quantity, mrp, unit_price, tax_amount, taxable_value, line_total)
  select p_order, p.id, p.name, p.unit_label, p_qty, p.mrp, p.price, 0, p.price * p_qty, p.price * p_qty from public.products p where p.id = p_product;
$f$;
`;

/** A plant: the prelude, a block that sets v_out, and the line of JSON it prints. */
const plant = (declare: string, body: string): string => `${PRELUDE}
do $plant$
declare
  v_out jsonb;
${declare}
begin
  perform set_config('request.jwt.claim.sub', '', true);
${body}
  perform set_config('e2e.out', v_out::text, false);
end
$plant$;
select current_setting('e2e.out');
`;

/** A spot far from every seeded store, different for each tag (so two runs' stores never overlap). */
export const farSpot = (tag: string, region: number): { lat: number; lng: number } => {
  const n = [...tagOf(tag)].reduce((t, c) => (t * 36 + parseInt(c, 36)) % 1_000_003, 7);
  return { lat: 23 + region * 0.25 + (n % 200) / 1000, lng: 70 + ((n * 7) % 18_000) / 1000 };
};

// ---------------------------------------------------------------------------------------------------------
// Money
// ---------------------------------------------------------------------------------------------------------

/**
 * A prepaid order whose ₹50 refund the gateway gave up on (as supabase/tests/fix-money.sql R50): six tries,
 * then failed. It opens an alert and is on Support > Failed refunds and the morning page's Needs you today.
 */
export const plantFailedRefund = (tag: string): string => {
  const t = tagOf(tag);
  const s = farSpot(t, 0);
  return plant(
    `v_store uuid; v_user uuid; v_addr uuid; v_p uuid; v jsonb; v_o uuid; v_pay uuid; v_r uuid;`,
    `
  v_store := pg_temp.e2e_store(${q(`E2E Refunds ${t}`)}, ${q(`ER${t}`)}, 'dark_store', ${s.lat}, ${s.lng});
  v_user := pg_temp.e2e_user('E2E Refund Customer');
  v_addr := pg_temp.e2e_address(v_user, v_store);
  v_p := pg_temp.e2e_product(${q(`E2E Refund Rice ${t}`)}, ${q(`e2e-refund-${t.toLowerCase()}`)}, 20000);
  insert into public.inventory (store_id, product_id, quantity, listed) values (v_store, v_p, 50, true);
  v := public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_p, 'quantity', 1)), 'upi', null, 0, null, null, null, false, false);
  v_o := (v->>'order_id')::uuid;
  perform public.attach_provider_order(v_o, ${q(`E2E_cf_${t}`)}, 'cashfree');
  perform public.confirm_payment(v_o, ${q(`E2E_cf_${t}`)}, ${q(`e2e_pay_${t}`)}, 'upi', null, (v->>'total')::bigint, 'cashfree');
  select id into v_pay from public.payments where order_id = v_o and provider = 'cashfree';
  v_r := public.queue_refund(v_pay, 5000, 'An item was missing');
  update public.refunds set attempts = 6, status = 'processing' where id = v_r;
  if public.record_refund_attempt(v_r, null, null, 'gateway down') <> 'failed' then raise exception 'the refund did not fail'; end if;
  v_out := jsonb_build_object('order_id', v_o, 'order_number', (select order_number from public.orders where id = v_o), 'refund_id', v_r);`,
  );
};

/**
 * Cash a rider collected today at a store of our own: one delivered pay-on-delivery order of ₹240, paid in
 * cash to the rider (who logs in: made by the journey). Ops > Cash shows it as still due with the rider.
 */
export const plantRiderCash = (tag: string, riderId: string): string => {
  const t = tagOf(tag);
  const s = farSpot(t, 1);
  return plant(
    `v_store uuid; v_user uuid; v_o uuid; v_rider uuid := ${id(riderId)};`,
    `
  v_store := pg_temp.e2e_store(${q(`E2E Cash ${t}`)}, ${q(`EC${t}`)}, 'dark_store', ${s.lat}, ${s.lng});
  v_user := pg_temp.e2e_user('E2E Cash Customer');
  perform set_config('session_replication_role', 'replica', true);
  v_o := pg_temp.e2e_ord(${q(`E2E-CASH-${t}`)}, v_store, v_user, 'delivered', 'ten_min', null, v_rider, now() - interval '40 minutes', now() - interval '5 minutes',
                         now() - interval '20 minutes', 24000);
  perform set_config('session_replication_role', 'origin', true);
  -- The payment the rider collected (its legal entity is stamped by the database, so not in replica mode).
  insert into public.payments (order_id, provider, method, amount, status, collected_via, collected_by, collected_at)
  values (v_o, 'cod', 'cod', 24000, 'captured', 'cash', v_rider, now() - interval '5 minutes');
  v_out := jsonb_build_object('store_id', v_store, 'store_name', ${q(`E2E Cash ${t}`)}, 'order_id', v_o);`,
  );
};

// ---------------------------------------------------------------------------------------------------------
// B2B
// ---------------------------------------------------------------------------------------------------------

/** Automatic B2B prices back to Off (as they start), so the journey switches them on through Settings. */
export const resetB2bAutoPrices = (): string => `\\set ON_ERROR_STOP on
update public.b2b_auto_price_settings set enabled = false where enabled;
select '{}';
`;

/**
 * A wholesale shop of this run with a loose tomato at ₹30, alone in a price area of its own, and one reading of
 * the government's mandi price for that area (₹40 a kg + the vegetables' 25% = ₹50, a 67% move): held for a
 * person on B2B prices, since automatic prices were switched on (by the journey, in Settings) before this runs.
 * The reading is sent the way the b2b-prices Edge Function sends it (b2b_auto_prices_ingest, with the service role).
 * Its own area keeps the reading off every other shop (the seeded ones and earlier runs'), and the shop sells only
 * the tomato (a new shop starts with the whole catalogue: Organic Tomato and the rest would be held too).
 */
export const plantB2bHeldMove = (tag: string): string => {
  const t = tagOf(tag);
  const s = farSpot(t, 7);
  return plant(
    `v_shop uuid; v_tom uuid; v jsonb; v_today text := core.ist_today()::text; v_area text := ${q(`e2e_${t.toLowerCase()}`)};`,
    `
  if not (select enabled from public.b2b_auto_price_settings) then raise exception 'automatic B2B prices are Off'; end if;
  insert into public.price_areas (code, name, state, lat, lng, radius_km)
  values (v_area, ${q(`E2E ${t}`)}, 'Telangana', ${s.lat}, ${s.lng}, 1);
  insert into public.stores (name, code, address, lat, lng, service_radius_m, kind, delivery_mode, order_mode, opens_at, closes_at, gstin)
  values (${q(`E2E Wholesale ${t}`)}, ${q(`EW${t}`)}, ${q(`E2E Wholesale ${t} Road`)}, ${s.lat}, ${s.lng}, 1000, 'retailer', 'ration', 'review', '00:00', '00:00', '36AAACL1234A1Z5')
  returning id into v_shop;
  if (select price_area from public.stores where id = v_shop) <> v_area then raise exception 'the shop is not in its own price area'; end if;
  delete from public.inventory where store_id = v_shop;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, is_active, images)
  values ((select category_id from public.products where owner_store_id is null and is_active and category_id is not null limit 1),
          'Tomato (Loose)', ${q(`e2e-tomato-${t.toLowerCase()}`)}, '1 kg', 8000, 3000, true, array['https://img.test/e2e-tomato.jpg'])
  returning id into v_tom;
  insert into public.inventory (store_id, product_id, quantity, listed) values (v_shop, v_tom, 0, true);
  insert into public.inventory_costs (store_id, product_id, last_unit_cost) values (v_shop, v_tom, 1000);
  set local role service_role;
  v := public.b2b_auto_prices_ingest(null, v_area,
         jsonb_build_array(jsonb_build_object('source', 'agmarknet', 'commodity', 'tomato', 'place', 'Bowenpally', 'date', v_today,
                                              'price', 4000, 'source_url', 'https://api.data.gov.in/resource/x')),
         jsonb_build_array(jsonb_build_object('name', 'Agmarknet mandi price', 'url', 'https://api.data.gov.in/resource/x', 'ok', true, 'quotes', 1)), true);
  reset role;
  if not exists (select 1 from public.b2b_price_holds where store_id = v_shop and product_id = v_tom and status = 'pending') then
    raise exception 'no held move: %', v;
  end if;
  if (select count(*) from public.b2b_price_holds where store_id = v_shop and status = 'pending') <> 1 then
    raise exception 'more than the tomato held: %', v;
  end if;
  v_out := jsonb_build_object('store_id', v_shop, 'store_code', ${q(`EW${t}`)}, 'product_id', v_tom,
                              'proposed', (select proposed_price from public.b2b_price_holds where store_id = v_shop and product_id = v_tom and status = 'pending'));`,
  );
};

/** The partner (made by the journey) as the owner of the seeded wholesale shop RT01, and standing orders on. */
export const plantPartnerOfRt01 = (partnerId: string): string => `\\set ON_ERROR_STOP on
insert into public.store_members (store_id, user_id, role)
select s.id, ${id(partnerId)}, 'owner' from public.stores s where s.code = 'RT01'
on conflict (store_id, user_id) do update set role = 'owner';
update public.standing_settings set is_on = true where not is_on;
select json_build_object('store_name', (select name from public.stores where code = 'RT01'));
`;

// ---------------------------------------------------------------------------------------------------------
// Stock and packing
// ---------------------------------------------------------------------------------------------------------

/** A godown and a dark store of our own, 20 bags of rice at the godown: for a transfer sheet. */
export const plantTransferPlaces = (tag: string): string => {
  const t = tagOf(tag);
  const g = farSpot(t, 2);
  return plant(
    `v_gd uuid; v_ds uuid; v_p uuid;`,
    `
  v_gd := pg_temp.e2e_store(${q(`E2E Godown ${t}`)}, ${q(`EG${t}`)}, 'godown', ${g.lat}, ${g.lng});
  v_ds := pg_temp.e2e_store(${q(`E2E Store ${t}`)}, ${q(`ED${t}`)}, 'dark_store', ${g.lat + 0.05}, ${g.lng + 0.05});
  v_p := pg_temp.e2e_product(${q(`E2E Transfer Rice ${t}`)}, ${q(`e2e-transfer-${t.toLowerCase()}`)}, 40000, '5 kg');
  insert into public.inventory (store_id, product_id, quantity, listed) values (v_gd, v_p, 20, true), (v_ds, v_p, 0, true);
  v_out := jsonb_build_object('godown_id', v_gd, 'godown', ${q(`E2E Godown ${t}`)}, 'store_id', v_ds, 'store', ${q(`E2E Store ${t}`)},
                              'product', ${q(`E2E Transfer Rice ${t}`)});`,
  );
};

/**
 * A cash order just placed at a store of our own (through place_order, as the website does): two items, so
 * one can be found out of stock while packing.
 */
export const plantPackingOrder = (tag: string): string => {
  const t = tagOf(tag);
  const s = farSpot(t, 3);
  return plant(
    `v_store uuid; v_user uuid; v_addr uuid; v_a uuid; v_b uuid; v jsonb;`,
    `
  v_store := pg_temp.e2e_store(${q(`E2E Packing ${t}`)}, ${q(`EP${t}`)}, 'dark_store', ${s.lat}, ${s.lng});
  v_user := pg_temp.e2e_user('E2E Packing Customer');
  v_addr := pg_temp.e2e_address(v_user, v_store);
  v_a := pg_temp.e2e_product(${q(`E2E Packing Poha ${t}`)}, ${q(`e2e-poha-${t.toLowerCase()}`)}, 6000, '500 g');
  v_b := pg_temp.e2e_product(${q(`E2E Packing Jaggery ${t}`)}, ${q(`e2e-jaggery-${t.toLowerCase()}`)}, 9000);
  insert into public.inventory (store_id, product_id, quantity, listed) values (v_store, v_a, 30, true), (v_store, v_b, 30, true);
  v := public.place_order(v_user, v_store, v_addr,
                          jsonb_build_array(jsonb_build_object('product_id', v_a, 'quantity', 1), jsonb_build_object('product_id', v_b, 'quantity', 1)),
                          'cod', null, 0, null, null, null, false, false);
  v_out := jsonb_build_object('store_id', v_store, 'order_id', v->>'order_id',
                              'order_number', (select order_number from public.orders where id = (v->>'order_id')::uuid),
                              'out_of_stock', ${q(`E2E Packing Poha ${t}`)}, 'kept', ${q(`E2E Packing Jaggery ${t}`)});`,
  );
};

/**
 * A godown's 2-day slot the day after tomorrow with its plan made (as the planner leaves it; the planner's own
 * checks are in supabase/tests/two-day.sql): two riders' routes, three orders. Order 1 is 10.5 kg: two bags.
 */
export const plantTwoDayPlan = (tag: string): string => {
  const t = tagOf(tag);
  const g = farSpot(t, 4);
  return plant(
    `v_gd uuid; v_win uuid; v_user uuid; v_ra uuid; v_rb uuid; v_rice uuid; v_dal uuid;
  v_slot timestamptz := ((core.ist_today() + 2) + time '09:00') at time zone 'Asia/Kolkata';
  o1 uuid; o2 uuid; o3 uuid; v_plan uuid; v_route_a uuid; v_route_b uuid;`,
    `
  v_gd := pg_temp.e2e_store(${q(`E2E Two Day ${t}`)}, ${q(`E2${t}`)}, 'godown', ${g.lat}, ${g.lng});
  insert into public.delivery_slot_windows (store_id, start_time, end_time, capacity, is_active) values (v_gd, '09:00', '13:00', 30, true) returning id into v_win;
  v_user := pg_temp.e2e_user('E2E Two Day Customer');
  v_ra := pg_temp.e2e_user(${q(`Asha ${t}`)}, 'rider');
  v_rb := pg_temp.e2e_user(${q(`Bala ${t}`)}, 'rider');
  v_rice := pg_temp.e2e_product(${q(`E2E Two Day Rice ${t}`)}, ${q(`e2e-2d-rice-${t.toLowerCase()}`)}, 40000, '5 kg');
  v_dal := pg_temp.e2e_product(${q(`E2E Two Day Dal ${t}`)}, ${q(`e2e-2d-dal-${t.toLowerCase()}`)}, 8000, '500 g');
  insert into public.inventory (store_id, product_id, quantity, listed, bin) values (v_gd, v_rice, 100, true, 'B-02'), (v_gd, v_dal, 100, true, 'A-01');
  perform set_config('session_replication_role', 'replica', true);
  o1 := pg_temp.e2e_ord(${q(`E2E2D${t}1`)}, v_gd, v_user, 'ready', 'two_day', v_slot, v_ra);
  o2 := pg_temp.e2e_ord(${q(`E2E2D${t}2`)}, v_gd, v_user, 'ready', 'two_day', v_slot, v_ra);
  o3 := pg_temp.e2e_ord(${q(`E2E2D${t}3`)}, v_gd, v_user, 'ready', 'two_day', v_slot, v_rb);
  perform pg_temp.e2e_line(o1, v_rice, 2);
  perform pg_temp.e2e_line(o1, v_dal, 1);
  perform pg_temp.e2e_line(o2, v_rice, 1);
  perform pg_temp.e2e_line(o3, v_dal, 2);
  insert into public.two_day_plans (store_id, window_id, slot_start, slot_end, status, travel, depart_at, release_at)
  values (v_gd, v_win, v_slot, v_slot + interval '4 hours', 'draft', 'osrm', v_slot - interval '30 minutes', v_slot - interval '10 hours')
  returning id into v_plan;
  insert into public.two_day_routes (plan_id, rider_id, vehicle_type, drops, kg, max_drops, max_kg, finish_at)
  values (v_plan, v_ra, 'bike', 2, 15.5, 10, 40, v_slot + interval '2 hours') returning id into v_route_a;
  insert into public.two_day_routes (plan_id, rider_id, vehicle_type, drops, kg, max_drops, max_kg, finish_at)
  values (v_plan, v_rb, 'van', 1, 1, 20, 500, v_slot + interval '2 hours') returning id into v_route_b;
  insert into public.two_day_stops (plan_id, route_id, order_id, seq, eta, drops, kg) values
    (v_plan, v_route_a, o1, 1, v_slot + interval '10 minutes', 1, 10.5),
    (v_plan, v_route_a, o2, 2, v_slot + interval '30 minutes', 1, 5),
    (v_plan, v_route_b, o3, 1, v_slot + interval '15 minutes', 1, 1);
  perform set_config('session_replication_role', 'origin', true);
  v_out := jsonb_build_object('store_id', v_gd, 'slot', v_slot, 'rider_a', ${q(`Asha ${t}`)}, 'rider_b', ${q(`Bala ${t}`)},
                              'orders', jsonb_build_array(${q(`E2E2D${t}1`)}, ${q(`E2E2D${t}2`)}, ${q(`E2E2D${t}3`)}),
                              'rice', ${q(`E2E Two Day Rice ${t}`)}, 'dal', ${q(`E2E Two Day Dal ${t}`)});`,
  );
};

// ---------------------------------------------------------------------------------------------------------
// Reports
// ---------------------------------------------------------------------------------------------------------

/**
 * A rider's week so far at a store of our own: one delivery on time that the rider tapped Picked up 6 minutes
 * after reaching the store, one late with no tap (the store marked it picked up).
 */
export const plantRiderWeek = (tag: string): string => {
  const t = tagOf(tag);
  const s = farSpot(t, 5);
  return plant(
    `v_store uuid; v_user uuid; v_rider uuid; o1 uuid; o2 uuid;
  v_at timestamptz := greatest(now() - interval '10 minutes', core.ist_day_start(date_trunc('week', core.ist_today()::timestamp)::date) + interval '1 minute');`,
    `
  v_store := pg_temp.e2e_store(${q(`E2E Riders ${t}`)}, ${q(`EH${t}`)}, 'dark_store', ${s.lat}, ${s.lng});
  v_user := pg_temp.e2e_user('E2E Rider Report Customer');
  v_rider := pg_temp.e2e_user(${q(`E2E Scorecard Rider ${t}`)}, 'rider');
  perform set_config('session_replication_role', 'replica', true);
  -- On time: due 10 minutes after it was delivered; reached the store, waited 6 minutes, tapped Picked up.
  o1 := pg_temp.e2e_ord(${q(`E2ERW${t}1`)}, v_store, v_user, 'delivered', 'ten_min', null, v_rider, v_at - interval '40 minutes', v_at, v_at + interval '10 minutes');
  insert into public.rider_store_arrivals (order_id, rider_id, store_id, reached_at, distance_m) values (o1, v_rider, v_store, v_at - interval '26 minutes', 30);
  insert into public.order_events (order_id, status, actor_id, created_at) values (o1, 'picked_up', v_rider, v_at - interval '20 minutes');
  -- Late, and picked up without the rider's tap.
  o2 := pg_temp.e2e_ord(${q(`E2ERW${t}2`)}, v_store, v_user, 'delivered', 'ten_min', null, v_rider, v_at - interval '50 minutes', v_at, v_at - interval '15 minutes');
  perform set_config('session_replication_role', 'origin', true);
  v_out := jsonb_build_object('rider_id', v_rider, 'rider', ${q(`E2E Scorecard Rider ${t}`)}, 'late_order', ${q(`E2ERW${t}2`)}, 'late_order_id', o2);`,
  );
};

/**
 * A dark store of our own with last week's orders: two delivered on time, each packed in 6 minutes (the
 * Packing event to the Ready event), every item as ordered.
 */
export const plantStoreLastWeek = (tag: string): string => {
  const t = tagOf(tag);
  const s = farSpot(t, 6);
  return plant(
    `v_store uuid; v_user uuid; v_p uuid; o uuid; i integer;
  v_day timestamptz := core.ist_day_start((date_trunc('week', core.ist_today()::timestamp)::date - 5)) + interval '12 hours';`,
    `
  v_store := pg_temp.e2e_store(${q(`E2E Scorecard ${t}`)}, ${q(`ES${t}`)}, 'dark_store', ${s.lat}, ${s.lng});
  v_user := pg_temp.e2e_user('E2E Scorecard Customer');
  v_p := pg_temp.e2e_product(${q(`E2E Scorecard Atta ${t}`)}, ${q(`e2e-atta-${t.toLowerCase()}`)}, 30000, '5 kg');
  perform set_config('session_replication_role', 'replica', true);
  for i in 1..2 loop
    o := pg_temp.e2e_ord(${q(`E2ESC${t}`)} || i, v_store, v_user, 'delivered', 'two_day', v_day + i * interval '1 hour', null,
                         v_day + i * interval '1 hour' - interval '30 minutes', v_day + i * interval '1 hour', null, 30000);
    perform pg_temp.e2e_line(o, v_p, 1);
    insert into public.order_events (order_id, status, created_at) values
      (o, 'packing', v_day + i * interval '1 hour' - interval '25 minutes'),
      (o, 'ready', v_day + i * interval '1 hour' - interval '19 minutes');
  end loop;
  perform set_config('session_replication_role', 'origin', true);
  v_out := jsonb_build_object('store_id', v_store, 'store', ${q(`E2E Scorecard ${t}`)}, 'code', ${q(`ES${t}`)});`,
  );
};

// ---------------------------------------------------------------------------------------------------------
// Switches a journey turns back (so the next run, or a retry, starts where the seed starts)
// ---------------------------------------------------------------------------------------------------------

/** What-if back to Off, the reminders back to Paused (both start that way). */
export const resetSwitches = (): string => `\\set ON_ERROR_STOP on
update public.ai_features set mode = 'off' where key = 'what_if' and mode <> 'off';
update public.notify_settings set is_on = false where is_on;
select '{}';
`;

/** The customer's Vegetarian home back to off. */
export const resetVegHome = (userId: string): string => `\\set ON_ERROR_STOP on
update public.customer_preferences set veg_home = 'off' where user_id = ${id(userId)};
select '{}';
`;
