-- Runs after smoke.sql (its people, shops and addresses). The owner split (0049): the company owner
-- and the global roles, the holding schema and the settings, nothing in public or core pointing at
-- what moved or went, every order counting the same, the report cores' order lists, hold_until,
-- and the public rules the old admin-orders test covered (item IDs, the B2B GSTIN rule, support's
-- order changes approved by an admin). It all runs in one transaction, rolled back at the end.
\set ON_ERROR_STOP on
begin;
-- 061: an admin who is not the owner; 062: someone to record as the owner instead; 063: a person to
-- give roles; 064: a buyer
insert into auth.users (phone) values ('919999900061'), ('919999900062'), ('919999900063'), ('919999900064');

-- 1. The company owner
do $$
declare
  v_owner uuid := (select id from public.profiles where phone = '919999900099');
  v_admin uuid := (select id from public.profiles where phone = '919999900061');
  v_role text;
begin
  if not (select relrowsecurity from pg_class where oid = 'public.owners'::regclass)
     or exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'owners') then
    raise exception 'owners: row rules on and no policies';
  end if;
  foreach v_role in array array['anon', 'authenticated', 'service_role', 'ai_service'] loop
    if has_table_privilege(v_role, 'public.owners', 'select,insert,update,delete,truncate') then
      raise exception '% must not read or change the owners', v_role;
    end if;
  end loop;
  if not has_function_privilege('authenticated', 'public.is_owner(uuid)', 'execute') or has_function_privilege('anon', 'public.is_owner(uuid)', 'execute') then
    raise exception 'is_owner is for signed-in people';
  end if;
  if not public.is_owner(v_owner) or public.is_owner(v_admin) or public.is_owner(null) then raise exception 'is_owner wrong'; end if;
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  if not public.is_owner() then raise exception 'is_owner() should ask about the signed-in person'; end if;
  perform set_config('request.jwt.claim.sub', '', true);
  if public.is_owner() then raise exception 'nobody signed in is no owner'; end if;
  raise notice 'owner OK';
end $$;

-- 2. Only the owner changes global roles; an owner is changed only by that owner
do $$
declare
  v_owner uuid := (select id from public.profiles where phone = '919999900099');
  v_admin uuid := (select id from public.profiles where phone = '919999900061');
  v_other uuid := (select id from public.profiles where phone = '919999900062');
  v_person uuid := (select id from public.profiles where phone = '919999900063');
  v_agent uuid := (select id from public.profiles where phone = '919999900096');
  v_partner uuid := (select id from public.profiles where phone = '919999900097');
  v_rider uuid := (select id from public.profiles where phone = '919999900011');
  v_staff uuid := (select id from public.profiles where phone = '919999900098');
  v_shop uuid := (select id from public.stores where code = 'RTS1');
  v_godown uuid := (select id from public.stores where code = 'GD01');
  v_central uuid := (select id from public.stores where code = 'RC01');
begin
  if (select role from public.profiles where id = v_rider) <> 'rider' or exists (select 1 from public.store_members where user_id = v_rider)
     or not exists (select 1 from public.store_members where store_id = v_central and user_id = v_staff and role = 'staff') then
    raise exception 'smoke''s RATION rider and RC01 store staff expected';
  end if;
  -- An admin who is not the owner: no route works
  update public.profiles set role = 'admin' where id = v_admin;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  begin
    perform public.staff_set_role(v_person, 'support');
    raise exception 'expected FORBIDDEN (staff_set_role)';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  begin
    perform public.admin_add_store_member(v_godown, '9999900063');
    raise exception 'expected FORBIDDEN (admin_add_store_member)';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  -- ...nor writing shop and location links directly (a shop link added and removed again would
  -- take a RATION rider's role away; a location link gives its staff powers)...
  execute 'set local role authenticated';
  begin
    insert into public.store_members (store_id, user_id, role) values (v_shop, v_rider, 'delivery');
    raise exception 'expected a row rule refusal (a shop link)';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.store_members (store_id, user_id, role) values (v_central, v_person, 'staff');
    raise exception 'expected a row rule refusal (a location link)';
  exception when insufficient_privilege then null;
  end;
  update public.store_members set role = 'owner' where user_id = v_staff;
  delete from public.store_members where user_id = v_staff;
  execute 'reset role';
  if not exists (select 1 from public.store_members where store_id = v_central and user_id = v_staff and role = 'staff') then
    raise exception 'an admin changed a location link directly';
  end if;
  -- ...nor a shop's team tools on a RATION location
  begin
    perform public.partner_remove_member(v_central, v_staff);
    raise exception 'expected NOT_FOUND (partner_remove_member at a RATION location)';
  exception when others then
    if sqlerrm <> 'NOT_FOUND' then raise; end if;
  end;
  begin
    perform public.partner_remove_delivery_partner(v_central, v_rider);
    raise exception 'expected NOT_FOUND (partner_remove_delivery_partner at a RATION location)';
  exception when others then
    if sqlerrm <> 'NOT_FOUND' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', '', true);
  begin
    perform public.partner_add_delivery_partner(v_admin, '9999900063', null, v_central);
    raise exception 'expected NOT_A_RETAILER (partner_add_delivery_partner)';
  exception when others then
    if sqlerrm <> 'NOT_A_RETAILER' then raise; end if;
  end;
  begin
    perform public.admin_add_person(v_admin, '9999900063', null, 'admin');
    raise exception 'expected FORBIDDEN (admin_add_person)';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  begin
    perform public.admin_remove_person(v_admin, v_agent);
    raise exception 'expected FORBIDDEN (admin_remove_person)';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  if (select role from public.profiles where id = v_person) <> 'customer' or (select role from public.profiles where id = v_agent) <> 'support'
     or (select role from public.profiles where id = v_rider) <> 'rider' or exists (select 1 from public.store_members where user_id in (v_rider, v_person)) then
    raise exception 'a global role or link changed without the owner';
  end if;

  -- The owner: every route works
  perform public.admin_add_person(v_owner, '9999900063', 'Picked by the owner', 'support');
  if (select role from public.profiles where id = v_person) <> 'support' then raise exception 'the owner could not add a person'; end if;
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  perform public.staff_set_role(v_person, 'customer');
  perform public.admin_add_store_member(v_godown, '9999900063');
  if (select role from public.profiles where id = v_person) <> 'store_staff'
     or not exists (select 1 from public.store_members where store_id = v_godown and user_id = v_person) then
    raise exception 'the owner could not add store staff';
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
  perform public.admin_remove_person(v_owner, v_person);
  if (select role from public.profiles where id = v_person) <> 'customer' then raise exception 'the owner could not remove a person'; end if;

  -- One owner: a second is never recorded beside them; recording another replaces them (as the
  -- runner's "owner <phone>" does), and the one replaced is an ordinary admin again
  begin
    insert into public.owners (user_id) values (v_other);
    raise exception 'expected one owner only';
  exception when unique_violation then null;
  end;
  delete from public.owners where user_id <> v_other;
  insert into public.owners (user_id) values (v_other);
  if public.is_owner(v_owner) or not public.is_owner(v_other) then raise exception 'replacing the owner failed'; end if;
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  begin
    perform public.staff_set_role(v_person, 'support');
    raise exception 'expected FORBIDDEN (a replaced owner)';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  delete from public.owners;
  insert into public.owners (user_id) values (v_owner);

  -- Nobody changes, removes or demotes the owner through a shop's own team tools: not the shop...
  perform set_config('request.jwt.claim.sub', '', true);
  begin
    perform public.partner_add_delivery_partner(v_partner, '9999900099', null, v_shop);
    raise exception 'expected OWNER_PROTECTED (partner_add_delivery_partner)';
  exception when others then
    if sqlerrm <> 'OWNER_PROTECTED' then raise; end if;
  end;
  begin
    perform public.partner_add_staff(v_partner, '9999900099', null, v_shop);
    raise exception 'expected OWNER_PROTECTED (partner_add_staff)';
  exception when others then
    if sqlerrm <> 'OWNER_PROTECTED' then raise; end if;
  end;
  insert into public.store_members (store_id, user_id, role) values (v_shop, v_owner, 'staff');
  perform set_config('request.jwt.claim.sub', v_partner::text, true);
  begin
    perform public.partner_remove_member(v_shop, v_owner);
    raise exception 'expected OWNER_PROTECTED (partner_remove_member)';
  exception when others then
    if sqlerrm <> 'OWNER_PROTECTED' then raise; end if;
  end;
  -- ...nor an admin
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  begin
    perform public.partner_remove_member(v_shop, v_owner);
    raise exception 'expected OWNER_PROTECTED (partner_remove_member by an admin)';
  exception when others then
    if sqlerrm <> 'OWNER_PROTECTED' then raise; end if;
  end;
  update public.store_members set role = 'delivery' where store_id = v_shop and user_id = v_owner;
  perform set_config('request.jwt.claim.sub', v_partner::text, true);
  begin
    perform public.partner_remove_delivery_partner(v_shop, v_owner);
    raise exception 'expected OWNER_PROTECTED (partner_remove_delivery_partner)';
  exception when others then
    if sqlerrm <> 'OWNER_PROTECTED' then raise; end if;
  end;
  delete from public.store_members where store_id = v_shop and user_id = v_owner;
  if (select role from public.profiles where id = v_owner) <> 'admin' or not public.is_owner(v_owner) then
    raise exception 'the owner was changed by someone else';
  end if;

  -- The owner changes their own role; the last-admin rule still holds
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  perform public.staff_set_role(v_owner, 'support');
  if (select role from public.profiles where id = v_owner) <> 'support' or not public.is_owner(v_owner) then
    raise exception 'the owner could not change their own role';
  end if;
  perform public.staff_set_role(v_owner, 'admin');
  update public.profiles set role = 'customer' where role = 'admin' and id <> v_owner;
  begin
    perform public.staff_set_role(v_owner, 'support');
    raise exception 'expected LAST_ADMIN (staff_set_role)';
  exception when others then
    if sqlerrm <> 'LAST_ADMIN' then raise; end if;
  end;
  update public.profiles set role = 'support' where id = v_owner;
  update public.profiles set role = 'admin' where id = v_admin;
  perform set_config('request.jwt.claim.sub', '', true);
  begin
    perform public.admin_remove_person(v_owner, v_admin);
    raise exception 'expected LAST_ADMIN (admin_remove_person)';
  exception when others then
    if sqlerrm <> 'LAST_ADMIN' then raise; end if;
  end;
  update public.profiles set role = 'admin' where id = v_owner;
  raise notice 'global roles OK';
end $$;

-- 3. The holding schema and the settings
do $$
declare
  v_owner uuid := (select id from public.profiles where phone = '919999900099');
  v_role text;
  v jsonb;
begin
  if to_regnamespace('import_hold') is null
     or (select count(*) from pg_tables where schemaname = 'import_hold'
          and tablename in ('admin_order_log', 'voided_orders', 'admin_simulations', 'simulated_orders', 'simulated_stock_offsets', 'owner_settings')) <> 6
     or exists (select 1 from pg_tables where schemaname = 'public'
                 and tablename in ('admin_order_log', 'voided_orders', 'admin_simulations', 'simulated_orders', 'simulated_stock_offsets')) then
    raise exception 'the owner tools'' tables are not in import_hold';
  end if;
  if exists (select 1 from pg_policies where schemaname = 'import_hold') then raise exception 'held tables keep no read rules'; end if;
  -- Only the database owner holds any right on the schema or on anything in it
  foreach v_role in array array['anon', 'authenticated', 'service_role', 'ai_service'] loop
    if has_schema_privilege(v_role, 'import_hold', 'usage,create') then raise exception '% can reach import_hold', v_role; end if;
  end loop;
  if exists (select 1 from pg_namespace n, aclexplode(coalesce(n.nspacl, acldefault('n', n.nspowner))) a
              where n.nspname = 'import_hold' and a.grantee <> n.nspowner)
     or exists (select 1 from pg_class c, aclexplode(coalesce(c.relacl, acldefault((case when c.relkind = 'S' then 's' else 'r' end)::"char", c.relowner))) a
                 where c.relnamespace = 'import_hold'::regnamespace and c.relkind in ('r', 'S') and a.grantee <> c.relowner) then
    raise exception 'someone besides the database owner holds rights in import_hold';
  end if;
  -- The held rows stand on their own: no links into public, no triggers
  if exists (select 1 from pg_constraint where contype = 'f' and connamespace = 'import_hold'::regnamespace
              and (select relnamespace from pg_class where oid = confrelid) <> 'import_hold'::regnamespace)
     or exists (select 1 from pg_trigger t join pg_class c on c.oid = t.tgrelid where c.relnamespace = 'import_hold'::regnamespace and not t.tgisinternal) then
    raise exception 'held tables should not link to public or have triggers';
  end if;
  if (select count(*) from import_hold.owner_settings) <> 1 or not (select settings ? 'sim_worker_seen_at' from import_hold.owner_settings)
     or (select settings ? 'freshness_promise' from import_hold.owner_settings) then
    raise exception 'owner settings not held as one row';
  end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'admin_settings' and column_name = 'sim_worker_seen_at') then
    raise exception 'admin_settings still has sim_worker_seen_at';
  end if;
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  v := public.admin_settings_get();
  if (select array_agg(k order by k) from jsonb_object_keys(v) k) <> array['freshness_promise'] then raise exception 'settings should hold the shared keys only: %', v; end if;
  v := public.admin_settings_set('{"sim_factor": 50, "edit_notify": true, "create_notify": false, "freshness_promise": false}');
  if v <> '{"freshness_promise": false}'::jsonb or (select settings from public.admin_settings where id) <> '{"freshness_promise": false}'::jsonb then
    raise exception 'owner keys were saved in public: %', v;
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
  raise notice 'holding schema and settings OK';
end $$;

-- 4. Nothing in public or core points at what moved or went (Postgres does not track function
-- bodies, so a dropped name would only fail when called)
do $$
declare
  v_names text := '\m(import_hold|admin_order_log|voided_orders|admin_simulations|simulated_orders|simulated_stock_offsets|owner_settings'
    '|sim_until|sim_worker_seen_at|simulator_online|stock_nolog|sim_stock|sim_step|admin_log|act_as|jsonb_changes|admin_pick_products'
    '|create_order_as_admin|admin_create_order|admin_create_order_base|admin_update_order|admin_update_order_base|admin_update_order_tickets'
    '|admin_update_order_silent|void_order_as_admin|void_order_as_admin_base|admin_void_order|admin_unvoid_order|admin_unvoid_order_base'
    '|admin_void_simulated|admin_start_simulation|admin_start_simulation_base|admin_stop_simulation|sim_run_step|sim_run_step_base'
    '|sim_worker_heartbeat|sim_set_plan|sim_fail|sim_reference|balance_simulated_stock|clear_simulated_stock|sim_absorb_movement'
    '|restate_stock_balances|stock_movements_simulated|admin_control_room_base)\M';
  v_owner_schema text := '\mowner\.\w';
  v_bad text;
begin
  select string_agg(x.what, '; ') into v_bad from (
    select 'function ' || p.oid::regprocedure::text as what
      from pg_proc p
     where p.pronamespace in ('public'::regnamespace, 'core'::regnamespace)
       and (p.proname ~* v_names or p.prosrc ~* v_names or p.prosrc ~* v_owner_schema or p.prosrc ~* 'simulat')
    union all
    select format('policy "%s" on %s.%s', p.policyname, p.schemaname, p.tablename)
      from pg_policies p
     where (coalesce(p.qual, '') || ' ' || coalesce(p.with_check, '')) ~* v_names
        or (coalesce(p.qual, '') || ' ' || coalesce(p.with_check, '')) ~* v_owner_schema
    union all
    select format('view %s.%s', v.schemaname, v.viewname)
      from pg_views v
     where v.schemaname in ('public', 'core') and (v.definition ~* v_names or v.definition ~* v_owner_schema)
    union all
    select format('trigger %s on %s', t.tgname, t.tgrelid::regclass)
      from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_proc p on p.oid = t.tgfoid
     where not t.tgisinternal and c.relnamespace in ('public'::regnamespace, 'core'::regnamespace)
       and (t.tgname ~* v_names or p.proname ~* v_names)
    union all
    select format('column %s.%s', c.table_name, c.column_name)
      from information_schema.columns c
     where c.table_schema in ('public', 'core') and c.column_name ~* v_names
  ) x;
  if v_bad is not null then raise exception 'still pointing at moved or dropped objects: %', v_bad; end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'rider_locations' and column_name = 'hold_until') then
    raise exception 'rider_locations.hold_until missing';
  end if;
  raise notice 'no references left OK';
end $$;

-- 5. The report cores: no app role runs them; the public reports equal them with no lists; the
-- lists leave orders out (p_exclude) or keep only them (p_only). Every order counts the same.
do $$
declare
  v_owner uuid := (select id from public.profiles where phone = '919999900099');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_store uuid := (select id from public.stores where code = 'RC01');
  v_addr uuid := (select id from public.addresses where user_id = (select id from public.profiles where phone = '919999900001') order by created_at limit 1);
  v_dal uuid := (select id from public.products where slug = 'toor-dal');
  v_item uuid;
  v_a uuid;
  v_b uuid;
  v_c uuid;
  v jsonb;
  v_n integer;
  v_all numeric;
  v_core text;
  v_role text;
begin
  foreach v_core in array array['public.report_staff_dashboard_core(uuid, uuid[], uuid[])',
                                'public.report_admin_margin_report_core(date, date, uuid, uuid[], uuid[])',
                                'public.report_admin_control_room_core(uuid[], uuid[])',
                                'public.report_admin_reorder_suggestions_core(uuid, bigint, integer, integer, uuid[], uuid[])',
                                'public.report_order_passes(uuid, uuid[], uuid[])'] loop
    foreach v_role in array array['anon', 'authenticated', 'service_role', 'ai_service'] loop
      if has_function_privilege(v_role, v_core, 'execute') then raise exception '% must not run %', v_role, v_core; end if;
    end loop;
  end loop;
  perform set_config('request.jwt.claim.sub', v_owner::text, true);
  execute 'set local role authenticated';
  begin
    perform public.report_admin_control_room_core(null, null);
    raise exception 'expected permission denied (a core through the API role)';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';

  -- An item that never sold here: its sales are these two delivered orders (3 + 2). A third order
  -- is open and late.
  v_item := (select p.id from public.products p join public.inventory i on i.product_id = p.id and i.store_id = v_store
              where p.is_active and p.orderable and i.listed and p.id <> v_dal
                and not exists (select 1 from public.stock_movements m where m.store_id = v_store and m.product_id = p.id and m.kind in ('sale', 'return'))
              order by p.name limit 1);
  perform public.staff_record_stock(v_store, v_item, 'intake', 20, null, 'BILL-SPLIT', 1000);
  v_a := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_item, 'quantity', 3)), 'cod')->>'order_id')::uuid;
  perform public.advance_order(v_a, 'delivered', v_owner, null);
  v_b := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_item, 'quantity', 2)), 'cod')->>'order_id')::uuid;
  perform public.advance_order(v_b, 'delivered', v_owner, null);
  v_c := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 1)), 'cod')->>'order_id')::uuid;
  update public.orders set promised_at = now() - interval '5 minutes' where id = v_c;
  -- Store figures that belong to no order: a write-off, and a batch about to expire
  perform public.staff_record_stock(v_store, v_item, 'damage', 1, 'split test damage');
  perform public.staff_record_stock(v_store, v_dal, 'intake', 2, null, 'BILL-SPLIT-2', 1000, false, 'SPLIT-EXP', current_date + 1);

  -- Margin report
  v := public.report_admin_margin_report_core(current_date - 1, current_date, v_store);
  if v <> public.admin_margin_report(current_date - 1, current_date, v_store) then raise exception 'the margin report differs from its core'; end if;
  v_n := (v->'stores'->0->>'orders')::int;
  if v_n < 2 or v_n <> (select count(*) from public.orders where store_id = v_store and status = 'delivered' and delivered_at >= current_date - 1) then
    raise exception 'margin core should count every delivered order: %', v;
  end if;
  if (public.report_admin_margin_report_core(current_date - 1, current_date, v_store, array[v_a])->'stores'->0->>'orders')::int <> v_n - 1 then
    raise exception 'margin core: p_exclude not honoured';
  end if;
  v := public.report_admin_margin_report_core(current_date - 1, current_date, v_store, null, array[v_a, v_b]);
  if (v->'stores'->0->>'orders')::int <> 2
     or (v->'stores'->0->>'item_sales')::bigint <> (select sum(line_total) from public.order_items where order_id in (v_a, v_b)) then
    raise exception 'margin core: p_only not honoured: %', v;
  end if;
  if (public.report_admin_margin_report_core(current_date - 1, current_date, v_store, array[v_a], array[v_a, v_b])->'stores'->0->>'orders')::int <> 1 then
    raise exception 'margin core: the two lists together wrong';
  end if;
  if coalesce((select (s->>'write_offs')::bigint from jsonb_array_elements(public.report_admin_margin_report_core(current_date - 1, current_date, v_store)->'stores') s), 0) <= 0
     or (v->'stores'->0->>'write_offs')::bigint <> 0 then
    raise exception 'margin core: write-offs belong to no order (in without lists, out with p_only): %', v;
  end if;
  if jsonb_array_length(public.report_admin_margin_report_core(current_date - 1, current_date, null, null, '{}')->'stores') <> 0 then
    raise exception 'margin core: an empty p_only should leave nothing: %', public.report_admin_margin_report_core(current_date - 1, current_date, null, null, '{}');
  end if;

  -- Control room
  v := public.report_admin_control_room_core();
  if v <> public.admin_control_room() then raise exception 'the control room differs from its core'; end if;
  v_n := (select (i->>'count')::int from jsonb_array_elements(v->'items') i where i->>'kind' = 'late_orders');
  if coalesce(v_n, 0) < 1 then raise exception 'late order missing from the control room: %', v; end if;
  if coalesce((select (i->>'count')::int from jsonb_array_elements(public.report_admin_control_room_core(array[v_c])->'items') i where i->>'kind' = 'late_orders'), 0) <> v_n - 1 then
    raise exception 'control room core: p_exclude not honoured';
  end if;
  v := public.report_admin_control_room_core(null, array[v_c]);
  if not exists (select 1 from jsonb_array_elements(v->'items') i where i->>'kind' = 'late_orders' and (i->>'count')::int = 1
                  and i->'examples'->0->>'href' = '/orders/' || v_c) then
    raise exception 'control room core: p_only not honoured: %', v;
  end if;
  if not exists (select 1 from jsonb_array_elements(public.report_admin_control_room_core()->'items') i where i->>'kind' = 'expiring') then
    raise exception 'control room core: the expiring batch is missing';
  end if;
  v := public.report_admin_control_room_core(null, '{}');
  if jsonb_array_length(v->'items') <> 0 then
    raise exception 'control room core: an empty p_only should leave nothing (orders or store figures): %', v;
  end if;

  -- Reorder suggestions: bring the item's shelf down so it needs ordering
  perform public.staff_count_stock(v_store, v_item, (select reserved from public.inventory where store_id = v_store and product_id = v_item) + 1, 'split test count', true);
  if exists (select * from public.admin_reorder_suggestions(v_store) except select * from public.report_admin_reorder_suggestions_core(v_store))
     or exists (select * from public.report_admin_reorder_suggestions_core(v_store) except select * from public.admin_reorder_suggestions(v_store)) then
    raise exception 'reorder suggestions differ from their core';
  end if;
  v_all := (select s.daily_demand from public.report_admin_reorder_suggestions_core(v_store) s where s.product_id = v_item);
  if v_all is null then raise exception 'reorder core: the item should need ordering'; end if;
  if exists (select 1 from public.report_admin_reorder_suggestions_core(v_store, null, 7, 2, array[v_a, v_b]) s where s.product_id = v_item) then
    raise exception 'reorder core: p_exclude not honoured';
  end if;
  if (select s.daily_demand from public.report_admin_reorder_suggestions_core(v_store, null, 7, 2, null, array[v_a]) s where s.product_id = v_item) is null
     or (select s.daily_demand from public.report_admin_reorder_suggestions_core(v_store, null, 7, 2, null, array[v_a]) s where s.product_id = v_item) >= v_all then
    raise exception 'reorder core: p_only not honoured';
  end if;
  if exists (select 1 from public.report_admin_reorder_suggestions_core(v_store, null, 7, 2, null, '{}')) then
    raise exception 'reorder core: an empty p_only should leave no sales';
  end if;

  -- Dashboard (as the signed-in admin)
  v := public.report_staff_dashboard_core(null);
  if v <> public.staff_dashboard(null) then raise exception 'the dashboard differs from its core'; end if;
  if (public.report_staff_dashboard_core(null, array[v_a])->>'orders_today')::int <> (v->>'orders_today')::int - 1
     or (public.report_staff_dashboard_core(null, array[v_a])->>'delivered_today')::int <> (v->>'delivered_today')::int - 1 then
    raise exception 'dashboard core: p_exclude not honoured';
  end if;
  v := public.report_staff_dashboard_core(null, null, array[v_a, v_c]);
  if (v->>'orders_today')::int <> 2 or (v->>'delivered_today')::int <> 1 or (v->>'active_orders')::int <> 1
     or (v->>'revenue_today')::bigint <> (select sum(total) from public.orders where id in (v_a, v_c)) then
    raise exception 'dashboard core: p_only not honoured: %', v;
  end if;
  if v->'low_stock' <> 'null'::jsonb or v->'customers' <> 'null'::jsonb
     or public.report_staff_dashboard_core(null)->'low_stock' = 'null'::jsonb or public.report_staff_dashboard_core(null)->'customers' = 'null'::jsonb then
    raise exception 'dashboard core: low stock and customers belong to no order (in without lists, out with p_only): %', v;
  end if;

  -- Every order counts the same: basket and plan history, batches, the metric's wording
  if (select count(*) from public.real_delivered_orders(now() - interval '1 day'))
     <> (select count(*) from public.orders where status = 'delivered' and created_at >= now() - interval '1 day') then
    raise exception 'real_delivered_orders should hold every delivered order';
  end if;
  if not exists (select 1 from public.batch_allocations b join public.stock_movements m on m.id = b.movement_id
                  where m.reference = (select order_number from public.orders where id = v_a) and m.kind = 'sale') then
    raise exception 'an order''s sale should go through the batches';
  end if;
  if (select definition from public.metric_definitions where key = 'orders') ~* 'simulat' then raise exception 'metric wording still mentions simulations'; end if;

  -- The AI role still reads the reports it was given, through the public functions
  execute 'set local role ai_service';
  v := public.admin_control_room();
  v := public.admin_margin_report(current_date - 1, current_date, v_store);
  execute 'reset role';

  -- Customers: no reports
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  if public.staff_dashboard(null) is not null then raise exception 'a customer saw the dashboard'; end if;
  begin
    perform public.admin_margin_report(current_date - 1, current_date);
    raise exception 'expected FORBIDDEN (admin_margin_report)';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  begin
    perform public.admin_control_room();
    raise exception 'expected FORBIDDEN (admin_control_room)';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  begin
    perform public.admin_reorder_suggestions(v_store);
    raise exception 'expected FORBIDDEN (admin_reorder_suggestions)';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', '', true);
  raise notice 'report cores OK';
end $$;

-- 6. A held position: the rider's phone does not move the rider until hold_until has passed
do $$
declare
  v_rider uuid := (select id from public.profiles where phone = '919999900011');
begin
  insert into public.rider_locations (rider_id, lat, lng, hold_until) values (v_rider, 12.5, 77.5, now() + interval '5 minutes')
  on conflict (rider_id) do update set lat = 12.5, lng = 77.5, hold_until = excluded.hold_until;
  perform set_config('request.jwt.claim.sub', v_rider::text, true);
  perform public.rider_update_location(13.1, 77.1, null);
  if (select lat from public.rider_locations where rider_id = v_rider) <> 12.5 then raise exception 'the phone overrode a held position'; end if;
  update public.rider_locations set hold_until = now() - interval '1 minute' where rider_id = v_rider;
  perform public.rider_update_location(13.1, 77.1, null);
  if (select lat from public.rider_locations where rider_id = v_rider) <> 13.1 then raise exception 'the phone could not move the rider after the hold'; end if;
  perform set_config('request.jwt.claim.sub', '', true);
  raise notice 'hold_until OK';
end $$;

-- 7. Support prepares an order change on a ticket; it happens only when an admin approves it. The
-- ticket's log keeps the order before and after; nothing goes to the held admin log.
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_agent uuid := (select id from public.profiles where phone = '919999900096');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_store uuid := (select id from public.stores where code = 'RC01');
  v_addr uuid := (select id from public.addresses where user_id = (select id from public.profiles where phone = '919999900001') order by created_at limit 1);
  v_dal uuid := (select id from public.products where slug = 'toor-dal');
  v_milk uuid := (select id from public.products where slug = 'toned-milk');
  v_order uuid;
  v_number text;
  v_line uuid;
  v_ticket uuid;
  v_edit uuid;
  v_q0 integer;
  v_total bigint;
  v_held bigint := (select count(*) from import_hold.admin_order_log);
  v jsonb;
begin
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v_order := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_milk, 'quantity', 2), jsonb_build_object('product_id', v_dal, 'quantity', 1)), 'cod')->>'order_id')::uuid;
  v_number := (select order_number from public.orders where id = v_order);
  perform public.advance_order(v_order, 'delivered', v_admin, null);
  select quantity into v_q0 from public.inventory where store_id = v_store and product_id = v_milk;
  v_line := (select id from public.order_items where order_id = v_order and product_id = v_milk);
  insert into public.support_tickets (ticket_number, user_id, order_id, category, first_response_due)
  values ('TEST-SPLIT-01', v_user, v_order, 'missing_item', now() + interval '1 hour') returning id into v_ticket;
  perform set_config('request.jwt.claim.sub', v_agent::text, true);
  v_edit := public.support_propose_order_edit(v_ticket, jsonb_build_array(jsonb_build_object('item_id', v_line, 'quantity', 1)), 'one milk missing');
  if (select quantity from public.order_items where id = v_line) <> 2 or (select status from public.support_tickets where id = v_ticket) <> 'waiting_approval' then
    raise exception 'a prepared change must wait for an admin';
  end if;
  begin
    perform public.admin_decide_order_edit(v_edit, true);
    raise exception 'expected FORBIDDEN';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v_total := (select total from public.orders where id = v_order);
  perform public.admin_decide_order_edit(v_edit, true, 'checked the photo');
  if (select quantity::text || '/' || original_quantity || '/' || change from public.order_items where id = v_line) <> '1/2/reduced'
     or (select total from public.orders where id = v_order) <> v_total - (select unit_price from public.order_items where id = v_line) then
    raise exception 'approved change not made: %', (select to_jsonb(i) from public.order_items i where id = v_line);
  end if;
  if (select quantity from public.inventory where store_id = v_store and product_id = v_milk) <> v_q0 + 1
     or not exists (select 1 from public.stock_movements where reference = v_number and kind = 'return' and quantity = 1 and note = 'Support ticket TEST-SPLIT-01') then
    raise exception 'approved change did not put the milk back naming the ticket';
  end if;
  v := (select details from public.support_actions where ticket_id = v_ticket and kind = 'order_edit_decided');
  if not (v->>'approved')::boolean or v->>'order_number' <> v_number or not (v->>'stock_register_updated')::boolean
     or (select (x->>'quantity')::int from jsonb_array_elements(v->'before'->'items') x where (x->>'id')::uuid = v_line) <> 2
     or (select (x->>'quantity')::int from jsonb_array_elements(v->'after'->'items') x where (x->>'id')::uuid = v_line) <> 1 then
    raise exception 'the ticket log should keep the order before and after: %', v;
  end if;
  if (select count(*) from import_hold.admin_order_log) <> v_held then raise exception 'an approval wrote to the held admin log'; end if;
  -- the customer keeps seeing the order as placed; the ticket is open again
  if (select (x->>'quantity')::int from public.order_customer_copies c, jsonb_array_elements(c.snapshot->'items') x where c.order_id = v_order and (x->>'id')::uuid = v_line) <> 2
     or (select e->>'ticket_number' from public.order_customer_copies c, jsonb_array_elements(c.edits) e where c.order_id = v_order) <> 'TEST-SPLIT-01'
     or (select status from public.support_tickets where id = v_ticket) <> 'open'
     or (select status from public.support_order_edits where id = v_edit) <> 'approved' then
    raise exception 'customer copy, ticket preview or ticket status wrong';
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
  raise notice 'support order changes OK';
end $$;

-- 8. Item IDs and the B2B GSTIN rule
do $$
declare
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_buyer uuid := (select id from public.profiles where phone = '919999900064');
  v_shop uuid := (select id from public.stores where code = 'RTS1');
  v_addr uuid := (select id from public.addresses where user_id = (select id from public.profiles where phone = '919999900001') order by created_at limit 1);
  v_dal uuid := (select id from public.products where slug = 'toor-dal');
  v_shop2 uuid;
begin
  -- Item IDs: department + category number + serial; a shop's own items carry the shop code
  if exists (select 1 from public.products where item_code is null)
     or exists (select 1 from public.products where owner_store_id is null and item_code !~ '^[A-Z0-9]{2}[0-9]{2}-[0-9]{4}$') then
    raise exception 'catalogue item IDs wrong: %', (select item_code from public.products where item_code is null or (owner_store_id is null and item_code !~ '^[A-Z0-9]{2}[0-9]{2}-[0-9]{4}$') limit 1);
  end if;
  if exists (select 1 from public.products p join public.stores s on s.id = p.owner_store_id where p.item_code not like s.code || '-%') then
    raise exception 'shop item IDs should start with the shop code';
  end if;

  -- GSTIN: both the buyer and the shop need one for a B2B order
  begin
    insert into public.business_profiles (user_id, business_name) values (v_buyer, 'No GST Traders');
    raise exception 'expected GSTIN_REQUIRED';
  exception when others then
    if sqlerrm <> 'GSTIN_REQUIRED' then raise; end if;
  end;
  begin
    perform public.b2b_gstin_check(v_shop, v_buyer);
    raise exception 'expected BUYER_GSTIN_REQUIRED';
  exception when others then
    if sqlerrm <> 'BUYER_GSTIN_REQUIRED' then raise; end if;
  end;
  insert into public.stores (name, code, address, lat, lng, service_radius_m, kind, delivery_mode)
  values ('No GST Wholesale', 'RTN1', 'Market Road', 12.9760, 77.6010, 10000, 'retailer', 'self') returning id into v_shop2;
  begin
    perform public.b2b_place_order(v_user, v_shop2, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 1)), 'cod');
    raise exception 'expected SHOP_GSTIN_REQUIRED';
  exception when others then
    if sqlerrm <> 'SHOP_GSTIN_REQUIRED' then raise; end if;
  end;
  if exists (select 1 from public.b2b_retailers(12.975, 77.60) where code = 'RTN1') then raise exception 'a shop without GSTIN should not be offered'; end if;
  begin
    update public.stores set gstin = null where id = v_shop;
    raise exception 'expected GSTIN_REQUIRED';
  exception when others then
    if sqlerrm <> 'GSTIN_REQUIRED' then raise; end if;
  end;
  raise notice 'item IDs and GSTIN OK';
end $$;

rollback;
