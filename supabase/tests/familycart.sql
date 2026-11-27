-- Runs after smoke.sql (0122, familycart build). The family cart:
-- A. Invites: the payer's link makes the household; members join by it (logged in); a member cannot
--    invite; unknown, expired and stopped links; a full household; someone already in a household;
--    someone alone in an empty household of their own moves over.
-- B. The list: members add (again: one line), with notes; change and remove their own lines only;
--    the payer changes any line; what members see of each other is the first name only.
-- C. Only the payer moves the list to their cart; the lines wait as "<payer> is ordering these";
--    the payer's placed order makes "Ordered by <payer>", the ordered lines leave, the rest come back;
--    an open online payment or another order does not count; putting back.
-- D. Leaving, removing, handing over the payer role; account deletion removes it all.
-- E. Nobody outside the household sees anything (functions and the tables); the live-update row;
--    the data export; Settings > Family cart (admins only, logged).
-- Everything here is rolled back.
\set ON_ERROR_STOP on
begin;

-- Runs one statement and checks the named error it raises.
create function pg_temp.fc_expect(p_sql text, p_code text) returns void language plpgsql as $$
begin
  execute p_sql;
  raise exception 'expected %: %', p_code, p_sql;
exception when others then
  if sqlerrm <> p_code then
    raise exception 'expected % from %, got %', p_code, p_sql, sqlerrm;
  end if;
end;
$$;
create function pg_temp.fc_as(p_user uuid) returns void language sql as $$
  select set_config('request.jwt.claims', '{"role":"authenticated"}', true),
         set_config('request.jwt.claim.role', 'authenticated', true),
         set_config('request.jwt.claim.sub', coalesce(p_user::text, ''), true);
$$;

do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_lak uuid;
  v_ravi uuid;
  v_sai uuid;
  v_om uuid;
  v_uma uuid;
  v_p1 uuid;
  v_p2 uuid;
  v_p3 uuid;
  v_src public.orders%rowtype;
  v_order uuid;
  v jsonb;
  v_token text;
  v_token2 text;
  v_hh uuid;
  v_line uuid;
  v_sai_line uuid;
  v_member uuid;
  v_n integer;
  v_text text;
begin
  if v_admin is null then
    raise exception 'test people missing (run after smoke.sql)';
  end if;
  perform set_config('ration.silent', 'on', true);
  insert into auth.users (phone) values ('919999900401') returning id into v_lak;
  insert into auth.users (phone) values ('919999900402') returning id into v_ravi;
  insert into auth.users (phone) values ('919999900403') returning id into v_sai;
  insert into auth.users (phone) values ('919999900404') returning id into v_om;
  insert into auth.users (phone) values ('919999900405') returning id into v_uma;
  update public.profiles set full_name = 'Lakshmi Devi Reddy' where id = v_lak;
  update public.profiles set full_name = '  Ravi   Kumar ' where id = v_ravi;
  update public.profiles set full_name = null where id = v_sai;
  update public.profiles set full_name = 'Om Prakash' where id = v_om;
  update public.profiles set full_name = 'Uma Shankar' where id = v_uma;
  select id into v_p1 from public.products where is_active and not is_basin order by slug limit 1;
  select id into v_p2 from public.products where is_active and not is_basin order by slug offset 1 limit 1;
  select id into v_p3 from public.products where is_active and not is_basin order by slug offset 2 limit 1;
  if v_p3 is null then raise exception 'not enough products'; end if;

  -- A. Invites and joining ----------------------------------------------------------------------
  perform pg_temp.fc_as(null);
  perform pg_temp.fc_expect('select public.create_household_invite()', 'UNAUTHENTICATED');
  perform pg_temp.fc_expect('select public.family_cart()', 'UNAUTHENTICATED');
  perform pg_temp.fc_as(v_lak);
  v := public.family_cart();
  if v->'household' <> 'null'::jsonb then raise exception 'A: a household before any: %', v; end if;
  v := public.create_household_invite();
  v_token := v->>'token';
  v_hh := (v->>'household_id')::uuid;
  if v_token !~ '^[A-Za-z0-9_-]{22}$' or (v->>'expires_at')::timestamptz not between now() + interval '7 days' - interval '1 minute' and now() + interval '7 days' then
    raise exception 'A: the invite: %', v;
  end if;
  if exists (select 1 from public.household_invites where token_hash = v_token) or (select payer_id from public.households where id = v_hh) <> v_lak
     or (select role from public.household_members where user_id = v_lak) <> 'payer' or not exists (select 1 from public.household_pings where household_id = v_hh) then
    raise exception 'A: the household was not made right (or the token stored as it is)';
  end if;
  v := public.family_cart();
  if v->'household'->'me'->>'role' <> 'payer' or not (v->'household'->'me'->>'can_order')::boolean or (v->'household'->'invites'->>'active')::int <> 1 then
    raise exception 'A: the payer''s view: %', v;
  end if;

  perform pg_temp.fc_as(v_ravi);
  v := public.household_invite_preview(v_token);
  if v->>'status' <> 'ok' or v->>'payer' <> 'Lakshmi' or (v->>'members')::int <> 1 then raise exception 'A: preview: %', v; end if;
  if public.household_invite_preview('nope')->>'status' <> 'not_found' or public.household_invite_preview('nope') ? 'payer' then
    raise exception 'A: an unknown link told something';
  end if;
  perform pg_temp.fc_expect('select public.join_household(''nope'')', 'INVITE_NOT_FOUND');
  v := public.join_household(v_token);
  if v->'household'->'me'->>'role' <> 'member' or (v->'household'->'me'->>'can_order')::boolean or v->'household' ? 'invites' and v->'household'->'invites' <> 'null'::jsonb then
    raise exception 'A: Ravi joined: %', v;
  end if;
  if (public.join_household(v_token)->'household'->>'id')::uuid <> v_hh or (select count(*) from public.household_members where household_id = v_hh) <> 2 then
    raise exception 'A: joining twice';
  end if;
  if public.household_invite_preview(v_token)->>'status' <> 'member' then raise exception 'A: preview for a member'; end if;
  perform pg_temp.fc_expect('select public.create_household_invite()', 'PAYER_ONLY');
  perform pg_temp.fc_expect('select public.stop_household_invites()', 'PAYER_ONLY');

  perform pg_temp.fc_as(v_sai);
  perform public.join_household(v_token);
  if (select uses from public.household_invites where household_id = v_hh) <> 2 then raise exception 'A: uses not counted'; end if;

  -- Om has a household of his own with a line on it: he leaves it first. Uma is alone in an empty
  -- one: she moves over.
  perform pg_temp.fc_as(v_om);
  perform public.create_household_invite();
  perform public.family_cart_add(v_p1, 1, null);
  if public.household_invite_preview(v_token)->>'status' <> 'in_another' then raise exception 'A: preview for someone in another household'; end if;
  perform pg_temp.fc_expect(format('select public.join_household(%L)', v_token), 'ALREADY_IN_HOUSEHOLD');
  perform pg_temp.fc_as(v_uma);
  perform public.create_household_invite();
  -- The household is full at 3 (Lakshmi, Ravi, Sai).
  update public.family_cart_settings set max_members = 3 where id;
  if public.household_invite_preview(v_token)->>'status' <> 'full' then raise exception 'A: preview of a full household'; end if;
  perform pg_temp.fc_expect(format('select public.join_household(%L)', v_token), 'HOUSEHOLD_FULL');
  update public.family_cart_settings set max_members = 8 where id;
  perform public.join_household(v_token);
  if (select household_id from public.household_members where user_id = v_uma) <> v_hh
     or exists (select 1 from public.households where payer_id = v_uma) then
    raise exception 'A: Uma did not move over from her empty household';
  end if;
  -- Expired and stopped links.
  perform pg_temp.fc_as(v_lak);
  v_token2 := public.create_household_invite()->>'token';
  update public.household_invites set expires_at = now() - interval '1 second' where token_hash = encode(sha256(convert_to(v_token2, 'UTF8')), 'hex');
  perform pg_temp.fc_as(v_om);
  if public.household_invite_preview(v_token2)->>'status' <> 'expired' then raise exception 'A: an expired link'; end if;
  perform pg_temp.fc_expect(format('select public.join_household(%L)', v_token2), 'INVITE_EXPIRED');
  perform pg_temp.fc_as(v_lak);
  if public.stop_household_invites() <> 1 then raise exception 'A: stopping the links'; end if;
  perform pg_temp.fc_as(v_om);
  perform pg_temp.fc_expect(format('select public.join_household(%L)', v_token), 'INVITE_EXPIRED');

  -- B. The list ----------------------------------------------------------------------------------
  perform pg_temp.fc_as(v_ravi);
  perform pg_temp.fc_expect(format('select public.family_cart_add(%L, 0, null)', v_p1), 'BAD_REQUEST');
  perform pg_temp.fc_expect(format('select public.family_cart_add(%L, 1, %L)', v_p1, repeat('x', 141)), 'BAD_REQUEST');
  perform pg_temp.fc_expect(format('select public.family_cart_add(%L, 1, null)', gen_random_uuid()), 'PRODUCT_NOT_FOUND');
  perform public.family_cart_add(v_p1, 1, '  the green one,   not the red ');
  v := public.family_cart_add(v_p1, 2, null);
  if jsonb_array_length(v->'household'->'lines') <> 1 or (v->'household'->'lines'->0->>'quantity')::int <> 3
     or v->'household'->'lines'->0->>'note' <> 'the green one, not the red' or v->'household'->'lines'->0->>'added_by' <> 'Ravi'
     or not (v->'household'->'lines'->0->>'mine')::boolean then
    raise exception 'B: Ravi''s line: %', v;
  end if;
  v_line := (v->'household'->'lines'->0->>'id')::uuid;
  perform pg_temp.fc_as(v_sai);
  v := public.family_cart_add(v_p2, 1, 'school, Monday');
  select (x->>'id')::uuid into v_sai_line from jsonb_array_elements(v->'household'->'lines') x where (x->>'mine')::boolean;
  if (select x->>'added_by' from jsonb_array_elements(v->'household'->'lines') x where (x->>'id')::uuid = v_sai_line) <> 'Family member'
     or (select (x->>'can_change')::boolean from jsonb_array_elements(v->'household'->'lines') x where (x->>'id')::uuid = v_line) then
    raise exception 'B: Sai''s view: %', v;
  end if;
  perform pg_temp.fc_expect(format('select public.family_cart_update(%L, 5, null)', v_line), 'NOT_YOURS');
  perform pg_temp.fc_expect(format('select public.family_cart_remove(%L)', v_line), 'NOT_YOURS');
  perform public.family_cart_update(v_sai_line, 2, 'school, Monday');
  -- What members see of each other: first names only.
  v_text := public.family_cart()::text;
  if v_text like '%Kumar%' or v_text like '%Reddy%' or v_text like '%Devi%' or v_text like '%9199999004%' or v_text like '%' || v_ravi::text || '%' or v_text like '%' || v_lak::text || '%' then
    raise exception 'B: more than first names: %', v_text;
  end if;
  -- The payer first (the others by when they joined: the same moment here).
  if public.family_cart()->'household'->'members'->0->>'first_name' <> 'Lakshmi'
     or (select string_agg(x->>'first_name', ',' order by x->>'first_name') from jsonb_array_elements(public.family_cart()->'household'->'members') x) <> 'Family member,Lakshmi,Ravi,Uma' then
    raise exception 'B: the members: %', public.family_cart()->'household'->'members';
  end if;
  -- The payer changes any line.
  perform pg_temp.fc_as(v_lak);
  perform public.family_cart_update(v_line, 4, null);
  if (select quantity || ':' || coalesce(note, '-') || ':' || updated_by from public.family_cart_items where id = v_line) <> '4:-:' || v_lak then
    raise exception 'B: the payer''s change';
  end if;
  perform public.family_cart_add(v_p3, 1, null);
  v_n := (select count(*) from public.family_cart_items where household_id = v_hh);
  update public.family_cart_settings set max_lines = 10 where id;
  insert into public.family_cart_items (household_id, product_id, quantity, added_by)
  select v_hh, p.id, 1, v_admin from public.products p where p.is_active and not p.is_basin and p.id not in (v_p1, v_p2, v_p3) order by p.slug limit 10 - v_n;
  perform pg_temp.fc_expect(format('select public.family_cart_add(%L, 1, null)', (select id from public.products where is_active and not is_basin order by slug offset 20 limit 1)), 'LIST_FULL');
  delete from public.family_cart_items where household_id = v_hh and added_by = v_admin;
  update public.family_cart_settings set max_lines = 60 where id;
  perform public.family_cart_remove((select id from public.family_cart_items where household_id = v_hh and product_id = v_p3));

  -- C. Only the payer orders ---------------------------------------------------------------------
  perform pg_temp.fc_as(v_ravi);
  perform pg_temp.fc_expect('select public.family_cart_to_cart()', 'PAYER_ONLY');
  perform pg_temp.fc_expect('select public.family_cart_put_back()', 'PAYER_ONLY');
  perform pg_temp.fc_as(v_uma);
  perform public.family_cart_add(v_p1, 1, 'for Amma');
  perform pg_temp.fc_as(v_lak);
  v := public.family_cart_to_cart();
  if jsonb_array_length(v->'lines') <> 2
     or (select (x->>'quantity')::int from jsonb_array_elements(v->'lines') x where (x->>'product_id')::uuid = v_p1) <> 5
     or (select jsonb_array_length(x->'notes') from jsonb_array_elements(v->'lines') x where (x->>'product_id')::uuid = v_p1) <> 1
     or (select x->'added_by' from jsonb_array_elements(v->'lines') x where (x->>'product_id')::uuid = v_p1) <> '["Ravi", "Uma"]'::jsonb then
    raise exception 'C: the lines for the cart: %', v;
  end if;
  perform pg_temp.fc_expect('select public.family_cart_to_cart()', 'LIST_EMPTY');
  perform pg_temp.fc_as(v_ravi);
  v := public.family_cart();
  if jsonb_array_length(v->'household'->'lines') <> 0 or v->'household'->'ordering'->>'by' <> 'Lakshmi'
     or jsonb_array_length(v->'household'->'ordering'->'lines') <> 3 or v->'household'->'last_order' <> 'null'::jsonb then
    raise exception 'C: members while the payer orders: %', v;
  end if;
  perform pg_temp.fc_expect(format('select public.family_cart_update(%L, 1, null)', v_line), 'BEING_ORDERED');
  perform pg_temp.fc_expect(format('select public.family_cart_remove(%L)', v_line), 'BEING_ORDERED');
  -- Ravi adds the same size again meanwhile: a new line on the list.
  perform public.family_cart_add(v_p1, 1, 'one more');

  -- The payer's order: an online payment still open does not count, nor another order; the placed
  -- one with the first size does. Sai's size was taken out of the cart: it comes back.
  select * into v_src from public.orders where business_snapshot is null order by created_at limit 1;
  if v_src.id is null then raise exception 'no order to copy'; end if;
  v_order := gen_random_uuid();
  insert into public.orders select * from jsonb_populate_record(null::public.orders, to_jsonb(v_src) || jsonb_build_object(
    'id', v_order, 'order_number', 'RTFAM' || substr(replace(v_order::text, '-', ''), 1, 10), 'user_id', v_lak, 'rider_id', null,
    'status', 'pending_payment', 'delivered_at', null, 'cancelled_at', null, 'created_at', now()));
  insert into public.order_items (order_id, product_id, name, unit_label, quantity, unit_price, mrp, line_total)
  select v_order, p.id, p.name, p.unit_label, 5, p.price, p.mrp, 5 * p.price from public.products p where p.id = v_p1;
  set constraints public.family_cart_ordered immediate;
  set constraints public.family_cart_ordered deferred;
  if (select status from public.family_cart_handoffs where household_id = v_hh) <> 'open' then raise exception 'C: an unpaid order counted'; end if;
  update public.orders set status = 'placed' where id = v_order;
  set constraints public.family_cart_ordered immediate;
  set constraints public.family_cart_ordered deferred;
  if (select status || ':' || order_id || ':' || lines_ordered || ':' || lines_returned from public.family_cart_handoffs where household_id = v_hh)
     <> 'ordered:' || v_order || ':2:1' then
    raise exception 'C: the order did not close the list: %', (select to_jsonb(h) from public.family_cart_handoffs h where household_id = v_hh);
  end if;
  v := public.family_cart();
  if v->'household'->'ordering' <> 'null'::jsonb or v->'household'->'last_order'->>'by' <> 'Lakshmi' or (v->'household'->'last_order'->>'cancelled')::boolean
     or (v->'household'->'last_order'->>'lines_ordered')::int <> 2 or jsonb_array_length(v->'household'->'lines') <> 2
     or not exists (select 1 from jsonb_array_elements(v->'household'->'lines') x where (x->>'id')::uuid = v_sai_line and x->>'note' = 'school, Monday') then
    raise exception 'C: members after the order: %', v;
  end if;
  update public.orders set status = 'cancelled' where id = v_order;
  if not (public.family_cart()->'household'->'last_order'->>'cancelled')::boolean then raise exception 'C: a cancelled order still shown as ordered'; end if;

  -- Putting back: the waiting lines return, merged with a line added meanwhile.
  perform pg_temp.fc_as(v_lak);
  perform public.family_cart_to_cart();
  perform pg_temp.fc_as(v_sai);
  perform public.family_cart_add(v_p2, 1, null);
  perform pg_temp.fc_as(v_lak);
  -- Another order of the payer's (none of these sizes) changes nothing.
  v_order := gen_random_uuid();
  insert into public.orders select * from jsonb_populate_record(null::public.orders, to_jsonb(v_src) || jsonb_build_object(
    'id', v_order, 'order_number', 'RTFAN' || substr(replace(v_order::text, '-', ''), 1, 10), 'user_id', v_lak, 'rider_id', null,
    'status', 'placed', 'delivered_at', null, 'cancelled_at', null, 'created_at', now()));
  insert into public.order_items (order_id, product_id, name, unit_label, quantity, unit_price, mrp, line_total)
  select v_order, p.id, p.name, p.unit_label, 1, p.price, p.mrp, p.price from public.products p where p.id = v_p3;
  set constraints public.family_cart_ordered immediate;
  set constraints public.family_cart_ordered deferred;
  if (select count(*) from public.family_cart_handoffs where household_id = v_hh and status = 'open') <> 1 then raise exception 'C: another order closed the list'; end if;
  v := public.family_cart_put_back();
  if v->'household'->'ordering' <> 'null'::jsonb or jsonb_array_length(v->'household'->'lines') <> 2
     or (select quantity || ':' || note from public.family_cart_items where household_id = v_hh and product_id = v_p2) <> '3:school, Monday'
     or (select count(*) from public.family_cart_handoffs where household_id = v_hh and status = 'put_back') <> 1
     or exists (select 1 from public.family_cart_handoffs where household_id = v_hh and status = 'open') then
    raise exception 'C: putting back: %', v;
  end if;

  -- E. Nobody outside sees anything ---------------------------------------------------------------
  perform pg_temp.fc_as(v_om);
  v := public.family_cart();
  if v::text like '%' || v_hh::text || '%' or v::text like '%Ravi%' or jsonb_array_length(v->'household'->'lines') <> 1 then
    raise exception 'E: Om sees another household: %', v;
  end if;
  perform pg_temp.fc_expect(format('select public.family_cart_update(%L, 1, null)', v_sai_line), 'NOT_FOUND');
  perform pg_temp.fc_expect(format('select public.family_cart_remove(%L)', v_sai_line), 'NOT_FOUND');
  perform pg_temp.fc_expect(format('select public.remove_household_member(%L)', (select id from public.household_members where user_id = v_ravi)), 'NOT_FOUND');
  execute 'set local role authenticated';
  begin
    perform count(*) from public.family_cart_items;
    raise exception 'E: the lines can be read directly';
  exception when insufficient_privilege then null;
  end;
  begin
    perform count(*) from public.household_members;
    raise exception 'E: the members can be read directly';
  exception when insufficient_privilege then null;
  end;
  begin
    perform count(*) from public.household_invites;
    raise exception 'E: the invites can be read directly';
  exception when insufficient_privilege then null;
  end;
  -- The live-update row: each person sees only their own household's.
  if (select count(*) from public.household_pings) <> 1 or exists (select 1 from public.household_pings where household_id = v_hh) then
    raise exception 'E: Om sees other households'' live-update rows';
  end if;
  begin
    update public.household_pings set changed_at = now();
    raise exception 'E: the live-update row can be written';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';
  perform pg_temp.fc_as(v_ravi);
  execute 'set local role authenticated';
  if (select array_agg(household_id) from public.household_pings) <> array[v_hh] then raise exception 'E: Ravi''s live-update row'; end if;
  execute 'reset role';
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'household_pings') then
    raise exception 'E: the live-update row is not in the realtime publication';
  end if;
  if exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename in ('family_cart_items', 'household_members')) then
    raise exception 'E: rows with people in them are published';
  end if;
  -- Without a login.
  perform pg_temp.fc_as(null);
  execute 'set local role anon';
  begin
    perform public.family_cart();
    raise exception 'E: family_cart without a login';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.in_household(v_hh);
    raise exception 'E: in_household without a login';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';

  -- The data export.
  perform pg_temp.fc_as(v_sai);
  v := public.my_family_cart_data();
  if v->'household'->>'role' <> 'member' or jsonb_array_length(v->'lines_added') <> 1 or v->'lines_added'->0->>'note' <> 'school, Monday' then
    raise exception 'E: Sai''s data: %', v;
  end if;
  perform pg_temp.fc_as(v_lak);
  v := public.my_family_cart_data();
  if v->'household'->>'role' <> 'payer' or jsonb_array_length(v->'invite_links') <> 2 or jsonb_array_length(v->'orders_from_the_list') <> 2 then
    raise exception 'E: Lakshmi''s data: %', v;
  end if;

  -- D. Leaving, removing, handing over -------------------------------------------------------------
  perform pg_temp.fc_expect('select public.leave_household()', 'PAYER_HAND_OVER');
  perform pg_temp.fc_expect(format('select public.remove_household_member(%L)', (select id from public.household_members where user_id = v_lak)), 'BAD_REQUEST');
  perform pg_temp.fc_as(v_ravi);
  perform pg_temp.fc_expect(format('select public.remove_household_member(%L)', (select id from public.household_members where user_id = v_sai)), 'PAYER_ONLY');
  perform pg_temp.fc_expect(format('select public.set_household_payer(%L)', (select id from public.household_members where user_id = v_ravi)), 'PAYER_ONLY');
  -- Sai leaves: his line goes with him.
  perform pg_temp.fc_as(v_sai);
  v := public.leave_household();
  if v->'household' <> 'null'::jsonb or exists (select 1 from public.family_cart_items where added_by = v_sai) then raise exception 'D: Sai left: %', v; end if;
  perform pg_temp.fc_expect('select public.leave_household()', 'NOT_IN_HOUSEHOLD');
  perform pg_temp.fc_expect(format('select public.family_cart_add(%L, 1, null)', v_p1), 'NOT_IN_HOUSEHOLD');
  -- Lakshmi removes Uma; her line goes too.
  perform pg_temp.fc_as(v_lak);
  v := public.remove_household_member((select id from public.household_members where user_id = v_uma));
  if jsonb_array_length(v->'household'->'members') <> 2 or exists (select 1 from public.family_cart_items where added_by = v_uma) then
    raise exception 'D: removing Uma: %', v;
  end if;
  -- Lakshmi hands the payer role to Ravi, with lines waiting in her cart: they come back first.
  perform public.family_cart_to_cart();
  v := public.set_household_payer((select id from public.household_members where user_id = v_ravi));
  if v->'household'->'me'->>'role' <> 'member' or (select payer_id from public.households where id = v_hh) <> v_ravi
     or (select role from public.household_members where user_id = v_ravi) <> 'payer'
     or exists (select 1 from public.family_cart_handoffs where household_id = v_hh and status = 'open')
     or exists (select 1 from public.family_cart_items where household_id = v_hh and handoff_id is not null) then
    raise exception 'D: handing over: %', v;
  end if;
  perform pg_temp.fc_expect('select public.family_cart_to_cart()', 'PAYER_ONLY');
  -- Lakshmi (now a member) adds a line and makes an invite as the payer would: refused.
  perform public.family_cart_add(v_p3, 1, null);
  perform pg_temp.fc_expect('select public.create_household_invite()', 'PAYER_ONLY');

  -- Account deletion: a member's deletion takes their membership and lines; the payer's ends the
  -- household.
  perform pg_temp.fc_as(null);
  perform core.account_erase(v_lak, null);
  if exists (select 1 from public.household_members where user_id = v_lak) or exists (select 1 from public.family_cart_items where added_by = v_lak or updated_by = v_lak)
     or exists (select 1 from public.household_invites where created_by = v_lak) or exists (select 1 from public.family_cart_handoffs where payer_id = v_lak) then
    raise exception 'D: a member''s deletion left family cart rows';
  end if;
  if not exists (select 1 from public.households where id = v_hh) then raise exception 'D: a member''s deletion ended the household'; end if;
  perform core.account_erase(v_ravi, null);
  if exists (select 1 from public.households where id = v_hh) or exists (select 1 from public.family_cart_items where household_id = v_hh)
     or exists (select 1 from public.household_members where household_id = v_hh) or exists (select 1 from public.household_invites where household_id = v_hh)
     or exists (select 1 from public.family_cart_handoffs where household_id = v_hh) or exists (select 1 from public.household_pings where household_id = v_hh) then
    raise exception 'D: the payer''s deletion left the household';
  end if;
  -- Om's own household is untouched.
  if (select count(*) from public.family_cart_items l join public.households h on h.id = l.household_id where h.payer_id = v_om) <> 1 then
    raise exception 'D: another household was touched';
  end if;
  -- A payer alone leaves: the household ends.
  perform pg_temp.fc_as(v_om);
  v := public.leave_household();
  if v->'household' <> 'null'::jsonb or exists (select 1 from public.households where payer_id = v_om) then raise exception 'D: Om leaving alone: %', v; end if;

  -- Settings > Family cart ---------------------------------------------------------------------------
  perform pg_temp.fc_expect('select public.admin_family_cart_settings()', 'FORBIDDEN');
  perform pg_temp.fc_expect('select public.admin_update_family_cart_settings(8, 7, 60)', 'FORBIDDEN');
  perform pg_temp.fc_as(v_admin);
  perform pg_temp.fc_expect('select public.admin_update_family_cart_settings(1, 7, 60)', 'BAD_REQUEST');
  perform pg_temp.fc_expect('select public.admin_update_family_cart_settings(8, 31, 60)', 'BAD_REQUEST');
  perform pg_temp.fc_expect('select public.admin_update_family_cart_settings(8, 7, 9)', 'BAD_REQUEST');
  v_n := (select count(*) from public.admin_settings_log where setting = 'family_cart');
  v := public.admin_update_family_cart_settings(6, 3, 40);
  if (v->>'max_members')::int <> 6 or (v->>'invite_days')::int <> 3 or (v->>'max_lines')::int <> 40 or v ? 'phone' then
    raise exception 'Settings: %', v;
  end if;
  if (select count(*) from public.admin_settings_log where setting = 'family_cart') <> v_n + 1
     or (select admin_id from public.admin_settings_log where setting = 'family_cart' order by id desc limit 1) <> v_admin then
    raise exception 'Settings: the change was not logged under the admin';
  end if;
  perform pg_temp.fc_as(v_uma);
  v := public.create_household_invite();
  if (v->>'expires_at')::timestamptz > now() + interval '3 days' then raise exception 'Settings: the invite days were not used'; end if;
end $$;
rollback;
