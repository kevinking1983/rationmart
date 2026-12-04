-- Runs after smoke.sql. Store control (0066) and the admins' two-step login (0067). Rolled back.
-- A. Open, closed by hours, closed now by an admin or by the shop; only an admin opens what an admin
--    closed; ordering keeps the hours; customers see a closed location as closed; the open/close
--    log has every change, the hours' own openings and closings too.
-- B. An admin with an authenticator whose session has not passed the second step (aal claim not
--    aal2) is refused admin work; the database and Console 2's service (no aal claim) are not.
\set ON_ERROR_STOP on
begin;
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_staff uuid := (select id from public.profiles where phone = '919999900098');
  v_partner uuid := (select id from public.profiles where phone = '919999900097');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_shop uuid := (select s.id from public.stores s join public.store_members m on m.store_id = s.id
                   where m.user_id = (select id from public.profiles where phone = '919999900097') and m.role = 'owner' and s.kind = 'retailer' limit 1);
  v_test uuid := (select id from public.stores where code = 'TEST01');
  v_a uuid;
  v_b uuid;
  v_addr uuid;
  v_product uuid;
  v_order uuid;
  v_now time := (now() at time zone 'Asia/Kolkata')::time;
  v_state text;
  v_n integer;
  v_err text;
  v_row record;
begin
  if v_admin is null or v_staff is null or v_partner is null or v_user is null or v_shop is null or v_test is null then
    raise exception 'test people or stores missing (run after smoke.sql)';
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);

  -- Two dark stores of our own far from everything else (A nearer the address than B), and the
  -- nationwide test store closed so they are the only ones serving there.
  update public.stores set is_open = false where id = v_test;
  insert into public.stores (name, code, address, lat, lng, service_radius_m) values ('Control A', 'CTLA', 'A', 25.0, 85.0, 3000) returning id into v_a;
  insert into public.stores (name, code, address, lat, lng, service_radius_m) values ('Control B', 'CTLB', 'B', 25.009, 85.0, 3000) returning id into v_b;
  if (select opens_at = closes_at from public.stores where id = v_a) is not true then
    raise exception 'a location added without hours should be open all day';
  end if;
  if public.store_state(true, null, '00:00', '00:00') <> 'open' or not public.within_store_hours('22:00', '02:00', ('2026-11-11 23:30'::timestamp at time zone 'Asia/Kolkata'))
     or public.within_store_hours('22:00', '02:00', ('2026-11-11 12:00'::timestamp at time zone 'Asia/Kolkata'))
     or not public.within_store_hours('06:00', '22:00', ('2026-11-11 06:00'::timestamp at time zone 'Asia/Kolkata'))
     or public.within_store_hours('06:00', '22:00', ('2026-11-11 22:00'::timestamp at time zone 'Asia/Kolkata')) then
    raise exception 'opening hours are read wrongly';
  end if;
  select p.id into v_product from public.products p where p.is_active and p.orderable and p.owner_store_id is null order by p.name limit 1;
  insert into public.inventory (store_id, product_id, quantity, listed) values (v_a, v_product, 50, true), (v_b, v_product, 50, true)
    on conflict (store_id, product_id) do update set quantity = 50, listed = true;
  insert into public.addresses (user_id, line1, city, state, pincode, lat, lng) values (v_user, '1 Control Road', 'Patna', 'BR', '800001', 25.0, 85.0) returning id into v_addr;
  if (select id from public.serving_locations(25.0, 85.0) where channel = 'ten_min') is distinct from v_a then
    raise exception 'the nearest open store should serve';
  end if;

  -- A1. Closed by hours: A opens in an hour. B (open) serves the point instead; with B closed now,
  -- A serves and shows closed, not "we are not here".
  update public.stores set opens_at = v_now + interval '1 hour', closes_at = v_now + interval '2 hours' where id = v_a;
  if public.store_state(true, null, v_now + interval '1 hour', v_now + interval '2 hours') <> 'closed_hours'
     or (select state from public.store_open_states(array[v_a])) <> 'closed_hours' then
    raise exception 'A should be closed by hours';
  end if;
  if (select id from public.serving_locations(25.0, 85.0) where channel = 'ten_min') is distinct from v_b then
    raise exception 'an open store should serve before a nearer closed one';
  end if;
  update public.stores set is_open = false where id = v_b;
  select id, is_open into v_row from public.serving_locations(25.0, 85.0) where channel = 'ten_min';
  if v_row.id is distinct from v_a or v_row.is_open then
    raise exception 'a closed store should still serve its area, shown as closed (got %)', v_row;
  end if;
  if (select state from public.store_open_states(array[v_b])) <> 'closed_now' then
    raise exception 'B should be closed now';
  end if;

  -- A4. Ordering keeps the hours (place_order as the place-order function calls it: service key).
  begin
    perform public.place_order(v_user, v_a, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_product, 'quantity', 1)), 'cod');
    raise exception 'an order outside the hours went through';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'STORE_CLOSED_HOURS:' || to_char(v_now + interval '1 hour', 'HH24:MI') then raise exception 'wrong refusal outside hours: %', v_err; end if;
  end;
  begin
    insert into public.photo_requests (user_id, store_id, channel, address_id, image_paths) values (v_user, v_a, 'ten_min', v_addr, array[v_user::text || '/x.jpg']);
    raise exception 'a photo list outside the hours went through';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err not like 'STORE_CLOSED_HOURS:%' then raise exception 'wrong photo refusal: %', v_err; end if;
  end;
  -- Open all day: the order goes through.
  update public.stores set opens_at = '00:00', closes_at = '00:00' where id = v_a;
  v_order := (public.place_order(v_user, v_a, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_product, 'quantity', 1)), 'cod')->>'order_id')::uuid;

  -- A2. Close now (admins only); the reason is optional, "other" needs a note.
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  begin
    perform public.admin_close_store(v_a, 'rain');
    raise exception 'store staff closed a store';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  begin
    perform public.admin_close_store(v_a, 'other', '  ');
    raise exception '"other" without a note was taken';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'REASON_REQUIRED' then raise; end if;
  end;
  if public.admin_close_store(v_a, 'rain', 'Roads flooded') <> 'closed_admin' then
    raise exception 'admin close did not close';
  end if;
  if (select (closed_by, closed_reason, closed_note) from public.stores where id = v_a) is distinct from ('admin'::text, 'rain'::text, 'Roads flooded'::text) then
    raise exception 'admin close not recorded on the store';
  end if;
  -- Nobody writes the closing fields directly.
  update public.stores set closed_by = 'shop', closed_reason = null where id = v_a;
  if (select closed_by from public.stores where id = v_a) <> 'admin' then
    raise exception 'closed_by was written directly';
  end if;
  -- A placed order carries on; a new one is refused (place_order called without a person, as the service).
  update public.orders set status = 'accepted' where id = v_order;
  perform set_config('request.jwt.claim.sub', '', true);
  begin
    perform public.place_order(v_user, v_a, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_product, 'quantity', 1)), 'cod');
    raise exception 'an order at a store closed by an admin went through';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'STORE_CLOSED' then raise exception 'wrong refusal when closed now: %', v_err; end if;
  end;
  if (select state from public.store_open_states(array[v_a])) <> 'closed_now' then
    raise exception 'customers should see A closed for now';
  end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  if public.admin_open_store(v_a) <> 'open' then
    raise exception 'open now did not open';
  end if;

  -- A3. A shop: its owner closes and opens it, but cannot open what an admin closed.
  perform set_config('request.jwt.claim.sub', v_partner::text, true);
  perform public.partner_update_shop(v_shop, '{"is_open": false}');
  if (select (is_open, closed_by) from public.stores where id = v_shop) is distinct from (false, 'shop'::text) then
    raise exception 'the shop did not close itself';
  end if;
  perform public.partner_update_shop(v_shop, '{"is_open": true}');
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.admin_close_store(v_shop, 'stock_count');
  perform set_config('request.jwt.claim.sub', v_partner::text, true);
  begin
    perform public.partner_update_shop(v_shop, '{"is_open": true}');
    raise exception 'a shop opened what an admin closed';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'CLOSED_BY_RATION' then raise; end if;
  end;
  -- Saving other settings while closed is fine.
  perform public.partner_update_shop(v_shop, '{"is_open": false, "min_order_amount": 5000}');
  if (select closed_by from public.stores where id = v_shop) <> 'admin' then
    raise exception 'saving shop settings changed who closed it';
  end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.admin_open_store(v_shop);
  -- An admin closing a shop the shop closed takes it over.
  perform set_config('request.jwt.claim.sub', v_partner::text, true);
  perform public.partner_update_shop(v_shop, '{"is_open": false}');
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.admin_close_store(v_shop, null);
  if (select closed_by from public.stores where id = v_shop) <> 'admin' then
    raise exception 'an admin close of a shop-closed shop should be RATION''s';
  end if;

  -- A5. The log.
  select count(*) into v_n from public.admin_store_log(v_a) l
   where l.from_state = 'open' and l.to_state = 'closed_admin' and l.actor = 'admin' and l.changed_by = v_admin and l.reason = 'rain' and l.note = 'Roads flooded';
  if v_n <> 1 then raise exception 'admin close missing from the log'; end if;
  select count(*) into v_n from public.admin_store_log(v_a) l where l.from_state = 'closed_admin' and l.to_state = 'open' and l.actor = 'admin';
  if v_n <> 1 then raise exception 'admin open missing from the log'; end if;
  -- The hours change that closed A and the one that opened it (made by the database: "system").
  select count(*) into v_n from public.admin_store_log(v_a) l where l.actor = 'system' and ((l.from_state, l.to_state) in (('open', 'closed_hours'), ('closed_hours', 'open')));
  if v_n <> 2 then raise exception 'hours changes missing from the log (% rows)', v_n; end if;
  select count(*) into v_n from public.admin_store_log(v_shop) l where l.actor = 'shop' and l.changed_by = v_partner;
  if v_n <> 3 then raise exception 'the shop''s own closes and opens: expected 3 rows, got %', v_n; end if;
  select count(*) into v_n from public.admin_store_log(v_shop) l where l.from_state = 'closed_shop' and l.to_state = 'closed_admin' and l.actor = 'admin';
  if v_n <> 1 then raise exception 'admin taking over a shop close missing from the log'; end if;
  if exists (select 1 from public.admin_store_log(null, current_date + 2, current_date + 3)) then
    raise exception 'the date filter let rows through';
  end if;
  -- The hours' own openings and closings, written when the log is read: 48 hours of 06:00 to 22:00
  -- are exactly two openings and two closings. Not while closed now.
  update public.stores set opens_at = '06:00', closes_at = '22:00' where id = v_b;
  update public.store_hours_checked set checked_until = now() - interval '48 hours' where store_id = v_b;
  select count(*) into v_n from public.admin_store_log(v_b) l where l.actor = 'hours';
  if v_n <> 0 then raise exception 'hours rows for a store closed now'; end if;
  perform public.admin_open_store(v_b);
  update public.store_hours_checked set checked_until = now() - interval '48 hours' where store_id = v_b;
  select count(*) into v_n from public.admin_store_log(v_b) l where l.actor = 'hours';
  if v_n <> 4 then raise exception 'expected 4 hours rows over 48 hours, got %', v_n; end if;
  select count(*) into v_n from public.admin_store_log(v_b) l where l.actor = 'hours' and l.to_state = 'open' and (l.at at time zone 'Asia/Kolkata')::time = '06:00';
  if v_n <> 2 then raise exception 'the hours should open the store at 06:00 twice, got %', v_n; end if;
  select count(*) into v_n from public.admin_store_log(v_b) l where l.actor = 'hours';
  if v_n <> 4 then raise exception 'reading the log again wrote the hours twice'; end if;
  -- Admins only; nobody else reads the log.
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  begin
    perform public.admin_store_log();
    raise exception 'store staff read the log';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'FORBIDDEN' then raise; end if;
  end;
  execute 'set local role authenticated';
  select count(*) into v_n from public.store_open_log;
  execute 'reset role';
  if v_n <> 0 then raise exception 'store staff see the log table'; end if;

  -- B. Two-step login. The CI database has no Auth: a stand-in for its factors table.
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  if to_regclass('auth.mfa_factors') is null then
    create table auth.mfa_factors (id uuid primary key default gen_random_uuid(), user_id uuid not null, friendly_name text,
                                   factor_type text not null default 'totp', status text not null, created_at timestamptz not null default now());
  end if;
  -- No authenticator yet: riders build (0163, R22): a first-step session is no admin either (they are
  -- sent to set one up; a phone code alone gives no admin power).
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_admin, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  if public.is_admin() then raise exception 'an admin without an authenticator kept admin rights before the second step'; end if;
  insert into auth.mfa_factors (user_id, status) values (v_admin, 'unverified');
  if public.is_admin() then raise exception 'an unfinished setup should not count'; end if;
  insert into auth.mfa_factors (user_id, status) values (v_admin, 'verified');
  -- With one, a first-step session is refused admin work (and owner work), keeps delivery work.
  if public.is_admin() or public.is_owner() or public.is_staff() or public.is_support() then
    raise exception 'a first-step session kept admin rights';
  end if;
  if public.current_role() <> 'rider' then raise exception 'a first-step admin should keep only delivery work, got %', public.current_role(); end if;
  begin
    perform public.admin_close_store(v_a, null);
    raise exception 'a first-step admin closed a store';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'FORBIDDEN' then raise; end if;
  end;
  begin
    perform public.ordering_settings_set(true);
    raise exception 'a first-step owner changed owner settings';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'FORBIDDEN' then raise; end if;
  end;
  execute 'set local role authenticated';
  begin
    update public.stores set name = 'Hacked' where id = v_a;
  exception when others then null;
  end;
  execute 'reset role';
  if (select name from public.stores where id = v_a) = 'Hacked' then raise exception 'a first-step admin wrote a store'; end if;
  -- Asked about the owner (not as the owner's own session), the answer is as before.
  if not public.ordering_open_for(v_admin) then raise exception 'the owner lost ordering before the launch'; end if;
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
  if not public.is_owner(v_admin) then raise exception 'the database lost sight of the owner'; end if;
  -- The second step done: an admin again.
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_admin, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  if not (public.is_admin() and public.is_owner()) then raise exception 'an aal2 session should be the admin and owner'; end if;
  if public.admin_close_store(v_a, 'power_cut') <> 'closed_admin' then raise exception 'aal2 admin could not close'; end if;
  -- Claims without aal (the database, Console 2's service): as before.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  if not public.is_admin() then raise exception 'a database-internal admin call lost admin rights'; end if;

  -- Lost authenticators: another admin removes them; not their own, not the owner's.
  update public.profiles set role = 'admin' where phone in ('919999900071', '919999900072');
  insert into auth.mfa_factors (user_id, status) select id, 'verified' from public.profiles where phone = '919999900072';
  perform set_config('request.jwt.claim.sub', (select id from public.profiles where phone = '919999900071')::text, true);
  -- riders build (0163, R22): an admin's work needs the second step done, authenticator or not.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', (select id from public.profiles where phone = '919999900071'), 'role', 'authenticated', 'aal', 'aal2')::text, true);
  select count(*) into v_n from public.admin_two_step_people() p where p.has_authenticator;
  if v_n <> 2 then raise exception 'expected 2 admins with an authenticator, got %', v_n; end if;
  begin
    perform public.admin_remove_two_step(v_admin);
    raise exception 'an admin removed the owner''s authenticator';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'OWNER_PROTECTED' then raise; end if;
  end;
  if public.admin_remove_two_step((select id from public.profiles where phone = '919999900072')) <> 1 then
    raise exception 'the lost authenticator was not removed';
  end if;
  if exists (select 1 from auth.mfa_factors f join public.profiles p on p.id = f.user_id where p.phone = '919999900072')
     or not exists (select 1 from public.two_step_resets r join public.profiles p on p.id = r.user_id where p.phone = '919999900072') then
    raise exception 'removal not done or not recorded';
  end if;
  -- The removed admin (aal1, no authenticator now) sets up a new one; riders build (0163, R22): no
  -- admin power until then.
  perform set_config('request.jwt.claim.sub', (select id from public.profiles where phone = '919999900072')::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', (select id from public.profiles where phone = '919999900072'), 'role', 'authenticated', 'aal', 'aal1')::text, true);
  if public.is_admin() then raise exception 'removed admin should have no admin power before a new authenticator'; end if;
  begin
    perform public.admin_remove_two_step((select id from public.profiles where phone = '919999900072'));
    raise exception 'an admin removed their own authenticator';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    -- riders build (0163, R22): before the second step the person is no admin at all (FORBIDDEN).
    if v_err not in ('CANNOT_REMOVE_SELF', 'FORBIDDEN') then raise; end if;
  end;
  -- The owner's: by the database owner.
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
  if public.admin_remove_two_step(v_admin) <> 2 then raise exception 'the database owner could not remove the owner''s authenticator'; end if;
end;
$$;
rollback;
