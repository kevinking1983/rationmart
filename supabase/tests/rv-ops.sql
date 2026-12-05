-- rv-ops (0183; review of the 5 Dec 2026 evening pause, stock and operations):
-- 1. Units arriving on a transfer sheet are never refused because the store they arrive at is already below
--    what its open orders hold: the receiving store confirms them, and a gap on a sheet the admin sent from
--    held stock can be settled "went back to the sender". The batches still hold the count.
-- 2. The riders' online log counts a rider online only while the app is heard from (within 10 minutes), as
--    assignment and the busy rule do: a rider whose phone went quiet stops counting 10 minutes after the last
--    position; when heard from again the gap is logged; an "offline" switch after a silence is logged at it.
-- Runs after smoke.sql; everything is rolled back.
\set ON_ERROR_STOP on
begin;

create function pg_temp.act(p_sub uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', case when p_sub is null then '' else '{"role":"authenticated"}' end, true);
  perform set_config('request.jwt.claim.role', case when p_sub is null then '' else 'authenticated' end, true);
  perform set_config('request.jwt.claim.sub', coalesce(p_sub::text, ''), true);
end;
$$;

-- ============================================================ 1. Transfers into a store below what is held
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_b uuid := (select id from public.find_serving_location('dark_store', 12.975, 77.60));
  v_a uuid := (select id from public.stores where code = 'GD01');
  v_staff_b uuid;
  p uuid;
  v_sheet uuid;
  v_line uuid;
  v jsonb;
begin
  if v_admin is null or v_b is null or v_a is null then
    raise exception 'test people missing (run after smoke.sql)';
  end if;
  perform set_config('ration.any_hours', 'on', true);
  insert into auth.users (phone) values ('919999918301') returning id into v_staff_b;
  update public.profiles set role = 'store_staff', full_name = 'Rv Ops B Staff' where id = v_staff_b;
  insert into public.store_members (store_id, user_id, role) values (v_b, v_staff_b, 'staff');
  select pr.id into p from public.products pr join public.inventory i on i.product_id = pr.id and i.store_id = v_a
   where pr.is_active and pr.group_id is null and pr.owner_store_id is null order by pr.name, pr.id limit 1;
  if p is null then raise exception 'no item at the godown'; end if;

  perform pg_temp.act(v_admin);
  perform public.staff_count_stock(v_a, p, 20, 'rv-ops test');
  perform public.staff_count_stock(v_b, p, 0, 'rv-ops test');
  -- Open orders hold 5 at B (it ran out after the customers ordered) and 18 at the godown.
  update public.inventory set reserved = 5 where store_id = v_b and product_id = p;
  update public.inventory set reserved = 18 where store_id = v_a and product_id = p;

  -- (a) The godown sends 3 to fix B: B's staff confirm all 3 although B is still below what is held.
  v_sheet := public.staff_send_transfer(v_a, v_b, jsonb_build_array(jsonb_build_object('product_id', p, 'quantity', 3)), 'rv-ops a');
  select id into v_line from public.stock_transfer_lines where transfer_id = v_sheet;
  perform pg_temp.act(v_staff_b);
  v := public.staff_confirm_transfer(v_sheet, jsonb_build_array(jsonb_build_object('line_id', v_line, 'received', 3)));
  if v->>'status' <> 'received' then raise exception '1a: %', v; end if;
  if (select quantity from public.inventory where store_id = v_b and product_id = p) <> 3 then
    raise exception '1a: B should have 3, has %', (select quantity from public.inventory where store_id = v_b and product_id = p);
  end if;

  -- (b) The admin sends the godown's remaining 17 (forced, below the 18 held): B counts 12, and the 5 short
  --     went back to the godown. Settling it puts them back there although the godown is below what is held.
  perform pg_temp.act(v_admin);
  v_sheet := public.staff_send_transfer(v_a, v_b, jsonb_build_array(jsonb_build_object('product_id', p, 'quantity', 17)), 'rv-ops b');
  select id into v_line from public.stock_transfer_lines where transfer_id = v_sheet;
  if (select quantity from public.inventory where store_id = v_a and product_id = p) <> 0 then raise exception '1b: the godown should be empty'; end if;
  perform public.staff_confirm_transfer(v_sheet, jsonb_build_array(jsonb_build_object('line_id', v_line, 'received', 12)));
  perform public.admin_settle_transfer_gap(v_line, 'returned', 'came back on the van');
  if (select quantity from public.inventory where store_id = v_a and product_id = p) <> 5
     or (select quantity from public.inventory where store_id = v_b and product_id = p) <> 15 then
    raise exception '1b: godown %, B % (want 5 and 15)', (select quantity from public.inventory where store_id = v_a and product_id = p),
      (select quantity from public.inventory where store_id = v_b and product_id = p);
  end if;
  if (select gap_outcome from public.stock_transfer_lines where id = v_line) <> 'returned'
     or exists (select 1 from public.stock_transfer_batches where line_id = v_line and quantity_left > 0) then
    raise exception '1b: the line is not settled';
  end if;
  -- Nothing moved twice: the batches hold the count at both places.
  if exists (select 1 from public.inventory i where i.product_id = p and i.store_id in (v_a, v_b)
              and i.quantity <> coalesce((select sum(quantity_left) from public.stock_batches b where b.store_id = i.store_id and b.product_id = i.product_id), 0)) then
    raise exception '1: batches do not hold the count';
  end if;
  perform pg_temp.act(null);
end $$;

-- ============================================================ 2. The online log follows "heard from in 10 minutes"
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_ds uuid;
  v_r uuid;
  d date := core.ist_today() - 3;
  v jsonb;
  hrs integer[];
begin
  insert into public.stores (name, code, address, lat, lng, service_radius_m, kind, opens_at, closes_at)
  values ('Rv Ops Store', 'RVO1', '1 Quiet Road', 24.10, 71.10, 5000, 'dark_store', '00:00', '00:00') returning id into v_ds;
  insert into auth.users (phone) values ('919999918302') returning id into v_r;
  update public.profiles set role = 'rider', full_name = 'Quiet Rider' where id = v_r;
  insert into public.store_members (store_id, user_id, role) values (v_ds, v_r, 'delivery');
  -- Online since 09:00 on day d; the phone was last heard from at 12:00 that day (then it died; no "offline").
  perform set_config('session_replication_role', 'replica', true);
  insert into public.rider_locations (rider_id, lat, lng, is_online, updated_at)
  values (v_r, 24.10, 71.10, true, core.ist_day_start(d) + interval '12 hours');
  insert into public.rider_online_log (rider_id, online, at) values (v_r, true, core.ist_day_start(d) + interval '9 hours');
  perform set_config('session_replication_role', 'origin', true);

  perform pg_temp.act(v_admin);
  v := public.admin_online_log(d, v_ds);
  select array_agg((h->>'riders')::int order by (h->>'hour')::int) into hrs from jsonb_array_elements(v->'hours') h;
  -- Hours 9 to 12 (12:00-12:10 counts in hour 12); none after.
  if hrs[10] <> 1 or hrs[13] <> 1 or hrs[14] <> 0 or hrs[24] <> 0 or hrs[9] <> 0 then
    raise exception '2: day d hours %', hrs;
  end if;
  if (v->'hours'->12->>'avg_online')::numeric <> 0.2 then raise exception '2: hour 12 online %', v->'hours'->12; end if;
  -- The next day it is not online at all.
  v := public.admin_online_log(d + 1, v_ds);
  if exists (select 1 from jsonb_array_elements(v->'hours') h where coalesce((h->>'riders')::int, 0) > 0) or (v->'totals'->>'riders')::int <> 0 then
    raise exception '2: day d+1 %', v->'hours';
  end if;

  -- Heard from again now: the silence is logged (offline at 12:10 on day d, online now).
  perform pg_temp.act(v_r);
  perform public.rider_update_location(24.1001, 71.1001);
  if (select array_agg(online order by at, id) from public.rider_online_log where rider_id = v_r) <> array[true, false, true]
     or (select max(at) from public.rider_online_log where rider_id = v_r and online) <> now() or
     (select at from public.rider_online_log where rider_id = v_r and not online) <> core.ist_day_start(d) + interval '12 hours 10 minutes' then
    raise exception '2: gap not logged: %', (select jsonb_agg(to_jsonb(l) order by at, id) from public.rider_online_log l where rider_id = v_r);
  end if;
  -- An ordinary position (heard from within 10 minutes) logs nothing.
  perform public.rider_update_location(24.1002, 71.1002);
  if (select count(*) from public.rider_online_log where rider_id = v_r) <> 3 then raise exception '2: a position was logged'; end if;

  -- Quiet again for an hour, then "offline": logged at the silence (last position + 10 minutes).
  update public.rider_locations set updated_at = now() - interval '1 hour' where rider_id = v_r;
  perform public.rider_set_online(false);
  if (select at from public.rider_online_log where rider_id = v_r and not online order by at desc, id desc limit 1) <> now() - interval '50 minutes'
     or (select count(*) from public.rider_online_log where rider_id = v_r) <> 4 then
    raise exception '2: offline after a silence: %', (select jsonb_agg(to_jsonb(l) order by at, id) from public.rider_online_log l where rider_id = v_r);
  end if;
  -- Back online at once: an ordinary switch, logged now.
  perform public.rider_set_online(true, 24.10, 71.10);
  if (select array_agg(online order by id) from public.rider_online_log where rider_id = v_r) <> array[true, false, true, false, true] then
    raise exception '2: switches %', (select jsonb_agg(to_jsonb(l) order by at, id) from public.rider_online_log l where rider_id = v_r);
  end if;
  perform pg_temp.act(null);
end $$;

rollback;
