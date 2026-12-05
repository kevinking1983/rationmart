-- fix-review-ops (fixer "rvops", 0168): the review of the business orders, riders and cash code.
-- 1. The cash a rider carries into the day is everything still with them at midnight (a running balance), in the
--    rider's Today card and on the Console's cash sheet: a handover after midnight of older cash no longer cancels
--    the day before's evening cash.
-- 2. A shop's "Assign riders automatically" box saved through the Console's own path (an upsert, as
--    admin.stores.upsert sends it): it stays on; a new shop, a location becoming a shop and a godown still start off.
-- Each part fails on the code before 0168. Runs after smoke.sql; everything is rolled back.
\set ON_ERROR_STOP on
begin;

create function pg_temp.act(p_sub uuid, p_role text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', case when p_role is null then '' else json_build_object('role', p_role)::text end, true);
  perform set_config('request.jwt.claim.role', coalesce(p_role, ''), true);
  perform set_config('request.jwt.claim.sub', coalesce(p_sub::text, ''), true);
end;
$$;

-- ============================================================ 1. Cash carried into the day
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_store uuid := (select id from public.find_serving_location('dark_store', 12.975, 77.60));
  v_other uuid;
  v_addr uuid := (select id from public.addresses where user_id = (select id from public.profiles where phone = '919999900001') order by created_at limit 1);
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_rider uuid;
  v_p uuid;
  v_o uuid;
  v jsonb;
  r record;
begin
  if v_admin is null or v_store is null or v_addr is null then
    raise exception 'test people missing (run after smoke.sql)';
  end if;
  perform set_config('ration.any_hours', 'on', true);
  perform pg_temp.act(v_admin, 'authenticated');
  -- A rider of their own, so no other test's cash is in their balance.
  insert into auth.users (phone) values ('919999916801') returning id into v_rider;
  update public.profiles set role = 'rider', full_name = 'Fix Ops Rider' where id = v_rider;
  select p.id into v_p from public.products p join public.inventory i on i.product_id = p.id and i.store_id = v_store
   where p.orderable and p.is_active and i.listed and i.quantity - i.reserved > 20 and coalesce(i.price_override, p.price) >= 5000 order by p.name limit 1;
  v_o := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_p, 'quantity', 5)), 'cod', null, 0, null)->>'order_id')::uuid;

  -- The review's case (India time): ₹5,000 cash two days ago at 20:00, handed over yesterday at 01:30,
  -- ₹4,000 cash yesterday at 20:00, not handed over yet.
  insert into public.payments (order_id, provider, method, amount, status, collected_via, collected_by, collected_at)
  values (v_o, 'cod', 'cod', 500000, 'captured', 'cash', v_rider, ((v_today - 2)::timestamp + interval '20 hours') at time zone 'Asia/Kolkata'),
         (v_o, 'cod', 'cod', 400000, 'captured', 'cash', v_rider, ((v_today - 1)::timestamp + interval '20 hours') at time zone 'Asia/Kolkata');
  insert into public.cash_handovers (store_id, rider_id, amount, received_by, note, created_at)
  values (v_store, v_rider, 500000, v_admin, 'After midnight', ((v_today - 1)::timestamp + interval '1 hour 30 minutes') at time zone 'Asia/Kolkata');

  -- The rider's Today card: last night's ₹4,000 is in hand.
  perform pg_temp.act(v_rider, 'authenticated');
  v := public.rider_cash_today();
  if (v->>'carried')::bigint <> 400000 or (v->>'cash_in_hand')::bigint <> 400000 then
    raise exception 'R11 review: last night''s cash is gone from the rider''s In hand (a handover after midnight of older cash cancelled it): %', v;
  end if;
  -- Today's cash sheet, at the location and for all: the rider is on it with ₹4,000 carried and due.
  perform pg_temp.act(v_admin, 'authenticated');
  select * into r from public.cash_reconciliation(v_today, v_store) c where c.rider_id = v_rider;
  if r.rider_id is null or r.cash_carried <> 400000 or r.cash_due <> 400000 then
    raise exception 'R11 review: today''s cash sheet does not carry last night''s cash: %', to_jsonb(r);
  end if;
  select * into r from public.cash_reconciliation(v_today, null) c where c.rider_id = v_rider;
  if r.rider_id is null or r.cash_carried <> 400000 then raise exception 'R11 review: the all-locations sheet: %', to_jsonb(r); end if;
  -- Yesterday's sheet as before: ₹5,000 carried in, ₹5,000 handed over, ₹4,000 collected, ₹4,000 due.
  select * into r from public.cash_reconciliation(v_today - 1, v_store) c where c.rider_id = v_rider;
  if r.cash_carried <> 500000 or r.cash_handed_over <> 500000 or r.cash_collected <> 400000 or r.cash_due <> 400000 then
    raise exception 'R11 review: yesterday''s sheet: %', to_jsonb(r);
  end if;

  -- The handover can be recorded today, and nothing is left due (never a negative Still due).
  perform public.staff_record_handover(v_store, v_rider, 400000, 'Morning handover');
  select * into r from public.cash_reconciliation(v_today, v_store) c where c.rider_id = v_rider;
  if r.cash_due <> 0 or r.cash_handed_over <> 400000 then raise exception 'R11 review: still due after the handover: %', to_jsonb(r); end if;
  perform pg_temp.act(v_rider, 'authenticated');
  if (public.rider_cash_today()->>'cash_in_hand')::bigint <> 0 then raise exception 'R11 review: In hand after handing it all over: %', public.rider_cash_today(); end if;

  -- Per location as before: another location's sheet has none of this rider's cash.
  perform pg_temp.act(v_admin, 'authenticated');
  select id into v_other from public.stores where id <> v_store order by name limit 1;
  if exists (select 1 from public.cash_reconciliation(v_today, v_other) c where c.rider_id = v_rider) then
    raise exception 'R11 review: another location''s sheet shows this rider''s cash';
  end if;
  perform pg_temp.act(null, null);
end $$;

-- ============================================================ 2. The box saved through the Console's upsert
create temp table fxo (shop uuid, dark uuid, godown uuid, new_id uuid);
grant all on fxo to authenticated;
do $$
declare
  v_shop uuid;
  v_dark uuid;
  v_gd uuid;
begin
  insert into public.stores (name, code, address, lat, lng, service_radius_m, kind, delivery_mode, order_mode, opens_at, closes_at, gstin)
  values ('Fix Ops Shop', 'FXOS', 'Market', 25.6, 90.6, 10000, 'retailer', 'ration', 'auto', '00:00', '00:00', '29AAACR1234A1Z5') returning id into v_shop;
  insert into public.stores (name, code, address, lat, lng, service_radius_m, kind, auto_assign_riders)
  values ('Fix Ops Dark', 'FXOD', 'Market', 25.6, 90.6, 3000, 'dark_store', true) returning id into v_dark;
  insert into public.stores (name, code, address, lat, lng, service_radius_m, kind, slot_lead_days, slot_days)
  values ('Fix Ops Godown', 'FXOG', 'Market', 25.6, 90.6, 10000, 'godown', 1, 3) returning id into v_gd;
  if (select auto_assign_riders from public.stores where id = v_shop) then raise exception 'r2: a new shop starts with it off'; end if;
  insert into fxo values (v_shop, v_dark, v_gd, gen_random_uuid());
end $$;

-- As the Console sends it: PostgREST's upsert (insert ... on conflict (id) do update set every sent column),
-- as an admin through the row rules.
select pg_temp.act((select id from public.profiles where phone = '919999900099'), 'authenticated');
set local role authenticated;
-- The admin ticks the box on the existing shop and saves.
insert into public.stores (id, name, code, address, lat, lng, service_radius_m, kind, delivery_mode, order_mode, confirm_minutes, gstin, auto_assign_riders)
select f.shop, 'Fix Ops Shop', 'FXOS', 'Market', 25.6, 90.6, 10000, 'retailer', 'ration', 'auto', 180, '29AAACR1234A1Z5', true from fxo f
on conflict (id) do update set name = excluded.name, code = excluded.code, address = excluded.address, lat = excluded.lat, lng = excluded.lng,
  service_radius_m = excluded.service_radius_m, kind = excluded.kind, delivery_mode = excluded.delivery_mode, order_mode = excluded.order_mode,
  confirm_minutes = excluded.confirm_minutes, gstin = excluded.gstin, auto_assign_riders = excluded.auto_assign_riders;
reset role;
do $$
begin
  if not (select auto_assign_riders from public.stores where id = (select shop from fxo)) then
    raise exception 'r2 review: the Console''s Save (an upsert) cannot switch a shop''s automatic riders on';
  end if;
end $$;

set local role authenticated;
-- Another edit of the same shop (its name) keeps the box as it is.
insert into public.stores (id, name, code, address, lat, lng, kind, gstin, auto_assign_riders)
select f.shop, 'Fix Ops Shop 2', 'FXOS', 'Market', 25.6, 90.6, 'retailer', '29AAACR1234A1Z5', true from fxo f
on conflict (id) do update set name = excluded.name, code = excluded.code, address = excluded.address, lat = excluded.lat, lng = excluded.lng,
  kind = excluded.kind, gstin = excluded.gstin, auto_assign_riders = excluded.auto_assign_riders;
-- A dark store made a shop, with the box ticked: off, as every new shop.
insert into public.stores (id, name, code, address, lat, lng, kind, delivery_mode, order_mode, gstin, auto_assign_riders)
select f.dark, 'Fix Ops Dark', 'FXOD', 'Market', 25.6, 90.6, 'retailer', 'ration', 'auto', '29AAACR1234A1Z5', true from fxo f
on conflict (id) do update set name = excluded.name, kind = excluded.kind, delivery_mode = excluded.delivery_mode, order_mode = excluded.order_mode,
  gstin = excluded.gstin, auto_assign_riders = excluded.auto_assign_riders;
-- A godown with the box ticked: off.
insert into public.stores (id, name, code, address, lat, lng, kind, auto_assign_riders)
select f.godown, 'Fix Ops Godown', 'FXOG', 'Market', 25.6, 90.6, 'godown', true from fxo f
on conflict (id) do update set name = excluded.name, kind = excluded.kind, auto_assign_riders = excluded.auto_assign_riders;
-- A new shop saved through the same upsert (no row with its id yet), with the box ticked: off.
insert into public.stores (id, name, code, address, lat, lng, service_radius_m, kind, delivery_mode, order_mode, opens_at, closes_at, gstin, auto_assign_riders)
select f.new_id, 'Fix Ops New', 'FXON', 'Market', 25.6, 90.6, 10000, 'retailer', 'ration', 'auto', '00:00', '00:00', '29AAACR1234A1Z5', true from fxo f
on conflict (id) do update set name = excluded.name, auto_assign_riders = excluded.auto_assign_riders;
reset role;
do $$
declare
  f fxo%rowtype;
begin
  select * into f from fxo;
  if not (select auto_assign_riders from public.stores where id = f.shop) then raise exception 'r2 review: another edit of the shop switched its automatic riders off'; end if;
  if (select auto_assign_riders from public.stores where id = f.dark) then raise exception 'r2 review: a location becoming a shop starts with it off'; end if;
  if (select auto_assign_riders from public.stores where id = f.godown) then raise exception 'r2 review: a godown stays off'; end if;
  if (select auto_assign_riders from public.stores where id = f.new_id) then raise exception 'r2 review: a new shop starts with it off'; end if;
  -- Plain updates as before (fix-b2b's path): a shop can be switched on, a godown cannot.
  update public.stores set auto_assign_riders = false where id = f.shop;
  update public.stores set auto_assign_riders = true where id = f.shop;
  if not (select auto_assign_riders from public.stores where id = f.shop) then raise exception 'r2: a plain update of a shop'; end if;
end $$;
select pg_temp.act(null, null);

rollback;
