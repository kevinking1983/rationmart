-- Runs after smoke.sql (0075). The CA's Books, the accountant role and the Company page. Rolled back.
-- A. The accountant: added by the owner only; refused by every other role check and admin
--    function, and by the row rules; reads the Books (Console 2's service runs them as the person);
--    two-step login like an admin (with an authenticator, a first-step session is a customer).
-- B. The Company page: details, registrations with their dates (GSTIN start, FSSAI expiry, CIN),
--    each store's FSSAI, payment accounts (identifiers only); company_details() for the website.
-- C. The Books' figures: the GST split per line, real figures through the order lists.
-- D. Month filed: by the owner or the accountant; then a person's change to an order delivered in
--    that month is refused (edit, lines, void, restore); the database itself is not stopped; only
--    the owner opens it again.
\set ON_ERROR_STOP on
begin;
do $$
declare
  v_owner uuid := (select id from public.profiles where phone = '919999900099');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_store uuid;
  v_addr uuid;
  v_dal uuid := (select id from public.products where slug = 'toor-dal');
  v_ca uuid;
  v_admin2 uuid;
  v_order uuid;
  v_order2 uuid;
  v_number text;
  v_last_month date := (date_trunc('month', (now() at time zone 'Asia/Kolkata')) - interval '1 month')::date;
  v_r jsonb;
  v_n integer;
  v_err text;
  v_id uuid;
  v_snapshot jsonb;
  f text;
begin
  if v_owner is null or v_user is null or v_dal is null then
    raise exception 'test people or product missing (run after smoke.sql)';
  end if;
  -- A dark store of our own, far from everything else, with an address it serves.
  insert into public.stores (name, code, address, lat, lng, service_radius_m) values ('Books A', 'BKS1', 'A', 26.0, 86.0, 3000) returning id into v_store;
  insert into public.inventory (store_id, product_id, quantity, listed) values (v_store, v_dal, 0, true)
    on conflict (store_id, product_id) do update set listed = true;
  insert into public.addresses (user_id, line1, city, state, pincode, lat, lng) values (v_user, '1 Books Road', 'Darbhanga', 'BR', '846004', 26.0, 86.0) returning id into v_addr;
  perform set_config('request.jwt.claims', '', true);

  -- A. The accountant ---------------------------------------------------------------------------
  insert into auth.users (phone) values ('919999900061'), ('919999900062');
  v_ca := (select id from public.profiles where phone = '919999900061');
  v_admin2 := (select id from public.profiles where phone = '919999900062');
  update public.profiles set role = 'admin' where id = v_admin2;
  -- Only the owner adds an accountant (another admin may not).
  begin
    perform public.admin_add_person(v_admin2, '9999900061', 'The CA', 'accountant');
    raise exception 'an admin who is not the owner added an accountant';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'FORBIDDEN' then raise; end if;
  end;
  if public.admin_add_person(v_owner, '9999900061', 'The CA', 'accountant') <> v_ca then raise exception 'owner could not add the accountant'; end if;
  if (select role::text from public.profiles where id = v_ca) <> 'accountant' then raise exception 'the accountant role was not given'; end if;

  perform set_config('request.jwt.claim.sub', v_ca::text, true);
  if public.current_role()::text <> 'accountant' or not public.is_accountant() then raise exception 'not seen as an accountant'; end if;
  if public.is_admin() or public.is_staff() or public.is_support() or public.is_owner() then raise exception 'an accountant passed another role check'; end if;
  -- Every kind of admin, staff, support and owner work says no.
  foreach f in array array[
    'select public.admin_company()', 'select public.admin_company_save(''{"support_email":"x@y.in"}'')',
    'select public.admin_registration_add(''cin'', ''U12345TG2025PTC123456'', current_date)', 'select public.admin_two_step_people()',
    'select public.admin_control_room()', 'select public.admin_margin_report(current_date - 1, current_date, null)',
    'select public.admin_settings_get()',
    'select public.admin_store_fssai(''' || v_store || ''', ''12345678901234'')',
    'select public.admin_payment_account_add(''cashfree'', ''MID123'', ''test'', current_date)',
    'select public.staff_set_role(''' || v_user || ''', ''admin'')',
    'select public.admin_remove_two_step(''' || v_user || ''')'] loop
    begin
      execute f;
      raise exception 'an accountant ran: %', f;
    exception when raise_exception then
      get stacked diagnostics v_err = message_text;
      if v_err not in ('FORBIDDEN', 'NOT_ADMIN', 'FORBIDDEN_ROLE') then raise exception '% answered % (expected FORBIDDEN)', f, v_err; end if;
    end;
  end loop;
  if public.staff_dashboard(null) is not null then raise exception 'an accountant read the dashboard'; end if;
  -- The row rules: nothing of anyone else's.
  execute 'set local role authenticated';
  select (select count(*) from public.orders where user_id <> v_ca) + (select count(*) from public.profiles where id <> v_ca)
       + (select count(*) from public.payments) + (select count(*) from public.suppliers) + (select count(*) from public.stock_movements)
       + (select count(*) from public.purchase_orders) + (select count(*) from public.business_profiles where user_id <> v_ca) into v_n;
  execute 'reset role';
  if v_n <> 0 then raise exception 'an accountant reads % rows of other people''s data', v_n; end if;
  -- Nothing lets every role but customers in (that would let the accountant in too).
  if exists (select 1 from pg_policies where coalesce(qual, '') || coalesce(with_check, '') ~ '(<>|!=)\s*''customer''') then
    raise exception 'a row rule lets every role but customers in';
  end if;
  -- The Books functions are for Console 2's service only (no app role runs them).
  if has_function_privilege('authenticated', 'public.books_sales_register(date, uuid, uuid[], uuid[])', 'execute')
     or has_function_privilege('service_role', 'public.books_file_month(date, text)', 'execute')
     or has_function_privilege('anon', 'public.books_company()', 'execute') then
    raise exception 'an app role can run the Books';
  end if;
  -- Console 2 runs them as the accountant: allowed.
  perform public.books_check();
  if public.books_company() ? 'log' or not (public.books_company() ? 'payment_accounts') then raise exception 'books_company wrong'; end if;

  -- Two-step: with an authenticator, a first-step session is no accountant (a customer).
  if to_regclass('auth.mfa_factors') is null then
    create table auth.mfa_factors (id uuid primary key default gen_random_uuid(), user_id uuid not null, friendly_name text,
                                   factor_type text not null default 'totp', status text not null, created_at timestamptz not null default now());
  end if;
  insert into auth.mfa_factors (user_id, status) values (v_ca, 'verified');
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_ca, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  if public.current_role()::text <> 'customer' or public.is_accountant() then raise exception 'a first-step accountant session kept the role'; end if;
  begin
    perform public.books_check();
    raise exception 'a first-step accountant read the Books';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_ca, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  if public.current_role()::text <> 'accountant' or not public.is_accountant() then raise exception 'an aal2 accountant session lost the role'; end if;
  perform public.books_check();
  -- Admins list the accountant among the people with an authenticator (to remove a lost one).
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  if not exists (select 1 from public.admin_two_step_people() where user_id = v_ca and has_authenticator) then
    raise exception 'the accountant is not among the two-step people';
  end if;
  -- A customer and an admin who is not the owner do not read the Books.
  foreach v_id in array array[v_user, v_admin2] loop
    perform set_config('request.jwt.claim.sub', v_id::text, true);
    begin
      perform public.books_months(12);
      raise exception 'someone other than the owner or the accountant read the Books';
    exception when raise_exception then
      get stacked diagnostics v_err = message_text;
      if v_err <> 'FORBIDDEN' then raise; end if;
    end;
  end loop;

  -- B. The Company page -------------------------------------------------------------------------
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  v_r := public.admin_company_save('{"registered_address": "Plot 1, Hitec City, Hyderabad 500081", "state_code": "36",
    "support_phone": "98765 43210", "support_whatsapp": "9876543211", "grievance_officer_name": "Asha Rao",
    "grievance_officer_email": "Grievance@Example.in", "grievance_officer_phone": "9876543212"}'::jsonb);
  if v_r->'brand'->>'support_whatsapp' <> '919876543211' or v_r->'brand'->>'grievance_officer_email' <> 'grievance@example.in'
     or v_r->'entity'->>'state_code' <> '36' then
    raise exception 'company details not saved: %', v_r;
  end if;
  begin
    perform public.admin_company_save('{"legal_name": ""}'::jsonb);
    raise exception 'the legal name was cleared';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'LEGAL_NAME_REQUIRED' then raise; end if;
  end;
  begin
    perform public.admin_company_save('{"password": "x"}'::jsonb);
    raise exception 'an unknown field was taken';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'BAD_REQUEST' then raise; end if;
  end;
  begin
    perform public.admin_registration_add('gstin', '36ABCDE1234F1Z', '2026-01-01');
    raise exception 'a bad GSTIN was taken';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'BAD_GSTIN' then raise; end if;
  end;
  -- A GSTIN from its start date; a later one for the same state ends it the day before.
  perform public.admin_registration_add('gstin', '36abcde1234f1z5', (v_last_month - interval '1 year')::date);
  v_id := public.admin_registration_add('gstin', '36ABCDE1234F2Z4', v_last_month);
  if (select valid_to from core.registrations where kind = 'gstin' and number = '36ABCDE1234F1Z5') <> v_last_month - 1 then
    raise exception 'the earlier GSTIN did not end the day before the new one';
  end if;
  if (select state_code from core.registrations where id = v_id) <> '36' then raise exception 'the GSTIN state is its first two digits'; end if;
  perform public.admin_registration_add('cin', 'U12345TG2025PTC123456', '2025-01-01');
  perform public.admin_registration_add('fssai', '13626999000123', '2025-01-01', (current_date + 365), 'Central licence');
  perform public.admin_store_fssai(v_store, '13626999000124', current_date + 200);
  begin
    perform public.admin_store_fssai(v_store, '1234');
    raise exception 'a bad store FSSAI number was taken';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'BAD_FSSAI' then raise; end if;
  end;
  if (select fssai_number from public.stores where id = v_store) <> '13626999000124' then raise exception 'store FSSAI not saved'; end if;
  -- Payment accounts: identifiers only; a live account beside the test one; a new test one ends the old.
  begin
    perform public.admin_payment_account_add('cashfree', 'cfsk_ma_prod_abcdef', 'live', current_date);
    raise exception 'a secret key was taken as a merchant ID';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'BAD_MERCHANT_ID' then raise; end if;
  end;
  perform public.admin_payment_account_add('cashfree', 'CF-MID-TEST-1', 'test', v_last_month);
  perform public.admin_payment_account_add('cashfree', 'CF-MID-LIVE-1', 'live', current_date);
  perform public.admin_payment_account_add('cashfree', 'CF-MID-TEST-2', 'test', current_date);
  if (select count(*) from core.payment_accounts where provider = 'cashfree' and valid_to is null) <> 2
     or (select valid_to from core.payment_accounts where merchant_ref = 'CF-MID-TEST-1') is null then
    raise exception 'payment accounts did not follow on';
  end if;
  v_r := public.company_details('RATION');
  if v_r->>'gstin' <> '36ABCDE1234F2Z4' or v_r->>'cin' <> 'U12345TG2025PTC123456' or v_r->>'fssai' <> '13626999000123'
     or v_r->>'support_whatsapp' <> '919876543211' or v_r->'grievance_officer'->>'name' <> 'Asha Rao' then
    raise exception 'company_details wrong: %', v_r;
  end if;
  v_r := public.admin_company();
  if jsonb_array_length(v_r->'registrations') < 4 or jsonb_array_length(v_r->'payment_accounts') < 3 or jsonb_array_length(v_r->'log') < 6
     or not exists (select 1 from jsonb_array_elements(v_r->'stores') s where s->>'fssai_number' = '13626999000124') then
    raise exception 'admin_company wrong: %', v_r;
  end if;
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform public.admin_company();
    raise exception 'a customer read the Company page';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'FORBIDDEN' then raise; end if;
  end;

  -- C. The Books' figures ----------------------------------------------------------------------
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  update public.products set hsn_code = '0713', tax_rate = 5 where id = v_dal;
  perform public.staff_record_stock(v_store, v_dal, 'intake', 20, null, 'BILL-BOOKS', 10000);
  v_order := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 2)), 'cod')->>'order_id')::uuid;
  perform public.advance_order(v_order, 'delivered', v_owner, null);
  v_order2 := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 1)), 'cod')->>'order_id')::uuid;
  perform public.advance_order(v_order2, 'delivered', v_owner, null);
  v_number := (select order_number from public.orders where id = v_order);
  -- Both delivered last month (the database itself moves them).
  perform set_config('request.jwt.claim.sub', '', true);
  update public.orders set delivered_at = (v_last_month::timestamp + interval '10 days 12 hours') at time zone 'Asia/Kolkata' where id in (v_order, v_order2);
  perform set_config('request.jwt.claim.sub', v_ca::text, true);
  v_r := public.books_sales_register(v_last_month, v_store, null, null);
  if (v_r->'totals'->>'orders')::int <> 2 then raise exception 'sales register orders wrong: %', v_r->'totals'; end if;
  if exists (select 1 from jsonb_array_elements(v_r->'lines') l
              where (l->>'cgst')::bigint + (l->>'sgst')::bigint + (l->>'igst')::bigint <> (l->>'tax')::bigint
                 or (l->>'taxable_value')::bigint + (l->>'tax')::bigint <> (l->>'line_total')::bigint
                 or (l->>'igst')::bigint <> 0) then
    raise exception 'GST split per line wrong: %', v_r->'lines';
  end if;
  if not exists (select 1 from jsonb_array_elements(v_r->'lines') l where l->>'order_number' = v_number and l->>'hsn' = '0713' and (l->>'gst_rate')::numeric = 5
                   and l->>'type' = 'B2C' and l->>'buyer_name' is null and l->>'seller_gstin' = '36ABCDE1234F2Z4') then
    raise exception 'sales register line wrong: %', v_r->'lines';
  end if;
  -- Minimal customer details: no names or phones on B2C rows.
  if v_r::text ~ '9999900001' or v_r::text ~* 'Books Road' then raise exception 'customer details in the Books'; end if;
  -- Real figures: leave an order out, or keep only one.
  if (public.books_sales_register(v_last_month, v_store, array[v_order], null)->'totals'->>'orders')::int <> 1
     or (public.books_sales_register(v_last_month, v_store, null, array[v_order2])->'totals'->>'orders')::int <> 1 then
    raise exception 'the order lists are not followed';
  end if;
  v_r := public.books_gst_summary(v_last_month, v_store, null, null);
  if not exists (select 1 from jsonb_array_elements(v_r->'by_hsn') h where h->>'hsn' = '0713' and (h->>'quantity')::int = 3)
     or not exists (select 1 from jsonb_array_elements(v_r->'b2c') b where b->>'place_of_supply' = '36' and (b->>'orders')::int = 2)
     or (v_r->'gstr3b'->>'outward_taxable_value')::bigint <= 0 then
    raise exception 'GST summary wrong: %', v_r;
  end if;
  v_r := public.books_payments(v_last_month, v_store, null, null);
  if v_r->'totals' is null then raise exception 'payments wrong'; end if;
  v_r := public.books_stock_value(v_last_month, v_store, null, null);
  if v_r->'totals' is null or jsonb_typeof(v_r->'stores') <> 'array' then raise exception 'stock value wrong'; end if;
  v_r := public.books_purchases(v_last_month, null);
  if v_r->'totals' is null then raise exception 'purchases wrong'; end if;
  v_r := public.books_rider_pay(v_last_month, null, null, null);
  if v_r->'totals' is null then raise exception 'rider pay wrong'; end if;

  -- D. Month filed -----------------------------------------------------------------------------
  begin
    perform public.books_file_month((now() at time zone 'Asia/Kolkata')::date);
    raise exception 'the month under way was filed';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'MONTH_NOT_OVER' then raise; end if;
  end;
  -- The accountant files last month.
  v_r := public.books_file_month(v_last_month, 'GSTR-1 and 3B filed');
  if not (v_r->>'filed')::boolean then raise exception 'not filed'; end if;
  if not exists (select 1 from jsonb_array_elements(public.books_months(3)->'months') m where m->>'month' = to_char(v_last_month, 'YYYY-MM') and (m->>'filed')::boolean) then
    raise exception 'books_months does not show the filed month';
  end if;
  -- The owner (as Console 2's owner functions act) cannot change, void or bring back its orders.
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  foreach f in array array[
    format('update public.orders set total = total + 100 where id = %L', v_order),
    format('update public.orders set status = ''cancelled'' where id = %L', v_order),
    format('update public.orders set delivered_at = now() where id = %L', v_order),
    format('update public.order_items set quantity = quantity + 1, line_total = line_total + unit_price where order_id = %L', v_order),
    format('delete from public.order_items where order_id = %L', v_order),
    format('insert into public.order_items (order_id, product_id, name, unit_label, quantity, unit_price, mrp, line_total) select %L, product_id, name, unit_label, 1, unit_price, mrp, unit_price from public.order_items where order_id = %L limit 1', v_order, v_order),
    format('delete from public.orders where id = %L', v_order)] loop
    begin
      execute f;
      raise exception 'changed an order of a filed month: %', f;
    exception when raise_exception then
      get stacked diagnostics v_err = message_text;
      if v_err <> 'MONTH_FILED:' || to_char(v_last_month, 'YYYY-MM') then raise exception '% answered %', f, v_err; end if;
    end;
  end loop;
  -- Moving another month's order into the filed month is refused too.
  v_id := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 1)), 'cod')->>'order_id')::uuid;
  begin
    update public.orders set delivered_at = (v_last_month::timestamp + interval '3 days') at time zone 'Asia/Kolkata', status = 'delivered' where id = v_id;
    raise exception 'an order was moved into a filed month';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err not like 'MONTH_FILED:%' then raise; end if;
  end;
  -- A restore (the voided order put back as it was) is refused.
  v_snapshot := (select to_jsonb(o) from public.orders o where id = v_order);
  begin
    insert into public.orders select * from jsonb_populate_record(null::public.orders, v_snapshot || jsonb_build_object('id', gen_random_uuid(), 'order_number', 'RT-BOOKS-1'));
    raise exception 'an order of a filed month was brought back';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err not like 'MONTH_FILED:%' then raise; end if;
  end;
  -- What is not about the sale still changes (a note); an order of an open month too.
  update public.orders set customer_note = 'leave at the door' where id = v_order;
  update public.orders set customer_note = 'ring twice' where id = v_id;
  -- The database itself (no person: pushes, pulls, the runner) is not stopped.
  perform set_config('request.jwt.claim.sub', '', true);
  update public.orders set tip = tip where id = v_order;
  update public.orders set total = total where id = v_order;
  -- Only the owner opens it again, with a reason.
  perform set_config('request.jwt.claim.sub', v_ca::text, true);
  begin
    perform public.books_reopen_month(v_last_month, 'mistake');
    raise exception 'the accountant opened a filed month';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  begin
    perform public.books_reopen_month(v_last_month, '');
    raise exception 'opened without a reason';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'REASON_REQUIRED' then raise; end if;
  end;
  perform public.books_reopen_month(v_last_month, 'Filed by mistake: the CA asked');
  update public.orders set total = total + 100 where id = v_order;
  if (select count(*) from public.books_month_log where month = v_last_month) <> 2 then raise exception 'the month log is incomplete'; end if;
  perform set_config('request.jwt.claim.sub', '', true);
  raise notice 'books OK';
end $$;
rollback;
