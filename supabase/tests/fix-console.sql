-- Runs after smoke.sql (build "console", 0165: the scheduled Console and AI fixes of the 4 Dec 2026
-- code check). Each block names its TODO label. Everything here is rolled back.
\set ON_ERROR_STOP on
begin;
insert into auth.users (phone) select x from unnest(array['919999916501', '919999916502', '919999916503', '919999916504', '919999916505']) x
 where not exists (select 1 from auth.users u where u.phone = x);
-- A second admin (R23).
update public.profiles set role = 'admin' where phone = '919999916505';

-- ============================================================ r4: no model named in ai_features' default
do $$
begin
  if (select column_default from information_schema.columns where table_schema = 'public' and table_name = 'ai_features' and column_name = 'model') is not null then
    raise exception 'r4: ai_features.model still has a default';
  end if;
  if exists (select 1 from public.ai_features where model is not null) then
    raise exception 'r4: ai_features.model still holds a model name';
  end if;
  -- A new feature needs no model.
  insert into public.ai_features (key, name, purpose, success_measure, fallback) values ('fix_console_test', 'Test', 'x', 'x', 'x');
end $$;

-- ============================================================ r4: addresses and names out of AI requests
-- The same cases as supabase/functions/ai-assist/util_test.ts (redact).
do $$
declare
  c record;
begin
  for c in select * from (values
    ('My name is Ravi Kumar, H.No 8-2-293/82/A, Road No. 12, Banjara Hills 500034, call 9848022338', 'My name is [name], [address], [address], Banjara Hills [pin], call [number]'),
    ('Flat No. 302 and flat 405, plot 45, flat 20% off, Block C-12, room 4', '[address] and [address], [address], flat 20% off, [address], [address]'),
    ('Mr. Suresh Reddy and my brother Arjun will collect; Lakshmi garu, Sharma ji', '[name] and my brother [name] will collect; [name], [name]'),
    ('Amul Butter 500 g, This is Amul Butter, Dr Oetker, #12-3-45 and item #2', 'Amul Butter 500 g, This is Amul Butter, Dr Oetker, [address] and item #2'),
    ('order RT26482910365571, 3rd cross, door no 4-5, D.No 7/12, house 12', 'order RT26482910365571, 3rd cross, [address], [address], [address]'),
    -- rvconsole (0169): "name:" only at the start of a line ("Brand name: Tata Salt" is product text).
    (E'mera naam ravi hai\nname: Sita Devi', E'mera naam [name] hai\nname: [name]')
  ) as x(said, sent) loop
    if public.ai_redact(c.said) is distinct from c.sent then
      raise exception 'r4 redact: % gave %', c.said, public.ai_redact(c.said);
    end if;
  end loop;
end $$;

-- ============================================================ r4: the support limits in Settings, logged
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_cust uuid := (select id from public.profiles where phone = '919999916501');
  v jsonb;
begin
  if v_admin is null then raise exception 'test data missing (run after smoke.sql)'; end if;
  perform set_config('request.jwt.claim.sub', v_cust::text, true);
  begin
    perform public.admin_update_support_rules('{"goodwill_limit": 100000}');
    raise exception 'r4: a customer changed the support limits';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v := public.admin_update_support_rules('{"goodwill_limit": 7500, "approval_above": 25000, "approve_full_order": false, "resolution_hours": 12}');
  if (v->>'goodwill_limit')::bigint <> 7500 or (v->>'approval_above')::bigint <> 25000 or (v->>'approve_full_order')::boolean or (v->>'resolution_hours')::int <> 12
     or (v->>'repeat_claims')::int <> 3 then
    raise exception 'r4 support limits: %', v;
  end if;
  if not exists (select 1 from public.admin_settings_log where setting = 'support' and admin_id = v_admin and (after->>'goodwill_limit')::bigint = 7500) then
    raise exception 'r4: the support limits change is not in the settings log';
  end if;
  foreach v in array array['{"goodwill_limit": -1}'::jsonb, '{"approval_above": 0}', '{"resolution_hours": "x"}', '{"complaint_window_hours": 1}'] loop
    begin
      perform public.admin_update_support_rules(v);
      raise exception 'r4: % accepted', v;
    exception when sqlstate 'P0001' then
      if sqlerrm <> 'BAD_REQUEST' then raise; end if;
    end;
  end loop;
  perform set_config('request.jwt.claim.sub', '', true);
end $$;

-- ============================================================ R29: What-if goes through ai_begin
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
begin
  update public.ai_features set mode = 'admins_only' where key = 'what_if';
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  -- Before: AI_BUDGET_REACHED for ever (a budget of 0), so What-if could not use ai_begin's limits.
  perform public.ai_begin_checks('what_if');
  -- The 12-a-minute limit holds for What-if's tries.
  insert into public.ai_recommendations (feature, requested_by, subject_type, status, service_version)
  select 'what_if', v_admin, 'what_if_change', 'pending', 'test' from generate_series(1, 12);
  begin
    perform public.ai_begin_checks('what_if');
    raise exception 'R29: a 13th try in a minute was allowed';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'AI_TOO_FAST' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', '', true);
end $$;

-- ============================================================ R26: exports of customers' details are recorded
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_cust uuid := (select id from public.profiles where phone = '919999916501');
  r public.console_export_log%rowtype;
begin
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.console_record_export('orders', 1234, '{"q": "9848022338", "status": ["delivered"]}');
  select * into r from public.console_export_log where person_id = v_admin order by id desc limit 1;
  if r.what <> 'orders' or r.rows <> 1234 or r.role <> 'admin' or r.filters <> array['q', 'status'] or r.at is null then
    raise exception 'R26: recorded %', to_jsonb(r);
  end if;
  if to_jsonb(r)::text like '%9848022338%' then raise exception 'R26: a filter''s value (a phone) was kept'; end if;
  perform set_config('request.jwt.claim.sub', v_cust::text, true);
  begin
    perform public.console_record_export('orders', 1);
    raise exception 'R26: a customer recorded an export';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  -- Admins only read it (the test runs as the database owner, so the rule is checked by its definition).
  if (select qual from pg_policies where tablename = 'console_export_log') <> 'is_admin()' then raise exception 'R26: who reads the export log'; end if;
  perform set_config('request.jwt.claim.sub', '', true);
end $$;

-- ============================================================ R6: a transfer keeps the batch and expiry
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_cat uuid := (select id from public.categories order by sort_order nulls last, name limit 1);
  v_a uuid; v_b uuid; p uuid;
begin
  insert into public.stores (name, code, kind, address, lat, lng, service_radius_m) values ('Fix Console A', 'FXCA', 'dark_store', '1 A Street', 24.92, 79.62, 3000) returning id into v_a;
  insert into public.stores (name, code, kind, address, lat, lng, service_radius_m) values ('Fix Console B', 'FXCB', 'dark_store', '1 B Street', 24.93, 79.63, 3000) returning id into v_b;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, tax_rate, hsn_code) values (v_cat, 'Fix Curd', 'fixc-curd', '400 g', 5000, 5000, 0, '0403') returning id into p;
  -- Two deliveries at A: 5 expiring sooner (batch C1), 10 later (batch C2).
  perform set_config('ration.batch_code', 'C1', true);
  perform set_config('ration.batch_expiry', (current_date + 4)::text, true);
  perform public.apply_stock_change(v_a, p, 5, 'intake', 'BILL-1', 'test', 2000, false);
  perform set_config('ration.batch_code', 'C2', true);
  perform set_config('ration.batch_expiry', (current_date + 9)::text, true);
  perform public.apply_stock_change(v_a, p, 10, 'intake', 'BILL-2', 'test', 2100, false);
  perform set_config('ration.batch_code', '', true);
  perform set_config('ration.batch_expiry', '', true);
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  -- transfer build (0172): a one-line sheet, received when B confirms it.
  perform set_config('test.sheet', public.staff_transfer_stock(v_a, v_b, p, 8, 'to B')::text, true);
  perform public.staff_confirm_transfer(current_setting('test.sheet')::uuid, (select jsonb_agg(jsonb_build_object('line_id', l.id, 'received', l.quantity_sent))
                                          from public.stock_transfer_lines l where l.transfer_id = current_setting('test.sheet')::uuid), null);
  perform set_config('request.jwt.claim.sub', '', true);
  -- B has the same units: 5 of C1 (first to expire left first) and 3 of C2, with their expiry and cost.
  if (select array_agg(format('%s:%s:%s:%s', batch_code, expiry_date - current_date, quantity_left, unit_cost) order by batch_code)
        from public.stock_batches where store_id = v_b and product_id = p and quantity_left > 0) is distinct from array['C1:4:5:2000', 'C2:9:3:2100'] then
    raise exception 'R6: batches at B: %', (select jsonb_agg(to_jsonb(b) - 'id') from public.stock_batches b where b.store_id = v_b and b.product_id = p);
  end if;
  if (select quantity_left from public.stock_batches where store_id = v_a and product_id = p and batch_code = 'C2') <> 7 then
    raise exception 'R6: A keeps 7 of C2';
  end if;
  if (select quantity from public.inventory where store_id = v_b and product_id = p) <> 8 then raise exception 'R6: B''s stock'; end if;
end $$;

-- ============================================================ R23: the admin who filed for someone does not also erase it now
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_admin2 uuid := (select id from public.profiles where phone = '919999916505');
  v_cust uuid := (select id from public.profiles where phone = '919999916502');
  v_id uuid;
begin
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v_id := public.admin_request_account_deletion('919999916502', 'Called support');
  begin
    perform public.admin_erase_account_now(v_id);
    raise exception 'R23: the admin who filed it erased it at once';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'SECOND_ADMIN' then raise; end if;
  end;
  -- Another admin may.
  perform set_config('request.jwt.claim.sub', v_admin2::text, true);
  perform public.admin_erase_account_now(v_id);
  if (select status from public.account_deletions where id = v_id) <> 'done' or (select done_by from public.account_deletions where id = v_id) <> v_admin2 then
    raise exception 'R23: a second admin could not erase it';
  end if;
  -- The person's own request: one admin, as before.
  v_cust := (select id from public.profiles where phone = '919999916503');
  insert into public.account_deletions (user_id, kind, source, requested_by, erase_after) values (v_cust, 'customer', 'app', v_cust, now() + interval '7 days') returning id into v_id;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.admin_erase_account_now(v_id);
  if (select status from public.account_deletions where id = v_id) <> 'done' then raise exception 'R23: the person''s own request'; end if;
  perform set_config('request.jwt.claim.sub', '', true);
end $$;

-- ============================================================ P3: reminders handed over 10 at a time, and again when not confirmed
create temporary table fix_console_posts (n integer) on commit drop;
create or replace function core.notify_post(p_body jsonb)
returns void language plpgsql as $$
begin
  insert into fix_console_posts values (jsonb_array_length(p_body->'sends'));
end;
$$;
do $$
declare
  v_user uuid := (select id from public.profiles where phone = '919999916504');
  v jsonb;
begin
  update public.notify_sends set status = 'dropped' where status = 'queued';
  -- 12 handed over 20 minutes ago and never confirmed (a batch cut short), 13 new, 1 handed over 5 minutes ago.
  insert into public.notify_sends (user_id, hook, occasion, title, body, planned_at, posted_at)
  select v_user, 'test', 'test', 'T', 'B', now() - interval '30 minutes', case when g <= 12 then now() - interval '20 minutes' end from generate_series(1, 25) g;
  insert into public.notify_sends (user_id, hook, occasion, title, body, planned_at, posted_at)
  values (v_user, 'test', 'test', 'T', 'recent', now() - interval '10 minutes', now() - interval '5 minutes');
  v := public.run_notifier();
  if (v->>'posted')::int <> 25 then raise exception 'P3: handed over %, want 25 (the unconfirmed ones again)', v; end if;
  if (select max(n) from fix_console_posts) > 10 or (select sum(n) from fix_console_posts) <> 25 then
    raise exception 'P3: batches %', (select array_agg(n) from fix_console_posts);
  end if;
  if (select posted_at from public.notify_sends where body = 'recent') > now() - interval '4 minutes' then
    raise exception 'P3: a reminder handed over 5 minutes ago was handed over again';
  end if;
  -- notify-order's confirmation of one: it is sent, and not handed over again.
  perform public.notify_sends_delivered(jsonb_build_array(jsonb_build_object('id', (select id from public.notify_sends where body = 'recent'), 'devices', 1)));
  if (select status from public.notify_sends where body = 'recent') <> 'sent' then raise exception 'P3: confirmation'; end if;
end $$;

-- ============================================================ P5: target 1 counts the answers customers wait for
do $$
declare
  v jsonb;
begin
  insert into public.speed_samples (source, name, ms, at)
  select 'server', 'place-order', 100, now() - interval '1 hour' from generate_series(1, 20)
  union all select 'server', 'ai-assist', 5000, now() - interval '1 hour' from generate_series(1, 20)
  union all select 'server', 'assign-riders', 4000, now() - interval '1 hour' from generate_series(1, 20);
  v := core.speed_p95('server', now() - interval '2 hours', now());
  if (v->>'p95_ms')::int <> 100 or (v->>'samples')::int <> 20 then
    raise exception 'P5: server target counts background jobs and the AI: %', v;
  end if;
end $$;

-- ============================================================ P10: the duplicate index is gone
do $$
begin
  if to_regclass('public.product_reviews_user_idx') is not null then raise exception 'P10: product_reviews_user_idx still there'; end if;
  if to_regclass('public.product_reviews_user_product_idx') is null then raise exception 'P10: the covering index went too'; end if;
end $$;

rollback;
