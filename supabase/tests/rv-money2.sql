-- Review rv-money2 (0182): a store's rider cash counts from the cash build (0171) on. Handovers recorded before it
-- (rider_confirm false: riders are not asked about them either) are not "still at the store": no store alert opens
-- for them, and they cannot be handed to the admin again. Everything is rolled back. Runs after smoke.sql.
\set ON_ERROR_STOP on
begin;

create function pg_temp.act(p_sub uuid, p_role text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', case when p_role is null then '' else json_build_object('role', p_role)::text end, true);
  perform set_config('request.jwt.claim.role', coalesce(p_role, ''), true);
  perform set_config('request.jwt.claim.sub', coalesce(p_sub::text, ''), true);
end;
$$;

do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_staff uuid := (select id from public.profiles where phone = '919999900098');
  v_store uuid;
  v_rider uuid;
  v_new uuid;
  v jsonb;
  v_msg text;
begin
  if v_admin is null or v_staff is null then
    raise exception 'test people missing (run after smoke.sql)';
  end if;
  insert into public.stores (name, code, address, lat, lng, service_radius_m, kind) values ('RV Money Two Store', 'RVM2', 'Market', 21.15, 79.09, 3000, 'dark_store')
  returning id into v_store;
  insert into public.store_members (store_id, user_id, role) values (v_store, v_staff, 'staff');
  insert into auth.users (phone) values ('919999918201') returning id into v_rider;
  update public.profiles set role = 'rider', full_name = 'RVM2 Rider' where id = v_rider;
  -- A month of rider cash the store received before the cash build (Rs 1,000 a day, long handed on the old way).
  insert into public.cash_handovers (store_id, rider_id, amount, received_by, note, created_at, rider_confirm)
  select v_store, v_rider, 100000, v_staff, 'End of shift', now() - make_interval(days => g), false from generate_series(3, 32) g;
  -- Since the build: Rs 500 handed over by the rider 3 days ago (older than the 48-hour store handover time).
  insert into public.cash_handovers (store_id, rider_id, amount, received_by, note, created_at)
  values (v_store, v_rider, 50000, v_staff, 'End of shift', now() - interval '3 days') returning id into v_new;

  if core.store_cash_at(v_store) <> 50000 then
    raise exception 'still at the store: only the cash received since the build (Rs 500), not %', core.store_cash_at(v_store);
  end if;
  perform pg_temp.act(v_admin, 'authenticated');
  v := (select x from jsonb_array_elements(public.cash_overview(v_store)->'stores') x where (x->>'store_id')::uuid = v_store);
  if (v->>'received')::bigint <> 50000 or (v->>'at_store')::bigint <> 50000 or (v->>'late')::bigint <> 50000 or (v->>'over')::boolean then
    raise exception 'Ops > Cash: received, at the store and late count from the build on: %', v;
  end if;
  perform pg_temp.act(null, null);

  perform public.run_cash_checks();
  if exists (select 1 from public.console_alerts where kind = 'cash' and closed_at is null and details->>'what' = 'store_amount' and details->>'key' = v_store::text) then
    raise exception 'no "above the alert amount" for cash received before the build';
  end if;
  if (select (details->>'amount')::bigint from public.console_alerts
       where kind = 'cash' and closed_at is null and details->>'what' = 'store_late' and details->>'key' = v_store::text) is distinct from 50000 then
    raise exception 'store late: only the Rs 500 received since the build: %',
      (select jsonb_agg(details) from public.console_alerts where kind = 'cash' and closed_at is null and details->>'key' = v_store::text);
  end if;

  -- The store hands what it holds; never the old cash again.
  perform pg_temp.act(v_staff, 'authenticated');
  begin
    perform public.staff_record_store_cash(v_store, 60000, 'All of it');
    raise exception 'expected MORE_THAN_AT_STORE';
  exception when others then
    get stacked diagnostics v_msg = message_text;
    if v_msg <> 'MORE_THAN_AT_STORE:50000' then raise exception 'more than the store holds since the build: %', v_msg; end if;
  end;
  perform public.staff_record_store_cash(v_store, 50000, 'Rs 500');
  perform pg_temp.act(null, null);
  perform public.run_cash_checks();
  if exists (select 1 from public.console_alerts where kind = 'cash' and closed_at is null and details->>'what' in ('store_late', 'store_amount')
               and details->>'key' = v_store::text) then
    raise exception 'handed over: the store alerts close';
  end if;
  raise notice 'rv-money2: all checks passed';
end $$;
rollback;
