-- The GST tax invoice, What-if with B2B and the scorecard's B2B shops (0155, b2bbill build). Runs after smoke.sql
-- and the seeds: invoice numbers per shop and financial year without gaps (a new series on 1 April, India time),
-- the prefix kept for the year, the tax split by place of supply (CGST and SGST in the same state, IGST in
-- another), the totals adding up to the order (a coupon as the discount), the invoice kept as issued, who may read
-- it, a restored order bringing its own; the five B2B scorecard measures and their colours, the B2B targets; the
-- What-if B2B inputs, assumptions (saved, refused) and "Use this value" for a B2B minimum. Everything is rolled back.
\set ON_ERROR_STOP on
begin;

create function pg_temp.act(p_sub uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', case when p_sub is null then '' else json_build_object('role', 'authenticated')::text end, true);
  perform set_config('request.jwt.claim.sub', coalesce(p_sub::text, ''), true);
end;
$$;

create function pg_temp.refusal(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'ok';
exception when others then
  return sqlerrm;
end;
$$;

create function pg_temp.ist(p text) returns timestamptz language sql immutable as $$
  select (p::timestamp) at time zone 'Asia/Kolkata';
$$;

-- A B2B order of a business at a shop, written as it stands (status, times), with its lines [[product, qty, price]].
create function pg_temp.b2b(p_store uuid, p_user uuid, p_status text, p_created timestamptz, p_lines jsonb, p_snapshot jsonb,
                            p_delivered timestamptz default null, p_discount bigint default 0, p_fee bigint default 0) returns uuid language plpgsql as $$
declare
  v uuid;
  l jsonb;
  v_sub bigint := 0;
begin
  for l in select * from jsonb_array_elements(p_lines) loop
    v_sub := v_sub + (l->>1)::bigint * (l->>2)::bigint;
  end loop;
  perform set_config('ration.restoring', 'on', true);
  perform set_config('ration.any_hours', 'on', true);
  insert into public.orders (order_number, user_id, store_id, channel, status, address_snapshot, business_snapshot, subtotal, delivery_fee, total, tip,
                             payment_method, created_at, delivered_at, brand_id, legal_entity_id)
  select 'BB' || upper(substr(md5(gen_random_uuid()::text), 1, 12)), p_user, s.id, 'b2b', p_status::public.order_status,
         '{"line1": "Shop 4, Kondapur Main Road", "city": "Hyderabad", "pincode": "500084", "state": "Telangana"}'::jsonb, p_snapshot,
         v_sub, p_fee, v_sub + p_fee - p_discount, 0, 'cod', p_created, p_delivered, s.brand_id, b.legal_entity_id
    from public.stores s join core.brands b on b.id = s.brand_id where s.id = p_store
  returning id into v;
  for l in select * from jsonb_array_elements(p_lines) loop
    insert into public.order_items (order_id, product_id, name, unit_label, quantity, unit_price, mrp, line_total, taxable_value, tax_amount)
    select v, p.id, p.name, p.unit_label, (l->>1)::int, (l->>2)::bigint, p.mrp, (l->>1)::bigint * (l->>2)::bigint, 0, 0
      from public.products p where p.id = (l->>0)::uuid;
  end loop;
  perform set_config('ration.restoring', 'off', true);
  perform set_config('ration.any_hours', 'off', true);
  return v;
end;
$$;

-- Delivers an order (the status change that issues the invoice).
create function pg_temp.deliver(p_order uuid, p_at timestamptz) returns void language plpgsql as $$
begin
  update public.orders set status = 'delivered', delivered_at = p_at where id = p_order;
end;
$$;

do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_cat uuid := (select category_id from public.products where owner_store_id is null and is_active and category_id is not null limit 1);
  v_ts uuid; v_ts2 uuid; v_ka uuid;      -- shops: two in Telangana (36), one in Karnataka (29)
  v_rava uuid; v_oil uuid; v_cover uuid;
  v_biz uuid; v_other uuid; v_staff uuid;
  v_snap jsonb := jsonb_build_object('business_name', 'Annapurna Tiffins', 'legal_name', 'Annapurna Foods', 'gstin', '36AKLPR4821M1Z3',
                                     'state_code', '36', 'business_type', 'tiffin',
                                     'billing', jsonb_build_object('line', 'Shop 4, Plot 112, Kondapur Main Road', 'city', 'Hyderabad', 'pincode', '500084'));
  o1 uuid; o2 uuid; o3 uuid; o4 uuid; o5 uuid; o6 uuid; o_ka uuid; o_open uuid; o_fy uuid; o_coupon uuid;
  inv jsonb; l jsonb; r jsonb; s jsonb; v_rec uuid; v_err text; v_n integer;
  v_mon date := (date_trunc('week', core.ist_today()::timestamp))::date - 7;   -- last whole week's Monday
  v_so uuid; v_so2 uuid;
begin
  if v_admin is null or v_cat is null then
    raise exception 'test people or the catalogue missing (run after smoke.sql and the seeds)';
  end if;

  -- ============================================================ Setup
  insert into public.stores (name, code, address, lat, lng, service_radius_m, kind, delivery_mode, order_mode, opens_at, closes_at, gstin, legal_name, invoice_prefix)
  values ('Sri Balaji Wholesale', 'SBW1', 'Survey No. 18, Kondapur, Hyderabad 500084', 23.0, 88.0, 10000, 'retailer', 'ration', 'review', '00:00', '00:00',
          '36AAHFS7291Q1Z8', 'Sri Balaji Traders', 'SBW') returning id into v_ts;
  insert into public.stores (name, code, address, lat, lng, service_radius_m, kind, delivery_mode, order_mode, opens_at, closes_at, gstin)
  values ('Laxmi Traders', 'lx-2', 'Madhapur', 23.0, 88.0, 10000, 'retailer', 'ration', 'auto', '00:00', '00:00', '36AAACL1234A1Z5') returning id into v_ts2;
  insert into public.stores (name, code, address, lat, lng, service_radius_m, kind, delivery_mode, order_mode, opens_at, closes_at, gstin)
  values ('Hosur Wholesale', 'HSW', 'Hosur Road, Bengaluru', 23.0, 88.0, 10000, 'retailer', 'ration', 'review', '00:00', '00:00', '29AAACH1234A1Z5') returning id into v_ka;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, is_active, images, hsn_code, tax_rate)
  values (v_cat, 'Idli Rava', 'bb-idli-rava', '25 kg', 120000, 115000, true, array['https://img.test/bb-rava.jpg'], '1103', 5) returning id into v_rava;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, is_active, images, hsn_code, tax_rate)
  values (v_cat, 'Sunflower Oil', 'bb-oil', '15 L tin', 200000, 195000, true, array['https://img.test/bb-oil.jpg'], '1512', 5) returning id into v_oil;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, is_active, images, hsn_code, tax_rate)
  values (v_cat, 'Parcel Covers', 'bb-covers', '1 kg pack', 20000, 18000, true, array['https://img.test/bb-covers.jpg'], '3923', 18) returning id into v_cover;
  insert into auth.users (phone) values ('919999915501') returning id into v_biz;
  insert into auth.users (phone) values ('919999915502') returning id into v_other;
  insert into auth.users (phone) values ('919999915503') returning id into v_staff;
  insert into public.store_members (store_id, user_id) values (v_ts, v_staff);

  -- ============================================================ 1. Numbers per shop and financial year
  -- The board's order: rava 1,150, oil 1,950, covers 3 x 180 (5 % and 18 %), a ₹30 delivery charge.
  o1 := pg_temp.b2b(v_ts, v_biz, 'out_for_delivery', pg_temp.ist('2026-12-02 20:00'),
                    jsonb_build_array(jsonb_build_array(v_rava, 1, 115000), jsonb_build_array(v_oil, 1, 195000), jsonb_build_array(v_cover, 3, 18000)), v_snap,
                    p_fee => 3000);
  perform pg_temp.deliver(o1, pg_temp.ist('2026-12-03 07:12'));
  inv := core.tax_invoice_json((select id from public.tax_invoices where order_id = o1));
  if inv is null or inv->>'invoice_number' <> 'SBW/26-27/000001' or inv->>'invoice_date' <> '2026-12-03' then
    raise exception 'the first invoice of the shop and year: %', inv->>'invoice_number';
  end if;
  o2 := pg_temp.b2b(v_ts, v_biz, 'out_for_delivery', pg_temp.ist('2026-12-03 20:00'), jsonb_build_array(jsonb_build_array(v_rava, 2, 115000)), v_snap);
  perform pg_temp.deliver(o2, pg_temp.ist('2026-12-04 07:00'));
  -- Another shop has its own series (its prefix from its code: letters and digits only).
  o3 := pg_temp.b2b(v_ts2, v_biz, 'out_for_delivery', pg_temp.ist('2026-12-03 20:00'), jsonb_build_array(jsonb_build_array(v_oil, 1, 195000)), v_snap);
  perform pg_temp.deliver(o3, pg_temp.ist('2026-12-04 08:00'));
  if (select invoice_number from public.tax_invoices where order_id = o2) <> 'SBW/26-27/000002'
     or (select invoice_number from public.tax_invoices where order_id = o3) <> 'LX2/26-27/000001' then
    raise exception 'numbers per shop: %', (select jsonb_agg(invoice_number) from public.tax_invoices where store_id in (v_ts, v_ts2));
  end if;
  -- 31 March 23:30 India time is still 2026-27; 1 April 00:10 starts 2027-28 at 1 (UTC would put both in March).
  o4 := pg_temp.b2b(v_ts, v_biz, 'out_for_delivery', pg_temp.ist('2027-03-31 20:00'), jsonb_build_array(jsonb_build_array(v_rava, 1, 115000)), v_snap);
  perform pg_temp.deliver(o4, pg_temp.ist('2027-03-31 23:30'));
  o_fy := pg_temp.b2b(v_ts, v_biz, 'out_for_delivery', pg_temp.ist('2027-03-31 21:00'), jsonb_build_array(jsonb_build_array(v_rava, 1, 115000)), v_snap);
  perform pg_temp.deliver(o_fy, pg_temp.ist('2027-04-01 00:10'));
  if (select invoice_number from public.tax_invoices where order_id = o4) <> 'SBW/26-27/000003'
     or (select (invoice_number, invoice_date) from public.tax_invoices where order_id = o_fy) is distinct from ('SBW/27-28/000001'::text, date '2027-04-01') then
    raise exception 'the financial year in India time: % / %', (select invoice_number from public.tax_invoices where order_id = o4),
      (select invoice_number from public.tax_invoices where order_id = o_fy);
  end if;
  -- No gaps: numbers 1 to n in each series.
  if exists (select 1 from (select store_id, fy, count(*) as n, max(seq) as m from public.tax_invoices where store_id in (v_ts, v_ts2) group by 1, 2) x where x.n <> x.m) then
    raise exception 'a series has a gap';
  end if;
  -- An order not delivered has none yet, and a household order never.
  o_open := pg_temp.b2b(v_ts, v_biz, 'packing', now(), jsonb_build_array(jsonb_build_array(v_rava, 1, 115000)), v_snap);
  if pg_temp.refusal(format('select public.tax_invoice(%L)', o_open)) <> 'NOT_READY' then raise exception 'no invoice before delivery'; end if;
  if exists (select 1 from public.tax_invoices where order_id = o_open) then raise exception 'not issued before delivery'; end if;
  if pg_temp.refusal(format('select core.tax_invoice_issue(%L)', (select id from public.orders where channel <> 'b2b' limit 1))) not in ('NOT_B2B', 'NOT_FOUND') then
    raise exception 'household orders have no tax invoice';
  end if;

  -- ============================================================ 2. The tax split by place of supply
  -- Same state (36 to 36): CGST is half the tax rounded down, SGST the rest, line by line.
  if inv->'place_of_supply'->>'code' <> '36' or inv->'place_of_supply'->>'name' <> 'Telangana' or (inv->>'inter_state')::boolean
     or inv->'seller'->>'legal_name' <> 'Sri Balaji Traders' or inv->'seller'->>'trade_name' <> 'Sri Balaji Wholesale' or inv->'seller'->>'gstin' <> '36AAHFS7291Q1Z8'
     or inv->'buyer'->>'legal_name' <> 'Annapurna Foods' or inv->'buyer'->>'gstin' <> '36AKLPR4821M1Z3' or inv->'buyer'->>'state_name' <> 'Telangana'
     or inv->'buyer'->>'line' <> 'Shop 4, Plot 112, Kondapur Main Road' or inv->'deliver_to'->>'city' <> 'Hyderabad' or inv->>'made_on' is null then
    raise exception 'seller, buyer and place of supply: %', inv - 'lines';
  end if;
  if jsonb_array_length(inv->'lines') <> 4 then raise exception 'three items and the delivery charge: %', inv->'lines'; end if;
  for l in select * from jsonb_array_elements(inv->'lines') loop
    if (l->>'cgst')::bigint <> ((l->>'amount')::bigint - (l->>'taxable')::bigint) / 2
       or (l->>'cgst')::bigint + (l->>'sgst')::bigint <> (l->>'amount')::bigint - (l->>'taxable')::bigint or (l->>'igst')::bigint <> 0 then
      raise exception 'CGST and SGST split: %', l;
    end if;
  end loop;
  l := (select e from jsonb_array_elements(inv->'lines') e where e->>'name' = 'Idli Rava');
  if l->>'hsn' <> '1103' or (l->>'gst_rate')::numeric <> 5 or (l->>'taxable')::bigint <> 109524 or (l->>'cgst')::bigint <> 2738 or (l->>'sgst')::bigint <> 2738 then
    raise exception 'the rava line (₹1,095.24 taxable, ₹27.38 each): %', l;
  end if;
  l := (select e from jsonb_array_elements(inv->'lines') e where e->>'kind' = 'fee');
  if l->>'name' <> 'Delivery charge' or (l->>'gst_rate')::numeric <> 18 or (l->>'amount')::bigint <> 3000 then raise exception 'the delivery charge: %', l; end if;
  if (inv->'totals'->>'total')::bigint <> 367000 or (inv->'totals'->>'lines')::bigint <> 367000 or (inv->'totals'->>'discount')::bigint <> 0
     or (inv->'totals'->>'taxable')::bigint + (inv->'totals'->>'tax')::bigint <> 367000
     or (inv->'totals'->>'cgst')::bigint + (inv->'totals'->>'sgst')::bigint <> (inv->'totals'->>'tax')::bigint then
    raise exception 'totals: %', inv->'totals';
  end if;
  if jsonb_array_length(inv->'tax_summary') <> 2 or (select sum((e->>'tax')::bigint) from jsonb_array_elements(inv->'tax_summary') e) <> (inv->'totals'->>'tax')::bigint then
    raise exception 'the tax summary per rate: %', inv->'tax_summary';
  end if;
  -- Another state (a Telangana business buying from a Karnataka shop): IGST only, the place of supply the buyer's state.
  o_ka := pg_temp.b2b(v_ka, v_biz, 'out_for_delivery', pg_temp.ist('2026-12-02 20:00'), jsonb_build_array(jsonb_build_array(v_oil, 2, 195000), jsonb_build_array(v_cover, 1, 18000)), v_snap);
  perform pg_temp.deliver(o_ka, pg_temp.ist('2026-12-03 09:00'));
  inv := public.tax_invoice(o_ka);
  if not (inv->>'inter_state')::boolean or inv->'place_of_supply'->>'code' <> '36' or inv->'seller'->>'state_code' <> '29'
     or (inv->'totals'->>'cgst')::bigint <> 0 or (inv->'totals'->>'sgst')::bigint <> 0 or (inv->'totals'->>'igst')::bigint <> (inv->'totals'->>'tax')::bigint
     or (inv->'totals'->>'igst')::bigint <= 0 then
    raise exception 'IGST between states: %', inv->'totals';
  end if;
  -- A coupon: the invoice shows it as the discount and adds up to what the order came to.
  o_coupon := pg_temp.b2b(v_ts, v_biz, 'out_for_delivery', pg_temp.ist('2026-12-04 20:00'), jsonb_build_array(jsonb_build_array(v_rava, 2, 115000)), v_snap, p_discount => 10000);
  perform pg_temp.deliver(o_coupon, pg_temp.ist('2026-12-05 07:00'));
  inv := public.tax_invoice(o_coupon);
  if (inv->'totals'->>'discount')::bigint <> 10000 or (inv->'totals'->>'total')::bigint <> 220000
     or (inv->'totals'->>'lines')::bigint - (inv->'totals'->>'discount')::bigint <> (inv->'totals'->>'total')::bigint then
    raise exception 'the discount: %', inv->'totals';
  end if;

  -- ============================================================ 3. Kept as issued; who may read it
  update public.order_items set name = 'Renamed later' where order_id = o1;
  if public.tax_invoice(o1)->'lines'->0->>'name' = 'Renamed later' or (select count(*) from public.tax_invoices where order_id = o1) <> 1 then
    raise exception 'an invoice never changes once issued';
  end if;
  perform pg_temp.act(v_biz);
  if public.tax_invoice(o1)->>'invoice_number' <> 'SBW/26-27/000001' then raise exception 'the buyer reads it'; end if;
  perform pg_temp.act(v_staff);
  if public.tax_invoice(o1)->>'invoice_number' <> 'SBW/26-27/000001' then raise exception 'the shop''s staff read it'; end if;
  if pg_temp.refusal(format('select public.tax_invoice(%L)', o3)) <> 'FORBIDDEN' then raise exception 'another shop''s staff may not'; end if;
  perform pg_temp.act(v_other);
  if pg_temp.refusal(format('select public.tax_invoice(%L)', o1)) <> 'FORBIDDEN' then raise exception 'another customer may not'; end if;
  perform pg_temp.act(v_admin);
  if public.tax_invoice(o1)->>'invoice_number' <> 'SBW/26-27/000001' then raise exception 'admins read it'; end if;
  perform pg_temp.act(null);
  -- Issued when first asked for when the delivery's own try did not (here: delivered while restoring).
  perform set_config('ration.restoring', 'on', true);
  update public.orders set status = 'delivered', delivered_at = pg_temp.ist('2026-12-06 07:00') where id = o_open;
  perform set_config('ration.restoring', 'off', true);
  if exists (select 1 from public.tax_invoices where order_id = o_open) then raise exception 'a restored order brings its own invoice'; end if;
  if public.tax_invoice(o_open)->>'invoice_number' <> 'SBW/26-27/000005' then raise exception 'issued when asked: %', public.tax_invoice(o_open)->>'invoice_number'; end if;
  -- The backfill finds nothing left.
  if core.tax_invoices_backfill() <> 0 then raise exception 'nothing left to issue'; end if;

  -- The shop's invoice details: the prefix of this year's series stays; a wrong prefix is refused.
  perform pg_temp.act(v_staff);
  s := public.set_shop_invoice_details(v_ts, 'Sri Balaji Traders LLP', 'sbx');
  if s->>'invoice_prefix' <> 'SBX' or s->>'legal_name' <> 'Sri Balaji Traders LLP' then raise exception 'details saved: %', s; end if;
  if pg_temp.refusal(format('select public.set_shop_invoice_details(%L, null, %L)', v_ts, 'SB/1')) <> 'BAD_PREFIX' then raise exception 'prefix checked'; end if;
  if pg_temp.refusal(format('select public.set_shop_invoice_details(%L, null, null)', v_ts2)) <> 'FORBIDDEN' then raise exception 'only the shop''s own staff'; end if;
  perform pg_temp.act(null);
  o5 := pg_temp.b2b(v_ts, v_biz, 'out_for_delivery', pg_temp.ist('2026-12-06 20:00'), jsonb_build_array(jsonb_build_array(v_rava, 1, 115000)), v_snap);
  perform pg_temp.deliver(o5, pg_temp.ist('2026-12-07 07:00'));
  if (select (invoice_number, seller->>'legal_name') from public.tax_invoices where order_id = o5) is distinct from ('SBW/26-27/000006'::text, 'Sri Balaji Traders LLP'::text) then
    raise exception 'this year''s series keeps its prefix, the new legal name shows: %', (select invoice_number from public.tax_invoices where order_id = o5);
  end if;
  -- Numbers are unique per shop (GST: per supplier): another shop may use the same number.
  declare ox uuid; begin
    ox := pg_temp.b2b(v_ts2, v_biz, 'out_for_delivery', pg_temp.ist('2026-12-06 20:00'), jsonb_build_array(jsonb_build_array(v_rava, 1, 115000)), v_snap);
    insert into public.tax_invoices (order_id, store_id, fy, seq, invoice_number, invoice_date, inter_state, seller, buyer, deliver_to, lines, totals, tax_summary)
    values (ox, v_ts2, '00-01', 1, 'SBW/26-27/000001', '2026-12-06', true, '{}', '{}', '{}', '[]', '{}', '[]');
    delete from public.orders where id = ox;
  end;

  -- ============================================================ 4. The scorecard's B2B shops (last whole week)
  -- Sri Balaji (confirms stock first): 4 orders placed last Monday. a: answered after 20 min, delivered inside its
  -- time, 2 lines as ordered; b: answered after 40 min, delivered after its time, one line reduced; c: cancelled by
  -- the shop's staff; d: not answered, cancelled by no one.
  delete from public.order_events where order_id in (select id from public.orders where store_id = v_ts);
  -- The orders sections 1 to 3 made carry fixed dates (2 to 7 Dec 2026), which fall inside "last whole week" when the
  -- tests run in the week of 7 Dec: move them back 10 weeks, out of the scorecard's four weeks, so only this
  -- section's orders are measured whatever day the tests run.
  update public.orders set created_at = created_at - interval '70 days', delivered_at = delivered_at - interval '70 days',
         deliver_from = deliver_from - interval '70 days', deliver_to = deliver_to - interval '70 days'
   where store_id in (v_ts, v_ts2);
  o1 := pg_temp.b2b(v_ts, v_biz, 'delivered', core.ist_day_start(v_mon) + interval '8 hours',
                    jsonb_build_array(jsonb_build_array(v_rava, 1, 115000), jsonb_build_array(v_oil, 1, 195000)), v_snap,
                    p_delivered => core.ist_day_start(v_mon + 1) + interval '7 hours');
  update public.orders set deliver_from = core.ist_day_start(v_mon + 1) + interval '6 hours', deliver_to = core.ist_day_start(v_mon + 1) + interval '8 hours' where id = o1;
  insert into public.order_events (order_id, status, created_at) values (o1, 'awaiting_confirmation', core.ist_day_start(v_mon) + interval '8 hours'),
    (o1, 'placed', core.ist_day_start(v_mon) + interval '8 hours 20 minutes');
  o2 := pg_temp.b2b(v_ts, v_biz, 'delivered', core.ist_day_start(v_mon) + interval '9 hours',
                    jsonb_build_array(jsonb_build_array(v_rava, 1, 115000)), v_snap, p_delivered => core.ist_day_start(v_mon + 1) + interval '10 hours');
  update public.orders set deliver_from = core.ist_day_start(v_mon + 1) + interval '6 hours', deliver_to = core.ist_day_start(v_mon + 1) + interval '8 hours' where id = o2;
  update public.order_items set change = 'reduced', original_quantity = 2 where order_id = o2;
  insert into public.order_events (order_id, status, created_at) values (o2, 'placed', core.ist_day_start(v_mon) + interval '9 hours 40 minutes');
  o3 := pg_temp.b2b(v_ts, v_biz, 'cancelled', core.ist_day_start(v_mon) + interval '10 hours', jsonb_build_array(jsonb_build_array(v_rava, 1, 115000)), v_snap);
  insert into public.order_events (order_id, status, actor_id, created_at) values (o3, 'cancelled', v_staff, core.ist_day_start(v_mon) + interval '11 hours');
  o4 := pg_temp.b2b(v_ts, v_biz, 'cancelled', core.ist_day_start(v_mon) + interval '11 hours', jsonb_build_array(jsonb_build_array(v_rava, 1, 115000)), v_snap);
  insert into public.order_events (order_id, status, created_at) values (o4, 'awaiting_confirmation', core.ist_day_start(v_mon) + interval '11 hours'),
    (o4, 'cancelled', core.ist_day_start(v_mon) + interval '14 hours');
  -- Standing orders: two days due last week, one came (o1), one made but cancelled; a skipped day does not count.
  insert into public.standing_orders (user_id, store_id, frequency, days, window_from, window_to, payment, starts_on)
  values (v_biz, v_ts, 'weekly', '{2,4,6}', '06:00', '08:00', 'cod', v_mon - 14) returning id into v_so;
  insert into public.standing_order_days (standing_order_id, on_date, order_id, made_at) values
    (v_so, v_mon + 1, o1, core.ist_day_start(v_mon)), (v_so, v_mon + 3, o3, core.ist_day_start(v_mon + 2));
  insert into public.standing_order_days (standing_order_id, on_date, skipped) values (v_so, v_mon + 5, true);

  r := public.report_store_scorecard_core(4, null, null, null);
  s := (select e from jsonb_array_elements(r->'shops') e where (e->>'store_id')::uuid = v_ts);
  if s is null or (select count(*) from jsonb_array_elements(r->'stores') e where e->>'kind' = 'retailer') <> 0 then
    raise exception 'the shops come apart from the stores: %', r->'shops';
  end if;
  -- Confirm: 20 and 40 minutes (a cancellation is no answer): median 30. Fill: 2 of 3 lines. On time: 1 of 2.
  -- Standing: 1 of 2 due came. Cancelled by the shop: 2 of 4.
  if (s->'last'->'b2b_confirm_minutes'->>'value')::numeric <> 30 or (s->'last'->'b2b_fill_pct'->>'value')::numeric <> 66.7
     or (s->'last'->'b2b_on_time_pct'->>'value')::numeric <> 50 or (s->'last'->'b2b_standing_pct'->>'value')::numeric <> 50
     or (s->'last'->'b2b_cancelled_pct'->>'value')::numeric <> 50 then
    raise exception 'the five measures: %', s->'last';
  end if;
  -- Against the starting targets (≤ 30 min; ≥ 97 %; ≥ 95 %; ≥ 98 %; ≤ 1 %): one green, four red.
  if s->'last'->'b2b_confirm_minutes'->>'status' <> 'green' or s->'last'->'b2b_cancelled_pct'->>'status' <> 'red'
     or (s->'counts'->>'green')::int <> 1 or (s->'counts'->>'red')::int <> 4 then
    raise exception 'colours: %', s->'counts';
  end if;
  -- A shop that accepts at once counts 0; one shop's card on its own; Console 2's lists follow the orders.
  o6 := pg_temp.b2b(v_ts2, v_biz, 'delivered', core.ist_day_start(v_mon + 2) + interval '8 hours', jsonb_build_array(jsonb_build_array(v_oil, 1, 195000)), v_snap,
                    p_delivered => core.ist_day_start(v_mon + 2) + interval '10 hours');
  insert into public.order_events (order_id, status, created_at) values (o6, 'placed', core.ist_day_start(v_mon + 2) + interval '8 hours');
  r := public.report_store_scorecard_core(4, v_ts2, null, null);
  if jsonb_array_length(r->'shops') <> 1 or jsonb_array_length(r->'stores') <> 0 or (r->'shops'->0->'last'->'b2b_confirm_minutes'->>'value')::numeric <> 0 then
    raise exception 'a shop that accepts at once: %', r->'shops';
  end if;
  r := public.report_store_scorecard_core(4, v_ts, array[o1, o2], null);
  if (r->'shops'->0->'last'->'b2b_on_time_pct'->>'value') is not null or (r->'shops'->0->'last'->'b2b_cancelled_pct'->>'value')::numeric <> 100 then
    raise exception 'Console 2''s lists: %', r->'shops'->0->'last';
  end if;
  -- The targets: five B2B rows after the stores' seven, set like the others (percentages up to 100).
  perform pg_temp.act(v_admin);
  r := public.admin_report_levels();
  if jsonb_array_length(r->'scorecard') <> 12 or r->'scorecard'->7->>'key' <> 'b2b_confirm_minutes' or not (r->'scorecard'->7->>'b2b')::boolean
     or not (r->'scorecard'->7->>'lower_better')::boolean or (r->'scorecard'->8->>'lower_better')::boolean then
    raise exception 'B2B targets: %', r->'scorecard';
  end if;
  perform public.admin_set_scorecard_target('b2b_fill_pct', 96, 93);
  if (select (target, amber) from public.scorecard_targets where key = 'b2b_fill_pct') is distinct from (96::numeric, 93::numeric) then raise exception 'target saved'; end if;
  if pg_temp.refusal('select public.admin_set_scorecard_target(''b2b_cancelled_pct'', 2, 1)') <> 'BAD_VALUE'
     or pg_temp.refusal('select public.admin_set_scorecard_target(''b2b_standing_pct'', 120, 100)') <> 'BAD_VALUE' then
    raise exception 'B2B targets checked';
  end if;
  if not exists (select 1 from public.admin_settings_log where setting = 'scorecard_targets' and after->>'key' = 'b2b_fill_pct') then
    raise exception 'a B2B target change is in the settings log';
  end if;
  r := public.admin_store_scorecard(4, null);
  if not exists (select 1 from jsonb_array_elements(r->'shops') e where (e->>'store_id')::uuid = v_ts) then raise exception 'the admin''s scorecard has the shops'; end if;

  -- ============================================================ 5. What-if with B2B
  r := public.admin_whatif_inputs();
  if jsonb_array_length(r->'assumptions') <> 32  -- whatif (0177): + seven
     or not exists (select 1 from jsonb_array_elements(r->'assumptions') e where e->>'key' = 'standing_share' and e->'value' = '30'::jsonb)
     or not exists (select 1 from jsonb_array_elements(r->'b2b_shops') e where (e->>'id')::uuid = v_ts and (e->'fees'->>'min_order')::bigint = 150000
                                                                         and not (e->>'self_delivery')::boolean)
     or exists (select 1 from jsonb_array_elements(r->'stores') e where (e->>'id')::uuid = v_ts)
     or (r->'real'->'fees'->'b2b'->>'min_order')::bigint <> 150000 or r->'real'->'b2b'->'types' is null
     or not exists (select 1 from jsonb_array_elements(r->'categories') e where e ? 'b2b_share') then
    raise exception 'B2B inputs: %', r - 'categories' - 'assumptions' - 'stores';
  end if;
  r := public.admin_whatif_set_assumptions(jsonb_build_object('standing_share', 50, 'basket_b2b', jsonb_build_object('low', 300000, 'high', 1000000),
                                                             'b2b_businesses_per_area', jsonb_build_object('shop', 120, 'stores', jsonb_build_object(v_ts::text, 110))));
  if (select value from public.whatif_assumptions where key = 'standing_share') <> '50'::jsonb
     or (select value->'stores'->>v_ts::text from public.whatif_assumptions where key = 'b2b_businesses_per_area') <> '110' then
    raise exception 'B2B assumptions saved';
  end if;
  foreach v_err in array array['{"standing_share": 101}', '{"basket_b2b": {"low": 500000, "high": 400000}}', '{"b2b_orders_per_week": {"tiffin": 2}}',
                               '{"b2b_orders_per_week": {"kirana": 1, "restaurant": 1.5, "tiffin": 80, "bakery": 1.5, "tea_cafe": 1, "caterer": 1, "hostel_pg": 1, "office_pantry": 0.5, "other": 1}}',
                               '{"b2b_businesses_per_area": {"stores": {}}}'] loop
    if pg_temp.refusal(format('select public.admin_whatif_set_assumptions(%L)', v_err)) not like 'BAD_VALUE:%' then
      raise exception 'expected BAD_VALUE for %', v_err;
    end if;
  end loop;
  perform public.admin_whatif_reset_assumptions();
  -- "Use this value" for a B2B minimum: the try is accepted under the admin; a standing share alone is no price.
  update public.ai_features set mode = 'admins_only' where key = 'what_if';
  execute 'set local role ai_service';
  v_rec := public.ai_record_recommendation('what_if', 'what_if_change', 'b2b',
    '{"label": "B2B minimum ₹1,200, standing orders 50 %", "weeks": 500, "on_assumptions": true, "change": {"type": "b2b", "store_id": null, "values": {"min_order": 120000}, "group": null, "standing_share": 50}}',
    '{"section": "b2b", "orders": {"low": 410, "high": 470, "now": 400}, "profit": null}', 'whatif-sim', '2', 'pending', null, null, null, null, null, 'local', '[]');
  execute 'reset role';
  perform pg_temp.act(v_admin);
  r := public.admin_whatif_mark_used(v_rec);
  if r->>'used_at' is null or (select status from public.ai_recommendations where id = v_rec) <> 'accepted' then raise exception 'B2B used: %', r; end if;
  execute 'set local role ai_service';
  v_rec := public.ai_record_recommendation('what_if', 'what_if_change', 'b2b',
    '{"label": "standing orders 50 %", "weeks": 500, "change": {"type": "b2b", "store_id": null, "values": {}, "group": null, "standing_share": 50}}',
    '{"section": "b2b"}', 'whatif-sim', '2', 'pending', null, null, null, null, null, 'local', '[]');
  execute 'reset role';
  perform pg_temp.act(v_admin);
  if pg_temp.refusal(format('select public.admin_whatif_mark_used(%L)', v_rec)) <> 'NOT_A_PRICE' then raise exception 'a standing share is not a price'; end if;
  perform pg_temp.act(null);

  -- ============================================================ 6. Grants
  if has_function_privilege('anon', 'public.tax_invoice(uuid)', 'execute') or not has_function_privilege('authenticated', 'public.tax_invoice(uuid)', 'execute')
     or has_function_privilege('authenticated', 'core.tax_invoice_issue(uuid)', 'execute') or has_function_privilege('authenticated', 'core.tax_invoices_backfill()', 'execute')
     or has_function_privilege('anon', 'public.set_shop_invoice_details(uuid, text, text)', 'execute')
     or has_function_privilege('authenticated', 'public.report_store_scorecard_core(integer, uuid, uuid[], uuid[])', 'execute')
     or has_table_privilege('authenticated', 'public.tax_invoices', 'select') or has_table_privilege('anon', 'public.shop_invoice_series', 'select') then
    raise exception 'grants';
  end if;
end $$;

rollback;
