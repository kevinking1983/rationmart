-- hunt-server (0137): the bug hunt's server fixes. Runs after smoke.sql. Everything rolled back.
-- A. The stock registers come whole: with more than 1,000 lines (the API's row limit for a list),
--    stock_register_rows holds every line, the same lines in the same order as the registers, with
--    the registers' own checks (a customer is refused, anon cannot call it, an unknown view is refused).
\set ON_ERROR_STOP on
begin;
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_store uuid := (select id from public.stores where kind = 'dark_store' order by created_at limit 1);
  v_dal uuid := (select id from public.products where slug = 'toor-dal');
  v_day date := (now() at time zone 'Asia/Kolkata')::date;
  v_rows jsonb;
  v_n integer;
  v_seen boolean;
begin
  if v_admin is null or v_user is null or v_store is null or v_dal is null then
    raise exception 'test data missing (run after smoke.sql)';
  end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  for i in 1..1105 loop
    perform public.staff_record_stock(v_store, v_dal, 'intake', 1, 'hunt-server ' || i, 'HS-' || i, 5000);
  end loop;

  v_n := (select count(*) from public.stock_inward_register(v_day, v_day, v_store, v_dal));
  if v_n < 1105 then
    raise exception 'the inward register itself has % lines, expected at least 1105', v_n;
  end if;
  v_rows := public.stock_register_rows('inward', v_day, v_day, v_store, v_dal);
  if jsonb_typeof(v_rows) <> 'array' or jsonb_array_length(v_rows) <> v_n then
    raise exception 'A. every inward line in one value: % of %', jsonb_array_length(v_rows), v_n;
  end if;
  -- The same lines in the same order (newest first), with the cost the admin may see.
  if (select array_agg(r.movement_id order by r.ordinality) from public.stock_inward_register(v_day, v_day, v_store, v_dal) with ordinality r)
     is distinct from (select array_agg((x->>'movement_id')::uuid order by o) from jsonb_array_elements(v_rows) with ordinality j(x, o)) then
    raise exception 'A. not the same lines in the same order as the inward register';
  end if;
  if (v_rows->0->>'unit_cost') is null or v_rows->0->>'note' is null or v_rows->0 ? 'ordinality' then
    raise exception 'A. a line as the register answers it (cost for an admin, no extra keys): %', v_rows->0;
  end if;
  if jsonb_array_length(public.stock_register_rows('outward', v_day, v_day, v_store, v_dal))
     <> (select count(*) from public.stock_outward_register(v_day, v_day, v_store, v_dal)) then
    raise exception 'A. outward: not every line';
  end if;
  v_rows := public.stock_register_rows('net', v_day, v_day, null, null);
  if jsonb_array_length(v_rows) <> (select count(*) from public.stock_net_register(v_day, v_day, null, null))
     or not exists (select 1 from jsonb_array_elements(v_rows) x where (x->>'product_id')::uuid = v_dal and (x->>'store_id')::uuid = v_store and (x->>'inward')::int >= 1105) then
    raise exception 'A. net: not every item, or the item''s 1105 in missing';
  end if;
  if jsonb_array_length(public.stock_register_rows('inward', v_day - 400, v_day - 400, v_store, v_dal)) <> 0 then
    raise exception 'A. an empty register is an empty list';
  end if;

  begin
    perform public.stock_register_rows('everything', v_day, v_day, v_store, null);
    raise exception 'A. an unknown view was answered';
  exception when others then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;

  -- A customer: the registers' own check refuses.
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  v_seen := false;
  begin
    perform public.stock_register_rows('inward', v_day, v_day, v_store, null);
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
    v_seen := true;
  end;
  if not v_seen then
    raise exception 'A. a customer read the stock register';
  end if;

  if has_function_privilege('anon', 'public.stock_register_rows(text, date, date, uuid, uuid)', 'execute')
     or not has_function_privilege('authenticated', 'public.stock_register_rows(text, date, date, uuid, uuid)', 'execute') then
    raise exception 'A. grants: only logged-in people (the registers check who)';
  end if;
  raise notice 'A. stock registers whole OK';
end $$;
rollback;
