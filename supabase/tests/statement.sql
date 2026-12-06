-- A monthly statement for each business (0193, statement build, point 154). Runs after smoke.sql and the seeds. A
-- business with last month's orders across both GST cases (two Telangana shops: CGST and SGST; a Karnataka shop:
-- IGST), one order from a shop without a GSTIN (no invoice: listed as missing) and one in another month: the
-- statement lists the month's invoices with their figures and how each was paid, the totals and the totals per
-- seller; the month picker; all the month's invoices as public.tax_invoice gives them; who may see it (the business,
-- admins and support, the service key; not another customer, not the shop's staff, not without a login);
-- "Your <month> statement is ready" from 9 am on the 1st, kept in Messages, once. Everything is rolled back.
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

-- A delivered B2B order (its invoice is issued by the delivery, as in production), with its lines [[product, qty, price]].
create function pg_temp.b2b(p_store uuid, p_user uuid, p_delivered timestamptz, p_lines jsonb, p_snapshot jsonb) returns uuid language plpgsql as $$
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
                             payment_method, created_at, brand_id, legal_entity_id)
  select 'ST' || upper(substr(md5(gen_random_uuid()::text), 1, 12)), p_user, s.id, 'b2b', 'out_for_delivery',
         '{"line1": "Shop 4, Kondapur Main Road", "city": "Hyderabad", "pincode": "500084", "state": "Telangana"}'::jsonb, p_snapshot,
         v_sub, 0, v_sub, 0, 'cod', p_delivered - interval '12 hours', s.brand_id, b.legal_entity_id
    from public.stores s join core.brands b on b.id = s.brand_id where s.id = p_store
  returning id into v;
  for l in select * from jsonb_array_elements(p_lines) loop
    insert into public.order_items (order_id, product_id, name, unit_label, quantity, unit_price, mrp, line_total, taxable_value, tax_amount)
    select v, p.id, p.name, p.unit_label, (l->>1)::int, (l->>2)::bigint, p.mrp, (l->>1)::bigint * (l->>2)::bigint, 0, 0
      from public.products p where p.id = (l->>0)::uuid;
  end loop;
  perform set_config('ration.restoring', 'off', true);
  perform set_config('ration.any_hours', 'off', true);
  update public.orders set status = 'delivered', delivered_at = p_delivered where id = v;
  return v;
end;
$$;

do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_cat uuid := (select category_id from public.products where owner_store_id is null and is_active and category_id is not null limit 1);
  v_month date := (date_trunc('month', core.ist_today()) - interval '1 month')::date;
  v_ts uuid; v_ts2 uuid; v_ka uuid; v_nogst uuid;
  v_rava uuid; v_cover uuid;
  v_biz uuid; v_other uuid; v_staff uuid; v_support uuid;
  v_snap jsonb := jsonb_build_object('business_name', 'Annapurna Tiffins', 'legal_name', 'Annapurna Foods', 'gstin', '36AKLPR4821M1ZL',
                                     'state_code', '36', 'business_type', 'tiffin',
                                     'billing', jsonb_build_object('line', 'Shop 4, Plot 112, Kondapur Main Road', 'city', 'Hyderabad', 'pincode', '500084'));
  o1 uuid; o2 uuid; o3 uuid; o4 uuid; o_none uuid; o_before uuid;
  st jsonb; m jsonb; invs jsonb; x jsonb; v_n integer; v_err text;
  v_day date;
begin
  if v_admin is null or v_cat is null then
    raise exception 'test people or the catalogue missing (run after smoke.sql and the seeds)';
  end if;

  -- ============================================================ Setup
  insert into public.stores (name, code, address, lat, lng, service_radius_m, kind, delivery_mode, order_mode, opens_at, closes_at, gstin, legal_name, invoice_prefix)
  values ('Sri Balaji Wholesale', 'STB1', 'Survey No. 18, Kondapur, Hyderabad 500084', 23.0, 88.0, 10000, 'retailer', 'ration', 'review', '00:00', '00:00',
          '36AAHFS7291Q1Z8', 'Sri Balaji Traders', 'STB') returning id into v_ts;
  insert into public.stores (name, code, address, lat, lng, service_radius_m, kind, delivery_mode, order_mode, opens_at, closes_at, gstin)
  values ('Laxmi Traders', 'STL2', 'Madhapur', 23.0, 88.0, 10000, 'retailer', 'ration', 'auto', '00:00', '00:00', '36AAACL1234A1Z5') returning id into v_ts2;
  insert into public.stores (name, code, address, lat, lng, service_radius_m, kind, delivery_mode, order_mode, opens_at, closes_at, gstin)
  values ('Hosur Wholesale', 'STH3', 'Hosur Road, Bengaluru', 23.0, 88.0, 10000, 'retailer', 'ration', 'review', '00:00', '00:00', '29AAACH1234A1Z5') returning id into v_ka;
  insert into public.stores (name, code, address, lat, lng, service_radius_m, kind, delivery_mode, order_mode, opens_at, closes_at)
  values ('New Kirana Wholesale', 'STN4', 'Gachibowli', 23.0, 88.0, 10000, 'retailer', 'ration', 'auto', '00:00', '00:00') returning id into v_nogst;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, is_active, images, hsn_code, tax_rate)
  values (v_cat, 'Idli Rava', 'st-idli-rava', '25 kg', 120000, 115000, true, array['https://img.test/st-rava.jpg'], '1103', 5) returning id into v_rava;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, is_active, images, hsn_code, tax_rate)
  values (v_cat, 'Parcel Covers', 'st-covers', '1 kg pack', 20000, 18000, true, array['https://img.test/st-covers.jpg'], '3923', 18) returning id into v_cover;
  insert into auth.users (phone) values ('919999919301') returning id into v_biz;
  insert into auth.users (phone) values ('919999919302') returning id into v_other;
  insert into auth.users (phone) values ('919999919303') returning id into v_staff;
  insert into auth.users (phone) values ('919999919304') returning id into v_support;
  update public.profiles set role = 'support' where id = v_support;
  insert into public.store_members (store_id, user_id) values (v_ts, v_staff);
  insert into public.business_profiles (user_id, business_name, gstin, legal_name, business_type, billing_state)
  values (v_biz, 'Annapurna Tiffins', '36AKLPR4821M1ZL', 'Annapurna Foods', 'tiffin', '36');

  -- Last month: two Telangana shops (CGST and SGST), the Karnataka shop (IGST), a shop without a GSTIN (no invoice);
  -- one order the month before (not in the statement).
  o1 := pg_temp.b2b(v_ts, v_biz, (v_month + 2 + time '07:10') at time zone 'Asia/Kolkata',
                    jsonb_build_array(jsonb_build_array(v_rava, 2, 115000), jsonb_build_array(v_cover, 3, 18000)), v_snap);
  o2 := pg_temp.b2b(v_ts2, v_biz, (v_month + 9 + time '07:30') at time zone 'Asia/Kolkata', jsonb_build_array(jsonb_build_array(v_rava, 1, 115000)), v_snap);
  o3 := pg_temp.b2b(v_ka, v_biz, (v_month + 19 + time '08:00') at time zone 'Asia/Kolkata', jsonb_build_array(jsonb_build_array(v_cover, 10, 18000)), v_snap);
  -- The last evening of the month, India time (the next day in UTC terms is still this month's).
  o4 := pg_temp.b2b(v_ts, v_biz, ((v_month + interval '1 month')::date - 1 + time '23:30') at time zone 'Asia/Kolkata',
                    jsonb_build_array(jsonb_build_array(v_rava, 1, 115000)), v_snap);
  o_none := pg_temp.b2b(v_nogst, v_biz, (v_month + 14 + time '09:00') at time zone 'Asia/Kolkata', jsonb_build_array(jsonb_build_array(v_rava, 1, 115000)), v_snap);
  o_before := pg_temp.b2b(v_ts, v_biz, (v_month - 3 + time '09:00') at time zone 'Asia/Kolkata', jsonb_build_array(jsonb_build_array(v_rava, 1, 115000)), v_snap);
  if (select count(*) from public.tax_invoices where order_id in (o1, o2, o3, o4, o_before)) <> 5
     or exists (select 1 from public.tax_invoices where order_id = o_none) then
    raise exception 'setup: the deliveries should issue five invoices and none at the shop without a GSTIN';
  end if;
  -- How they were paid: UPI at the door for o1, online for o3 (later); o2 and o4 not yet (dues).
  insert into public.payments (order_id, provider, method, amount, status, collected_via, collected_at)
  values (o1, 'cod', 'cod', (select total from public.orders where id = o1), 'captured', 'upi', (v_month + 2 + time '07:12') at time zone 'Asia/Kolkata');
  insert into public.payments (order_id, provider, method, amount, status, provider_payment_id)
  values (o3, 'razorpay', 'upi', (select total from public.orders where id = o3), 'captured', 'pay_st_o3');

  -- ============================================================ 1. The statement, as the business
  perform pg_temp.act(v_biz);
  st := public.business_statement(v_month);
  if st->>'month' <> v_month::text or jsonb_array_length(st->'invoices') <> 4 then
    raise exception 'the month''s invoices: %', st->'invoices';
  end if;
  -- Any day of the month gives the same month.
  if public.business_statement(v_month + 17)->>'month' <> v_month::text then
    raise exception 'a day of the month should give the month';
  end if;
  if st->'business'->>'legal_name' <> 'Annapurna Foods' or st->'business'->>'gstin' <> '36AKLPR4821M1ZL' or not (st->>'complete')::boolean then
    raise exception 'the business and the month over: %', st->'business';
  end if;
  -- In date order; the last evening of the month is in it, the month before is not.
  if (select array_agg(e->>'order_id' order by ord) from jsonb_array_elements(st->'invoices') with ordinality a(e, ord)) <> array[o1, o2, o3, o4]::text[] then
    raise exception 'the invoices in date order: %', (select jsonb_agg(e->>'invoice_number') from jsonb_array_elements(st->'invoices') e);
  end if;
  -- Each row as its invoice: number, date, seller and GSTIN, CGST and SGST in the state, IGST from Karnataka, total.
  for x in select e from jsonb_array_elements(st->'invoices') e loop
    if (x->>'invoice_number') is distinct from (select invoice_number from public.tax_invoices where id = (x->>'id')::uuid)
       or (x->>'total')::bigint <> (select total from public.orders where id = (x->>'order_id')::uuid)
       or (x->>'taxable')::bigint + (x->>'tax')::bigint > (x->>'total')::bigint
       or (x->>'cgst')::bigint + (x->>'sgst')::bigint + (x->>'igst')::bigint <> (x->>'tax')::bigint then
      raise exception 'a row does not match its invoice: %', x;
    end if;
  end loop;
  x := (select e from jsonb_array_elements(st->'invoices') e where e->>'order_id' = o3::text);
  if not (x->>'inter_state')::boolean or (x->>'igst')::bigint = 0 or (x->>'cgst')::bigint <> 0 or x->'seller'->>'gstin' <> '29AAACH1234A1Z5'
     or x->>'place_of_supply' <> '36' then
    raise exception 'the Karnataka shop''s invoice is IGST: %', x;
  end if;
  x := (select e from jsonb_array_elements(st->'invoices') e where e->>'order_id' = o1::text);
  if (x->>'inter_state')::boolean or (x->>'cgst')::bigint = 0 or (x->>'sgst')::bigint = 0 or (x->>'igst')::bigint <> 0
     or x->'seller'->>'legal_name' <> 'Sri Balaji Traders' or x->>'invoice_number' not like 'STB/%' or x->>'invoice_date' <> (v_month + 2)::text then
    raise exception 'the Telangana shop''s invoice is CGST and SGST: %', x;
  end if;
  -- How paid: read now (UPI at the door, online); none yet for the others.
  if x->'paid'->0->>'collected_via' <> 'upi'
     or (select e->'paid'->0->>'provider' from jsonb_array_elements(st->'invoices') e where e->>'order_id' = o3::text) <> 'razorpay'
     or (select jsonb_array_length(e->'paid') from jsonb_array_elements(st->'invoices') e where e->>'order_id' = o2::text) <> 0 then
    raise exception 'how paid: %', st->'invoices';
  end if;
  -- The totals add up; two in the state, one between states.
  if (st->'totals'->>'invoices')::int <> 4 or (st->'totals'->>'same_state')::int <> 3 or (st->'totals'->>'other_state')::int <> 1
     or (st->'totals'->>'total')::bigint <> (select sum(total) from public.orders where id in (o1, o2, o3, o4))
     or (st->'totals'->>'taxable')::bigint <> (select sum((e->>'taxable')::bigint) from jsonb_array_elements(st->'invoices') e)
     or (st->'totals'->>'igst')::bigint <> (select sum((e->>'igst')::bigint) from jsonb_array_elements(st->'invoices') e)
     or (st->'totals'->>'cgst')::bigint + (st->'totals'->>'sgst')::bigint + (st->'totals'->>'igst')::bigint <> (st->'totals'->>'tax')::bigint then
    raise exception 'the totals: %', st->'totals';
  end if;
  -- Per seller (GST credit is claimed per supplier): three shops, each with its invoices.
  if jsonb_array_length(st->'by_seller') <> 3
     or (select (e->>'invoices')::int from jsonb_array_elements(st->'by_seller') e where e->>'gstin' = '36AAHFS7291Q1Z8') <> 2
     or (select sum((e->>'total')::bigint) from jsonb_array_elements(st->'by_seller') e) <> (st->'totals'->>'total')::bigint then
    raise exception 'per seller: %', st->'by_seller';
  end if;
  -- The order from the shop without a GSTIN has no invoice: named, not counted.
  if jsonb_array_length(st->'missing') <> 1 or st->'missing'->0->>'order_id' <> o_none::text then
    raise exception 'missing invoices: %', st->'missing';
  end if;

  -- The month picker: last month (4) and the month before (1); this month is offered too.
  m := public.business_statement_months();
  if m->>'this_month' <> date_trunc('month', core.ist_today())::date::text
     or (select (e->>'invoices')::int from jsonb_array_elements(m->'months') e where e->>'month' = v_month::text) <> 4
     or (select (e->>'invoices')::int from jsonb_array_elements(m->'months') e where e->>'month' = (v_month - interval '1 month')::date::text) <> 1
     or m->'months'->0->>'month' <> v_month::text or m->'business'->>'name' <> 'Annapurna Tiffins' then
    raise exception 'the months: %', m;
  end if;

  -- All the month's invoices, as public.tax_invoice gives each (lines and all).
  invs := public.business_statement_invoices(v_month);
  if jsonb_array_length(invs) <> 4 or invs->0 <> public.tax_invoice(o1) or jsonb_array_length(invs->2->'lines') <> 1
     or not (invs->2->>'inter_state')::boolean then
    raise exception 'all the month''s invoices: %', (select jsonb_agg(e->>'invoice_number') from jsonb_array_elements(invs) e);
  end if;
  -- A month to come is refused; an empty month is an empty statement.
  if pg_temp.refusal(format('select public.business_statement(%L)', (date_trunc('month', core.ist_today()) + interval '1 month')::date)) <> 'BAD_MONTH'
     or pg_temp.refusal(format('select public.business_statement_invoices(%L)', (date_trunc('month', core.ist_today()) + interval '1 month')::date)) <> 'BAD_MONTH'
     or pg_temp.refusal('select public.business_statement(null)') <> 'BAD_MONTH' then
    raise exception 'a month to come should be refused';
  end if;
  st := public.business_statement((v_month - interval '5 months')::date);
  if jsonb_array_length(st->'invoices') <> 0 or (st->'totals'->>'total')::bigint <> 0 then
    raise exception 'an empty month: %', st;
  end if;
  -- The business may not name another person.
  if pg_temp.refusal(format('select public.business_statement(%L, %L)', v_month, v_other)) <> 'FORBIDDEN' then
    raise exception 'a business reading another''s statement';
  end if;

  -- ============================================================ 2. Who may see it
  perform pg_temp.act(v_other);
  if pg_temp.refusal(format('select public.business_statement(%L, %L)', v_month, v_biz)) <> 'FORBIDDEN'
     or pg_temp.refusal(format('select public.business_statement_months(%L)', v_biz)) <> 'FORBIDDEN'
     or pg_temp.refusal(format('select public.business_statement_invoices(%L, %L)', v_month, v_biz)) <> 'FORBIDDEN' then
    raise exception 'another customer should be refused';
  end if;
  -- Not a business: nothing to show.
  if pg_temp.refusal('select public.business_statement_months()') <> 'NOT_BUSINESS' then
    raise exception 'a customer without business details: %', pg_temp.refusal('select public.business_statement_months()');
  end if;
  -- The shop's staff: not even their own shop's (a statement lists every shop the business bought from).
  perform pg_temp.act(v_staff);
  if pg_temp.refusal(format('select public.business_statement(%L, %L)', v_month, v_biz)) <> 'FORBIDDEN' then
    raise exception 'the shop''s staff should be refused';
  end if;
  -- Admins and support, any business.
  perform pg_temp.act(v_admin);
  if (public.business_statement(v_month, v_biz)->'totals'->>'invoices')::int <> 4
     or jsonb_array_length(public.business_statement_months(v_biz)->'months') <> 2 then
    raise exception 'an admin should see the statement';
  end if;
  perform pg_temp.act(v_support);
  if jsonb_array_length(public.business_statement_invoices(v_month, v_biz)) <> 4 then
    raise exception 'support should see the invoices';
  end if;
  -- The service key (no login) names the business; without one it is refused.
  perform pg_temp.act(null);
  if (public.business_statement(v_month, v_biz)->'totals'->>'invoices')::int <> 4 then
    raise exception 'the service key should see the statement';
  end if;
  if pg_temp.refusal(format('select public.business_statement(%L)', v_month)) <> 'UNAUTHENTICATED' then
    raise exception 'the service key without a business';
  end if;
  -- The app key without a login.
  perform set_config('request.jwt.claims', '{"role": "anon"}', true);
  if pg_temp.refusal(format('select public.business_statement(%L, %L)', v_month, v_biz)) <> 'UNAUTHENTICATED' then
    raise exception 'no login should be refused';
  end if;
  perform pg_temp.act(null);
  if has_function_privilege('anon', 'public.business_statement(date, uuid)', 'execute')
     or has_function_privilege('anon', 'public.business_statement_months(uuid)', 'execute')
     or has_function_privilege('anon', 'public.business_statement_invoices(date, uuid)', 'execute')
     or not has_function_privilege('authenticated', 'public.business_statement(date, uuid)', 'execute')
     or has_function_privilege('authenticated', 'core.statement_messages(timestamptz)', 'execute') then
    raise exception 'grants';
  end if;

  -- ============================================================ 3. "Your <month> statement is ready" on the 1st
  v_day := date_trunc('month', core.ist_today())::date;
  -- Before 9 am on the 1st: not yet.
  if core.statement_messages((v_day + time '08:59') at time zone 'Asia/Kolkata') <> 0 then
    raise exception 'no statement message before 9 am on the 1st';
  end if;
  v_n := core.statement_messages((v_day + time '09:05') at time zone 'Asia/Kolkata');
  if v_n < 1 or (select count(*) from public.notify_sends where user_id = v_biz and kind = 'statement') <> 1 then
    raise exception 'the business should be told once: % sent', v_n;
  end if;
  x := (select to_jsonb(s) from public.notify_sends s where s.user_id = v_biz and s.kind = 'statement');
  if x->>'title' <> format('Your %s statement is ready', trim(to_char(v_month, 'Month')))
     or x->>'body' not like format('%s %s: 4 tax invoices, ₹%s in all.%%', trim(to_char(v_month, 'Month')), to_char(v_month, 'YYYY'),
                                   public.rupees_text((select sum(total) from public.orders where id in (o1, o2, o3, o4))::bigint))
     or x->>'status' <> 'queued' or x->>'order_id' is not null then
    raise exception 'the message: %', x;
  end if;
  if (select (month, invoices, message_id) from public.business_statement_sends where user_id = v_biz) is distinct from (v_month, 4, (x->>'id')::uuid) then
    raise exception 'the send record';
  end if;
  -- Once: a later run (the same day or another) tells nobody again.
  perform core.statement_messages((v_day + 3 + time '10:00') at time zone 'Asia/Kolkata');
  if (select count(*) from public.notify_sends where user_id = v_biz and kind = 'statement') <> 1 then
    raise exception 'told twice';
  end if;
  -- In Account > Messages, as the business, with its kind.
  perform pg_temp.act(v_biz);
  if not exists (select 1 from jsonb_array_elements(public.my_messages(null, 30)->'messages') e where e->>'kind' = 'statement') then
    raise exception 'the message should be in Account > Messages';
  end if;
  perform pg_temp.act(null);
  -- A customer without business details is never told (o_none's buyer is the business; the other customer has none).
  if exists (select 1 from public.notify_sends where user_id = v_other and kind = 'statement') then
    raise exception 'a customer told about a statement';
  end if;
  -- The Business orders job runs it, and says how many.
  if not (core.run_b2b_jobs(now()) ? 'statements') then
    raise exception 'run_b2b_jobs should say how many statements';
  end if;

end $$;

rollback;
