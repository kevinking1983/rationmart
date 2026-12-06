-- needs build (0178; next-level review points 211 and 209).
-- 1. "Needs you today": one item planted in every group at a store of its own; each line shows (count, the
--    oldest's time, the link already filtered), the groups come most urgent first (Money, Orders and delivery,
--    Stock, Customers, Stores, Checks), a store's page has only its own lines (no checks), a store with nothing
--    has no lines, a settled item leaves its line, and only admins may ask.
-- 2. "Built, waiting for you": every switch of a settings table is in core.setup_switches() (a feature, or
--    marked not a feature); a feature switched Off is listed with what it does and where it is turned on, and
--    leaves the list once On; the AI features Off; the timed jobs missing, paused or failing.
-- Everything is rolled back.
\set ON_ERROR_STOP on
begin;

create function pg_temp.act(p_sub uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', case when p_sub is null then '' else '{"role":"authenticated"}' end, true);
  perform set_config('request.jwt.claim.role', case when p_sub is null then '' else 'authenticated' end, true);
  perform set_config('request.jwt.claim.sub', coalesce(p_sub::text, ''), true);
end;
$$;

-- The line of a key in a list of lines (null when it is not there).
create function pg_temp.line(p_lines jsonb, p_key text) returns jsonb language sql as $$
  select e from jsonb_array_elements(p_lines) e where e->>'key' = p_key;
$$;

create temp table nx (k text primary key, id uuid);

do $$
declare
  v_cat uuid := (select id from public.categories order by sort_order nulls last, name limit 1);
  v_admin uuid;
  v_staff uuid;
  v_user uuid;
  v_rider uuid;
  v_addr uuid;
  v_store uuid;
  v_other uuid;
  v_empty uuid;
  v_p uuid;
  v_o uuid;
  v_o2 uuid;
  v_pay uuid;
  v_t uuid;
  v_sup uuid;
  v_tr uuid;
begin
  perform set_config('ration.any_hours', 'on', true);
  insert into auth.users (phone) values ('919999917801') returning id into v_admin;
  update public.profiles set role = 'admin', full_name = 'Needs Admin' where id = v_admin;
  insert into auth.users (phone) values ('919999917802') returning id into v_staff;
  update public.profiles set role = 'store_staff', full_name = 'Needs Staff' where id = v_staff;
  insert into auth.users (phone) values ('919999917803') returning id into v_rider;
  update public.profiles set role = 'rider', full_name = 'Needs Rider' where id = v_rider;
  insert into auth.users (phone) values ('919999917804') returning id into v_user;
  -- Stores of their own, far from the others, so no other test's rows count on their pages.
  insert into public.stores (name, code, address, lat, lng, service_radius_m, kind, delivery_fee, free_delivery_above, min_order_amount)
  values ('Needs Test Store', 'NDS1', 'Market', 23.26, 77.41, 3000, 'dark_store', 0, 0, 0) returning id into v_store;
  perform core.pricing_keep_store_fees(v_store);
  insert into public.stores (name, code, address, lat, lng, service_radius_m, kind, delivery_fee, free_delivery_above, min_order_amount)
  values ('Needs Other Store', 'NDS2', 'Market', 23.40, 77.50, 3000, 'godown', 0, 0, 0) returning id into v_other;
  insert into public.stores (name, code, address, lat, lng, service_radius_m, kind, delivery_fee, free_delivery_above, min_order_amount)
  values ('Needs Quiet Store', 'NDS3', 'Market', 23.10, 77.30, 3000, 'godown', 0, 0, 0) returning id into v_empty;
  insert into public.store_members (store_id, user_id, role) values (v_store, v_staff, 'staff');
  insert into public.addresses (user_id, line1, city, state, pincode, lat, lng)
  values (v_user, '1 Needs Lane', 'Bhopal', 'Madhya Pradesh', '462001', 23.26, 77.41) returning id into v_addr;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, tax_rate, hsn_code)
  values (v_cat, 'Needs Test Rice', 'nds-rice', '1 kg', 10000, 10000, 0, '1006') returning id into v_p;
  insert into public.inventory (store_id, product_id, quantity, listed) values (v_store, v_p, 50, true), (v_other, v_p, 50, true);

  perform pg_temp.act(v_admin);
  v_o := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_p, 'quantity', 2)), 'cod', null, 0, null)->>'order_id')::uuid;
  v_o2 := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_p, 'quantity', 1)), 'cod', null, 0, null)->>'order_id')::uuid;

  -- ---- Money
  -- A refund the gateway cancelled (failed), 3 hours ago.
  insert into public.payments (order_id, provider, method, amount, status) values (v_o, 'cashfree', 'upi', 20000, 'captured') returning id into v_pay;
  insert into public.refunds (payment_id, amount, status, updated_at) values (v_pay, 8000, 'failed', now() - interval '3 hours');
  -- A customer's dues still open.
  insert into public.customer_dues (user_id, order_id, order_number, reason, amount, breakdown, owed, status, created_at)
  select v_user, o.id, o.order_number, 'refused', 5000, '{}'::jsonb, 5000, 'open', now() - interval '2 days' from public.orders o where o.id = v_o;
  -- A B2B price held by the 30 % check (on this store's shelf, for the test).
  insert into public.b2b_price_holds (store_id, product_id, commodity, source, source_date, source_price, basis, price_before, proposed_price, move_pct, reason, created_at)
  values (v_store, v_p, 'rice', 'dca', current_date, 9000, 'kg', 10000, 14000, 40, 'move', now() - interval '5 hours');
  -- A handover the rider has not confirmed in 30 hours (the handover time is 24 since 0189), so big the store is above its alert amount (₹30,000).
  insert into public.cash_handovers (store_id, rider_id, amount, received_by, created_at) values (v_store, v_rider, 3000000, v_staff, now() - interval '30 hours');
  perform public.run_cash_checks();

  -- ---- Orders and delivery
  insert into public.support_tickets (ticket_number, user_id, order_id, category, first_response_due, created_at)
  values ('NDS-T1', v_user, v_o, 'other', now() - interval '1 hour', now() - interval '90 minutes') returning id into v_t;
  insert into public.support_approvals (ticket_id, amount, destination, rules, facts, requested_by, kind, created_at)
  values (v_t, 5000, 'original', '{}', '{}'::jsonb, v_staff, 'refund', now() - interval '40 minutes'),
         (v_t, 0, null, '{}', '{}'::jsonb, v_staff, 'failed_delivery', now() - interval '30 minutes');
  -- A B2B order the shop has not confirmed, its answer due in 10 minutes.
  update public.orders set status = 'awaiting_confirmation', channel = 'b2b', respond_by = now() + interval '10 minutes' where id = v_o2;

  -- ---- Stock
  insert into public.console_alerts (kind, store_id, product_id, details, opened_at) values ('low_stock', v_store, v_p, '{}'::jsonb, now() - interval '6 hours');
  insert into public.suppliers (name) values ('Needs Supplier') returning id into v_sup;
  insert into public.purchase_orders (supplier_id, store_id, status, expected_at, sent_at) values (v_sup, v_store, 'sent', core.ist_today() - 1, now() - interval '3 days');
  insert into public.stock_transfers (from_store_id, to_store_id, status, sent_at) values (v_other, v_store, 'on_the_way', now() - interval '4 hours');
  insert into public.stock_transfers (from_store_id, to_store_id, status, sent_at, received_at) values (v_other, v_store, 'received', now() - interval '2 days', now() - interval '1 day')
  returning id into v_tr;
  insert into public.stock_transfer_lines (transfer_id, product_id, quantity_sent, quantity_received, received_at) values (v_tr, v_p, 10, 7, now() - interval '1 day');
  insert into public.pick_failures (store_id, product_id, order_id, kind, created_at) values (v_store, v_p, v_o, 'out_of_stock', now() - interval '2 hours');

  -- ---- Stores
  -- The busy rule On, no rider online at the dark store: paused for new 10-minute orders, written 25 minutes ago.
  update public.busy_rules set is_on = true;
  insert into public.store_busy_now (store_id, state, since) values (v_store, 'paused_no_riders', now() - interval '25 minutes')
  on conflict (store_id) do update set state = excluded.state, since = excluded.since;

  -- ---- Checks (they belong to no store)
  insert into public.account_deletions (user_id, kind, source, erase_after, requested_at) values (v_user, 'customer', 'app', now() - interval '1 day', now() - interval '8 days');
  update public.catalog_purge_state set token_seen_at = now() - interval '1 day';
  insert into public.catalog_purges (path, reason, queued_at) values ('/product/nds-rice', 'product', now() - interval '1 hour');

  insert into nx values ('admin', v_admin), ('staff', v_staff), ('store', v_store), ('other', v_other), ('empty', v_empty), ('pay', v_pay), ('o2', v_o2);
  perform pg_temp.act(null);
end $$;

-- ============================================================ 1. Needs you today
do $$
declare
  v_admin uuid := (select id from nx where k = 'admin');
  v_staff uuid := (select id from nx where k = 'staff');
  v_store uuid := (select id from nx where k = 'store');
  v_empty uuid := (select id from nx where k = 'empty');
  r jsonb;
  l jsonb;
  v_keys text[];
  v_groups text[];
  v_order text[] := array['money', 'orders', 'stock', 'customers', 'stores', 'checks'];
  v_k text;
  i integer;
  v_exp jsonb := jsonb_build_object(
    'refunds_failed', jsonb_build_array(1, '/support/refunds'),
    'dues_open', jsonb_build_array(1, '/orders/door#dues'),
    'b2b_prices_held', jsonb_build_array(1, '/inventory/b2b-prices'),
    'cash_unconfirmed', jsonb_build_array(1, '/ops/cash?view=unconfirmed'),
    'cash_over', jsonb_build_array(1, '/ops/cash?view=over'),
    'approvals', jsonb_build_array(1, '/support/approvals?view=refunds'),
    'failed_deliveries', jsonb_build_array(1, '/support/approvals?view=failed_delivery'),
    'b2b_late', jsonb_build_array(1, '/orders/history?view=b2b_waiting'),
    'low_stock', jsonb_build_array(1, '/inventory/levels?store=' || v_store),
    'purchase_orders', jsonb_build_array(1, '/buying/orders?view=due&store=' || v_store),
    'transfers_on_the_way', jsonb_build_array(1, '/stock/transfers?view=on_the_way&store=' || v_store),
    'transfer_gaps', jsonb_build_array(1, '/stock/transfers?view=gaps&store=' || v_store),
    'packing_mismatch', jsonb_build_array(1, '/stock/checks?view=out_of_stock&store=' || v_store),
    'tickets_overdue', jsonb_build_array(1, '/support?view=overdue'),
    'paused_stores', jsonb_build_array(1, '/stores/log?view=paused&store=' || v_store || '#busy'));
begin
  -- Only admins.
  perform pg_temp.act(v_staff);
  begin
    perform public.admin_needs_you_today(null);
    raise exception 'staff must be refused';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  if has_function_privilege('anon', 'public.admin_needs_you_today(uuid)', 'execute') then raise exception 'anon may call admin_needs_you_today'; end if;
  if has_function_privilege('authenticated', 'core.needs_you_today(uuid)', 'execute') then raise exception 'core.needs_you_today is open'; end if;

  perform pg_temp.act(v_admin);
  -- The store's page: every planted line, with its count, its oldest time and its filtered link; no checks.
  r := public.admin_needs_you_today(v_store)->'lines';
  for v_k in select jsonb_object_keys(v_exp) loop
    l := pg_temp.line(r, v_k);
    if l is null then raise exception 'store page: no line %: %', v_k, r; end if;
    if (l->>'count')::int <> (v_exp->v_k->>0)::int then raise exception 'store page: % count %', v_k, l; end if;
    if l->>'href' <> v_exp->v_k->>1 then raise exception 'store page: % link %', v_k, l; end if;
    if v_k <> 'cash_over' and (l->>'oldest_at') is null then raise exception 'store page: % has no oldest time: %', v_k, l; end if;
  end loop;
  if jsonb_array_length(r) <> 15 then raise exception 'store page: % lines, expected 15: %', jsonb_array_length(r), r; end if;
  if exists (select 1 from jsonb_array_elements(r) e where e->>'group' = 'checks') then raise exception 'store page: checks belong to no store'; end if;
  -- How long the oldest has waited: the refund failed 3 hours ago; the PO was due from the start of yesterday.
  if abs(extract(epoch from now() - (pg_temp.line(r, 'refunds_failed')->>'oldest_at')::timestamptz) - 3 * 3600) > 60 then
    raise exception 'refund oldest: %', pg_temp.line(r, 'refunds_failed');
  end if;
  if (pg_temp.line(r, 'purchase_orders')->>'oldest_at')::timestamptz <> core.ist_day_start(core.ist_today() - 1) then
    raise exception 'PO oldest: %', pg_temp.line(r, 'purchase_orders');
  end if;
  if (pg_temp.line(r, 'refunds_failed')->>'amount')::bigint <> 8000 or (pg_temp.line(r, 'dues_open')->>'amount')::bigint <> 5000 then
    raise exception 'money amounts: %', r;
  end if;
  -- The groups come most urgent first and never come back.
  select array_agg(e->>'group' order by n) into v_groups from jsonb_array_elements(r) with ordinality x(e, n);
  for i in 2 .. array_length(v_groups, 1) loop
    if array_position(v_order, v_groups[i]) < array_position(v_order, v_groups[i - 1]) then raise exception 'groups out of order: %', v_groups; end if;
  end loop;
  if v_groups[1] <> 'money' or v_groups[array_length(v_groups, 1)] <> 'stores' then raise exception 'groups: %', v_groups; end if;
  -- A count is never 0 (a line with nothing is left out).
  if exists (select 1 from jsonb_array_elements(r) e where (e->>'count')::int < 1) then raise exception 'empty line shown'; end if;

  -- A store with nothing waiting: no lines at all.
  r := public.admin_needs_you_today(v_empty)->'lines';
  if r <> '[]'::jsonb then raise exception 'quiet store: %', r; end if;

  -- All stores: the checks too, last, with their links.
  r := public.admin_needs_you_today(null)->'lines';
  foreach v_k in array array['pricing_to_review', 'deletions_stuck', 'purges_stuck'] loop
    l := pg_temp.line(r, v_k);
    if l is null or l->>'group' <> 'checks' or (l->>'count')::int < 1 then raise exception 'all stores: no check %: %', v_k, r; end if;
  end loop;
  if pg_temp.line(r, 'pricing_to_review')->>'href' <> '/pricing?view=to_review' or pg_temp.line(r, 'deletions_stuck')->>'href' <> '/people/deletions?view=late'
     or pg_temp.line(r, 'purges_stuck')->>'href' <> '/reports/speed#purge' then
    raise exception 'checks links: %', r;
  end if;
  if r->(jsonb_array_length(r) - 1)->>'group' <> 'checks' then raise exception 'checks come last: %', r; end if;
  -- All stores' links go to the list without a store, except where the page shows one store at a time.
  if pg_temp.line(r, 'transfers_on_the_way')->>'href' <> '/stock/transfers?view=on_the_way' or pg_temp.line(r, 'paused_stores')->>'href' <> '/stores/log?view=paused#busy' then
    raise exception 'all-stores links: %', r;
  end if;
  if pg_temp.line(r, 'low_stock')->>'href' !~ '^/inventory/levels\?store=[0-9a-f-]{36}$' then raise exception 'low stock link: %', pg_temp.line(r, 'low_stock'); end if;

  -- Settled items leave their lines: the refund paid outside, the approvals decided, the B2B order confirmed.
  perform pg_temp.act(null);
  update public.refunds set status = 'paid_outside', resolved_at = now() where payment_id = (select id from nx where k = 'pay');
  update public.support_approvals set status = 'approved', decided_at = now() where ticket_id in (select id from public.support_tickets where ticket_number = 'NDS-T1');
  update public.orders set status = 'placed' where id = (select id from nx where k = 'o2');
  update public.pick_failures set resolved_at = now() where store_id = v_store;
  perform pg_temp.act(v_admin);
  r := public.admin_needs_you_today(v_store)->'lines';
  foreach v_k in array array['refunds_failed', 'approvals', 'failed_deliveries', 'b2b_late', 'packing_mismatch'] loop
    if pg_temp.line(r, v_k) is not null then raise exception 'settled % still shown: %', v_k, r; end if;
  end loop;
  if jsonb_array_length(r) <> 10 then raise exception 'after settling: %', r; end if;
  perform pg_temp.act(null);
end $$;

-- ============================================================ 2. Built, waiting for you
do $$
declare
  v_admin uuid := (select id from nx where k = 'admin');
  v_staff uuid := (select id from nx where k = 'staff');
  v_missing text;
  v_extra text;
  r jsonb;
  s jsonb;
begin
  -- Every switch of a settings table is in the one list (a feature, or marked not a feature): a table whose
  -- changes go to the settings log, or named *_settings / *_rules; its true/false columns, but its id.
  select string_agg(c.relname || '.' || a.attname, ', ' order by c.relname, a.attname) into v_missing
    from pg_class c join pg_namespace ns on ns.oid = c.relnamespace and ns.nspname = 'public'
    join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped and a.atttypid = 'boolean'::regtype and a.attname <> 'id'
   where c.relkind = 'r'
     and (c.relname ~ '_(settings|rules)$'
          or exists (select 1 from pg_trigger t join pg_proc p on p.oid = t.tgfoid where t.tgrelid = c.oid and p.proname = 'log_setting_change'))
     and not exists (select 1 from core.setup_switches() x where x.table_name = c.relname and x.column_name = a.attname);
  if v_missing is not null then
    raise exception 'switches missing from core.setup_switches() (add each as a feature or as not a feature): %', v_missing;
  end if;
  -- And nothing listed that is not there (a renamed column), each feature with its words and its page.
  select string_agg(x.key, ', ') into v_extra from core.setup_switches() x
   where not exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = x.table_name and c.column_name = x.column_name);
  if v_extra is not null then raise exception 'switches listed but not there: %', v_extra; end if;
  if exists (select 1 from core.setup_switches() x where x.feature and (x.href is null or x.does is null or x.href !~ '^/')) then
    raise exception 'a feature without its words or its page';
  end if;

  perform pg_temp.act(v_staff);
  begin
    perform public.admin_setup_waiting();
    raise exception 'staff must be refused';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  if has_function_privilege('anon', 'public.admin_setup_waiting()', 'execute') then raise exception 'anon may call admin_setup_waiting'; end if;

  -- The wallet Off: listed with what it does and where it is turned on; On: gone. A choice (a home row) Off
  -- is never listed.
  perform pg_temp.act(null);
  update public.wallet_settings set is_on = false;
  update public.home_row_settings set deals_on = false;
  update public.ai_features set mode = 'off' where key = 'what_if';
  update public.ai_features set mode = 'admins_only' where key = 'ask_data';
  perform pg_temp.act(v_admin);
  r := public.admin_setup_waiting();
  s := (select e from jsonb_array_elements(r->'switches') e where e->>'key' = 'wallet_settings.is_on');
  if s is null or s->>'href' <> '/settings#wallet' or s->>'label' <> 'Wallet' or coalesce(s->>'does', '') = '' then raise exception 'wallet Off: %', r->'switches'; end if;
  if exists (select 1 from jsonb_array_elements(r->'switches') e where e->>'key' like 'home_row_settings.%') then raise exception 'a home row is not a feature'; end if;
  if not exists (select 1 from jsonb_array_elements(r->'ai_off') e where e->>'key' = 'what_if')
     or exists (select 1 from jsonb_array_elements(r->'ai_off') e where e->>'key' = 'ask_data') then
    raise exception 'AI features Off: %', r->'ai_off';
  end if;
  perform pg_temp.act(null);
  update public.wallet_settings set is_on = true;
  perform pg_temp.act(v_admin);
  r := public.admin_setup_waiting();
  if exists (select 1 from jsonb_array_elements(r->'switches') e where e->>'key' = 'wallet_settings.is_on') then raise exception 'wallet On still listed'; end if;

  perform pg_temp.act(null);
end $$;

-- The timed jobs. Without pg_cron (as in CI) the card says so; with it (a stand-in here when it is not installed):
-- a job missing, one paused and one whose last run failed are listed, a healthy one is not.
do $$
declare
  v_admin uuid := (select id from nx where k = 'admin');
  r jsonb;
  v_fake boolean := to_regclass('cron.job') is null;
begin
  if v_fake then
    perform pg_temp.act(v_admin);
    r := public.admin_setup_waiting();
    if (r->>'cron')::boolean or r->'jobs' <> '[]'::jsonb then raise exception 'without pg_cron: %', r; end if;
    perform pg_temp.act(null);
    create schema cron;
    create table cron.job (jobid bigint primary key, jobname text, active boolean);
    create table cron.job_run_details (jobid bigint, status text, start_time timestamptz);
    insert into cron.job select row_number() over (order by j.jobname), j.jobname, true from core.setup_jobs() j
     where j.jobname not in ('ration-cash-checks');
    update cron.job set active = false where jobname = 'ration-notifier';
    insert into cron.job_run_details select jobid, 'failed', now() - interval '5 minutes' from cron.job where jobname = 'ration-payments-worker';
    insert into cron.job_run_details select jobid, 'succeeded', now() - interval '5 minutes' from cron.job where jobname = 'ration-housekeeping';
  end if;
  perform pg_temp.act(v_admin);
  r := public.admin_setup_waiting();
  if v_fake then
    if not (r->>'cron')::boolean then raise exception 'cron: %', r; end if;
    if (select jsonb_object_agg(e->>'name', e->>'state') from jsonb_array_elements(r->'jobs') e)
       <> '{"ration-cash-checks": "missing", "ration-notifier": "paused", "ration-payments-worker": "failing"}'::jsonb then
      raise exception 'jobs: %', r->'jobs';
    end if;
    if exists (select 1 from jsonb_array_elements(r->'jobs') e where coalesce(e->>'label', '') = '' or coalesce(e->>'does', '') = '') then
      raise exception 'a job without its words: %', r->'jobs';
    end if;
  end if;
  perform pg_temp.act(null);
end $$;

rollback;
