-- Runs after smoke.sql. Order numbers from day one and the pieces pushed orders fit with (0090). Rolled back.
-- A. The secret rule: a permutation of 12 digits for any key, undone with the same key; the shown
--    number is <prefix><yy>-<12 digits>; decoded back to count and decimal.
-- B. A real order takes the next hidden count (decimal 000); numbers are not in sequence on screen.
-- C. Console 2 creating an order (ration.order_fitted on): the latest real order's count, the next
--    decimal (001, 002); a fitted order does not move the count; a restore keeps its number and count.
-- D. The key: a database without one refuses to number (ORDER_NUMBER_KEY_MISSING); a different key
--    once orders carry numbers is refused (NUMBER_KEY_CHANGED); the same key is fine; bad keys refused.
-- E. Nobody but the database owner reads the key, the counts or the rule (no API role can call them).
-- F. Decimal Influx IDs for deliveries a push makes; the markers exist and start empty.
-- G. ai_redact keeps the new order numbers away from the phone rule.
\set ON_ERROR_STOP on
begin;
do $$
declare
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_rt uuid := (select id from public.stores where code = 'RT01');
  v_rc uuid := (select id from public.stores where code = 'RC01');
  v_brand uuid := public.default_brand_id();
  v_key bytea := core.number_key();
  v_count bigint;
  v_a uuid;
  v_b uuid;
  v_c uuid;
  v_f1 uuid;
  v_f2 uuid;
  v_n text;
  v_err text;
  v_snap jsonb;
  r record;
begin
  -- A. The rule.
  if (select count(distinct core.number_permute(x)) from generate_series(0, 4999) x) <> 5000 then raise exception 'the rule is not one to one'; end if;
  if exists (select 1 from generate_series(0, 4999) x where core.number_permute(core.number_permute(x), true) <> x) then raise exception 'the rule does not undo'; end if;
  if core.number_permute(999999999999, false, decode(repeat('01', 32), 'hex')) = core.number_permute(999999999999, false, decode(repeat('02', 32), 'hex')) then
    raise exception 'two keys gave the same number';
  end if;
  if core.number_permute(core.number_permute(123456789012, false, decode(repeat('01', 32), 'hex')), true, decode(repeat('01', 32), 'hex')) <> 123456789012 then
    raise exception 'the rule does not undo at the top of the range';
  end if;
  v_n := core.order_display_number(v_brand, 203, 1, now());
  if v_n !~ '^RT[0-9]{14}$' then raise exception 'shown number shape: %', v_n; end if;
  select * into r from core.order_number_decode(v_n);
  if r.order_count <> 203 or r.order_decimal <> 1 then raise exception 'decoded % as %.%', v_n, r.order_count, r.order_decimal; end if;
  if exists (select 1 from core.order_number_decode('RT260100001')) or exists (select 1 from core.order_number_decode(substr(v_n, 1, 4) || '-' || substr(v_n, 5))) then
    raise exception 'a number in another shape decoded';
  end if;
  begin
    perform core.order_display_number(v_brand, 1, 1000, now());
    raise exception 'a decimal above 999 was taken';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'BAD_REQUEST' then raise; end if;
  end;

  -- B. Real orders: the next count, decimal 000.
  v_count := (select last_value from core.order_counter);
  if v_count <> (select coalesce(max(order_count), 0) from core.order_counts) then raise exception 'the counter is not at the last count'; end if;
  if exists (select 1 from public.orders o where not exists (select 1 from core.order_counts c where c.order_id = o.id)) then
    raise exception 'an existing order has no count';
  end if;
  insert into public.orders (user_id, store_id, address_snapshot, status, payment_method, subtotal, total, business_snapshot, created_at)
  values (v_user, v_rt, '{}'::jsonb, 'awaiting_confirmation', 'cod', 0, 0, '{"business_name":"Fit Cafe"}'::jsonb, now() - interval '3 hours') returning id into v_a;
  insert into public.orders (user_id, store_id, address_snapshot, status, payment_method, subtotal, total, business_snapshot, created_at)
  values (v_user, v_rt, '{}'::jsonb, 'awaiting_confirmation', 'cod', 0, 0, '{"business_name":"Fit Cafe"}'::jsonb, now() - interval '1 hour') returning id into v_b;
  if (select order_count || '.' || order_decimal from core.order_counts where order_id = v_a) <> (v_count + 1) || '.0'
     or (select order_count || '.' || order_decimal from core.order_counts where order_id = v_b) <> (v_count + 2) || '.0' then
    raise exception 'real orders did not take the next counts';
  end if;
  if (select order_number from public.orders where id = v_a) !~ '^RT[0-9]{14}$' then raise exception 'new order number shape'; end if;
  if (select order_number from public.orders where id = v_a) = core.order_display_number(v_brand, v_count + 1, 0, now()) is not true then
    raise exception 'the shown number is not the rule''s';
  end if;
  if (select (substr(a.order_number, 6)::bigint + 1)::text = substr(b.order_number, 6) from public.orders a, public.orders b where a.id = v_a and b.id = v_b) then
    raise exception 'shown numbers run in sequence';
  end if;

  -- C. Console 2 creating orders: fitted after the latest real order at their time.
  perform set_config('ration.order_fitted', 'on', true);
  insert into public.orders (user_id, store_id, address_snapshot, status, payment_method, subtotal, total, business_snapshot, created_at)
  values (v_user, v_rt, '{}'::jsonb, 'awaiting_confirmation', 'cod', 0, 0, '{"business_name":"Fit Cafe"}'::jsonb, now() - interval '2 hours') returning id into v_f1;
  insert into public.orders (user_id, store_id, address_snapshot, status, payment_method, subtotal, total, business_snapshot, created_at)
  values (v_user, v_rt, '{}'::jsonb, 'awaiting_confirmation', 'cod', 0, 0, '{"business_name":"Fit Cafe"}'::jsonb, now() - interval '90 minutes') returning id into v_f2;
  perform set_config('ration.order_fitted', '', true);
  if (select order_count || '.' || order_decimal from core.order_counts where order_id = v_f1) <> (v_count + 1) || '.1'
     or (select order_count || '.' || order_decimal from core.order_counts where order_id = v_f2) <> (v_count + 1) || '.2' then
    raise exception 'fitted orders: % and %', (select order_count || '.' || order_decimal from core.order_counts where order_id = v_f1), (select order_count || '.' || order_decimal from core.order_counts where order_id = v_f2);
  end if;
  if (select last_value from core.order_counter) <> v_count + 2 then raise exception 'a fitted order moved the count'; end if;
  select * into r from core.order_number_decode((select order_number from public.orders where id = v_f2));
  if r.order_count <> v_count + 1 or r.order_decimal <> 2 then raise exception 'a fitted number does not decode'; end if;
  select * into r from core.fitted_order_slot(now() - interval '4 hours');
  if r.order_count >= v_count + 1 then raise exception 'a slot before the order went after it'; end if;
  -- A restore brings its number: it keeps it and gets its count back from it.
  v_snap := to_jsonb((select o from public.orders o where o.id = v_f2));
  delete from public.orders where id = v_f2;
  if exists (select 1 from core.order_counts where order_id = v_f2) then raise exception 'the count stayed without its order'; end if;
  insert into public.orders select * from jsonb_populate_record(null::public.orders, v_snap);
  if (select order_count || '.' || order_decimal from core.order_counts where order_id = v_f2) <> (v_count + 1) || '.2'
     or (select order_number from public.orders where id = v_f2) <> v_snap ->> 'order_number' then
    raise exception 'a restored order lost its number or count';
  end if;
  -- A real order after them takes the next count again.
  insert into public.orders (user_id, store_id, address_snapshot, status, payment_method, subtotal, total, business_snapshot)
  values (v_user, v_rt, '{}'::jsonb, 'awaiting_confirmation', 'cod', 0, 0, '{"business_name":"Fit Cafe"}'::jsonb) returning id into v_c;
  if (select order_count from core.order_counts where order_id = v_c) <> v_count + 3 then raise exception 'the count did not carry on'; end if;

  -- D. The key.
  if core.set_number_key(encode(v_key, 'hex')) <> 'same' then raise exception 'the same key was not taken as the same'; end if;
  begin
    perform core.set_number_key(repeat('cd', 32));
    raise exception 'another key was taken after orders were numbered';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'NUMBER_KEY_CHANGED' then raise; end if;
  end;
  foreach v_n in array array['', 'abc', repeat('zz', 32), repeat('ab', 31)] loop
    begin
      perform core.set_number_key(v_n);
      raise exception 'a bad key was taken: %', v_n;
    exception when raise_exception then
      get stacked diagnostics v_err = message_text;
      if v_err <> 'NUMBER_KEY_INVALID' then raise; end if;
    end;
  end loop;
  begin
    delete from core.number_keys;
    insert into public.orders (user_id, store_id, address_snapshot, status, payment_method, subtotal, total, business_snapshot)
    values (v_user, v_rt, '{}'::jsonb, 'awaiting_confirmation', 'cod', 0, 0, '{"business_name":"Fit Cafe"}'::jsonb);
    raise exception 'an order was numbered without a key';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'ORDER_NUMBER_KEY_MISSING' then raise; end if;
  end;
  if core.number_key() <> v_key then raise exception 'the key was not kept'; end if;

  -- E. Only the database owner.
  for r in select p.oid::regprocedure as f from pg_proc p
            where p.oid in ('core.number_key()'::regprocedure, 'core.set_number_key(text)'::regprocedure, 'core.number_permute(bigint, boolean, bytea)'::regprocedure,
                            'core.order_display_number(uuid, bigint, integer, timestamptz)'::regprocedure, 'core.order_number_decode(text)'::regprocedure,
                            'core.fitted_order_slot(timestamptz)'::regprocedure, 'core.fitted_influx_id(uuid, timestamptz)'::regprocedure,
                            'core.next_order_count()'::regprocedure) loop
    if has_function_privilege('anon', r.f, 'execute') or has_function_privilege('authenticated', r.f, 'execute') or has_function_privilege('service_role', r.f, 'execute') then
      raise exception '% can be called through the API', r.f;
    end if;
  end loop;
  if has_table_privilege('authenticated', 'core.number_keys', 'select') or has_table_privilege('service_role', 'core.number_keys', 'select')
     or has_table_privilege('authenticated', 'core.order_counts', 'select') or has_table_privilege('anon', 'core.order_counter', 'select') then
    raise exception 'the key or the counts can be read through the API';
  end if;

  -- F. Decimal Influx IDs.
  insert into public.stock_movements (store_id, product_id, kind, quantity, quantity_after, influx_id, created_at)
  values (v_rc, (select id from public.products where not is_basin limit 1), 'intake', 1, 1, 'INRC01' || to_char(now() at time zone 'Asia/Kolkata', 'YYMM') || '99777', now());
  v_n := core.fitted_influx_id(v_rc, now());
  if v_n <> 'INRC01' || to_char(now() at time zone 'Asia/Kolkata', 'YYMM') || '99777D001' then raise exception 'fitted Influx ID: %', v_n; end if;
  insert into public.stock_movements (store_id, product_id, kind, quantity, quantity_after, influx_id, made_by_push, created_at)
  values (v_rc, (select id from public.products where not is_basin limit 1), 'intake', 1, 2, v_n, 1, now() - interval '20 hours');
  if core.fitted_influx_id(v_rc, now()) not like '%99777D002' then raise exception 'the next fitted Influx ID: %', core.fitted_influx_id(v_rc, now()); end if;
  if core.fitted_influx_id(v_rc, now() - interval '30 days') !~ '0000D001$|D00[0-9]$' then raise exception 'fitted Influx ID with no delivery before'; end if;
  if exists (select 1 from public.inventory where listed_by_push is not null) or exists (select 1 from public.products where listed_by_push is not null) then
    raise exception 'markers are not empty';
  end if;

  -- G. Redaction.
  v_n := (select order_number from public.orders where id = v_a);
  if public.ai_redact('where is ' || v_n || ' call 9848022338') <> 'where is ' || v_n || ' call [number]' then raise exception 'redaction cut up %', v_n; end if;
  if public.ai_redact('rt 26 4829 1036 5571 please') <> 'RT26482910365571 please' then raise exception 'a spoken new number'; end if;
  if public.ai_redact('where is RT26-482910365571') <> 'where is RT26482910365571' then raise exception 'a number typed with a hyphen'; end if;
  if public.ai_redact('call 98480 22338') <> 'call [number]' then raise exception 'phones are still redacted'; end if;
end $$;
rollback;
