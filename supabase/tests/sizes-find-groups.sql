-- Runs after the other tests (0107). Sizes > Find groups in steps: admin_sizes_propose(p_max_ms)
-- stops making loose groups once its time is up (always at least one a step), says how many are
-- left, makes the branded groups only once no loose item is left and the step still has time, and
-- says done. Stepping gives exactly the groups (and basin stock) that one call without a limit
-- gives. Refusals: a step of 0 ms, a customer, no login. Everything here is rolled back.
\set ON_ERROR_STOP on
begin;

create function pg_temp.find_groups_print() returns text language sql as $$
  select md5(coalesce((select string_agg(concat_ws('|', p.slug, g.name, g.kind, g.status, g.loose_kind, g.base_unit, d.slug, b.slug,
                                                   p.size_amount, p.size_unit, p.size_sort, p.packed_by), ',' order by p.slug)
                         from public.products p join public.product_groups g on g.id = p.group_id
                         left join public.products d on d.id = g.default_product_id
                         left join public.products b on b.id = g.basin_product_id), '')
             || coalesce((select string_agg(concat_ws('|', b.slug, i.store_id, i.quantity, i.reserved), ',' order by b.slug, i.store_id)
                            from public.inventory i join public.products b on b.id = i.product_id where b.is_basin), ''));
$$;

-- 1. Steps give the same groups as one call
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_total integer;
  v_res jsonb;
  v_left integer;
  v_stepped text;
  v_once text;
  v_steps integer := 0;
  v_loose integer := 0;
  v_branded integer := 0;
begin
  if v_admin is null then raise exception 'test data missing (run after smoke.sql)'; end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  select count(*) into v_total from core.sizes_loose_candidates();
  if v_total < 10 then raise exception 'the seed should have loose items to group, found %', v_total; end if;
  begin
    -- A 1 ms step makes exactly one loose group (making one takes longer than that).
    v_left := v_total;
    for i in 1..3 loop
      v_res := public.admin_sizes_propose(1);
      if (v_res->>'loose_groups')::int <> 1 or (v_res->>'loose_left')::int <> v_left - 1 or (v_res->>'done')::boolean
         or (v_res->>'branded_proposed')::int <> 0 then
        raise exception 'step % of 1 ms: %, expected one loose group and % left', i, v_res, v_left - 1;
      end if;
      v_left := v_left - 1;
      v_loose := v_loose + 1;
    end loop;
    loop
      v_res := public.admin_sizes_propose(300);
      v_steps := v_steps + 1;
      v_loose := v_loose + (v_res->>'loose_groups')::int;
      v_branded := v_branded + (v_res->>'branded_proposed')::int;
      if (v_res->>'loose_groups')::int = 0 and not (v_res->>'done')::boolean then
        raise exception 'a step made nothing and is not done: %', v_res;
      end if;
      exit when (v_res->>'done')::boolean;
      if v_steps > 1000 then raise exception 'Find groups never said done'; end if;
    end loop;
    if v_loose <> v_total or v_branded < 5 or (v_res->>'loose_left')::int <> 0 then
      raise exception 'steps made % loose groups of %, % branded', v_loose, v_total, v_branded;
    end if;
    -- Pressing again finds nothing new and is done at once.
    v_res := public.admin_sizes_propose(300);
    if v_res <> '{"done": true, "loose_left": 0, "loose_groups": 0, "loose_products": 0, "branded_proposed": 0}'::jsonb then
      raise exception 'pressing again should find nothing: %', v_res;
    end if;
    v_stepped := pg_temp.find_groups_print();
    raise exception 'UNDO_STEPS';
  exception when raise_exception then
    if sqlerrm <> 'UNDO_STEPS' then raise; end if;
  end;
  if exists (select 1 from public.product_groups) then raise exception 'the stepped run should have been undone'; end if;
  begin
    v_res := public.admin_sizes_propose();
    if not (v_res->>'done')::boolean or (v_res->>'loose_groups')::int <> v_total or (v_res->>'branded_proposed')::int <> v_branded then
      raise exception 'one call without a limit: %, expected % loose and % branded', v_res, v_total, v_branded;
    end if;
    v_once := pg_temp.find_groups_print();
    raise exception 'UNDO_ONCE';
  exception when raise_exception then
    if sqlerrm <> 'UNDO_ONCE' then raise; end if;
  end;
  if v_stepped is distinct from v_once then
    raise exception 'steps and one call made different groups';
  end if;
  raise notice 'Find groups in % steps = in one call OK', v_steps + 3;
end $$;

-- 2. Branded groups wait for a step with time once the last loose item is done
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_res jsonb;
  v_n integer;
begin
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  -- Only two loose items left to group (the others off sale for this test).
  update public.products set is_active = false
   where id in (select unnest(c.ids) from (select ids from core.sizes_loose_candidates() offset 2) c);
  if (select count(*) from core.sizes_loose_candidates()) <> 2 then raise exception 'setup: expected two loose items'; end if;
  v_res := public.admin_sizes_propose(1);
  if (v_res->>'loose_groups')::int <> 1 or (v_res->>'loose_left')::int <> 1 or (v_res->>'done')::boolean then raise exception 'step 1: %', v_res; end if;
  v_res := public.admin_sizes_propose(1);
  if (v_res->>'loose_groups')::int <> 1 or (v_res->>'loose_left')::int <> 0 or (v_res->>'done')::boolean or (v_res->>'branded_proposed')::int <> 0 then
    raise exception 'step 2 (time up after the last loose item): %', v_res;
  end if;
  if exists (select 1 from public.product_groups where kind = 'branded') then raise exception 'branded groups made too early'; end if;
  v_res := public.admin_sizes_propose(1);
  if (v_res->>'loose_groups')::int <> 0 or (v_res->>'branded_proposed')::int < 5 or not (v_res->>'done')::boolean then
    raise exception 'step 3 (the branded groups): %', v_res;
  end if;
  select count(*) into v_n from public.product_groups where kind = 'branded' and status = 'proposed';
  if v_n <> (v_res->>'branded_proposed')::int then raise exception 'branded count % but % groups', v_res->>'branded_proposed', v_n; end if;
  -- Every branded group: a default size of its own, size order set, two or more sizes.
  if exists (select 1 from public.product_groups g where g.kind = 'branded'
              and (g.default_product_id is null or not exists (select 1 from public.products p where p.id = g.default_product_id and p.group_id = g.id)
                   or (select count(*) from public.products p where p.group_id = g.id) < 2
                   or exists (select 1 from public.products p where p.group_id = g.id and p.size_sort is null))) then
    raise exception 'a branded group is missing its default size or sizes';
  end if;
  raise notice 'branded groups after the loose ones OK';
end $$;

-- 3. Refusals
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
begin
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  begin
    perform public.admin_sizes_propose(0);
    raise exception 'expected BAD_REQUEST';
  exception when others then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', (select id from public.profiles where phone = '919999900001')::text, true);
  begin
    perform public.admin_sizes_propose(2000);
    raise exception 'expected FORBIDDEN';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  if has_function_privilege('anon', 'public.admin_sizes_propose(integer)', 'execute')
     or not has_function_privilege('authenticated', 'public.admin_sizes_propose(integer)', 'execute')
     or has_function_privilege('authenticated', 'core.sizes_loose_candidates()', 'execute')
     or has_function_privilege('authenticated', 'core.sizes_propose_branded(uuid)', 'execute') then
    raise exception 'who may call Find groups is wrong';
  end if;
  if (select count(*) from pg_proc where proname = 'admin_sizes_propose') <> 1 then
    raise exception 'the old admin_sizes_propose() should be gone';
  end if;
  raise notice 'Find groups refusals OK';
end $$;
rollback;
