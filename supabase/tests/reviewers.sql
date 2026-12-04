-- Runs after the other tests (0112). What the app reviewers need:
-- A. A customer deletes their account: it waits the grace days, "Keep my account" stops it, an open
--    order holds it, then the timed job empties it: personal data gone, orders, the wallet and dues
--    kept under "Deleted customer", the login gone so the same phone starts a new account; a rider's
--    earned line is not touched.
-- B. A delivery partner's request waits for an admin, who erases it; staff cannot delete themselves.
-- C. Admins: requests filed for a customer, cancelled, the grace days setting (logged); others refused.
-- D. Reporting an AI answer: phone numbers and e-mail addresses removed, only the reporter's own
--    suggestion linked, a daily limit; admins list and mark them; others refused.
-- Everything here is rolled back.
\set ON_ERROR_STOP on
begin;
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_staff uuid := (select id from public.profiles where phone = '919999900098');
  v_other uuid := (select id from public.profiles where phone = '919999900001');
  v_cust uuid;
  v_rider uuid;
  v_new uuid;
  v_src public.orders%rowtype;
  v_o1 uuid := gen_random_uuid();
  v_o2 uuid := gen_random_uuid();
  v_line_before jsonb;
  v jsonb;
  v_id uuid;
  v_n integer;
  v_failed boolean;
begin
  if v_admin is null or v_staff is null or v_other is null then
    raise exception 'test people missing (run after smoke.sql)';
  end if;
  perform set_config('ration.silent', 'on', true);
  insert into auth.users (phone, raw_user_meta_data) values ('919999900301', '{"full_name": "Asha Test"}') returning id into v_cust;
  insert into auth.users (phone) values ('919999900302') returning id into v_rider;
  update public.profiles set full_name = 'Asha Test', email = 'asha@example.com', wallet_balance = 5000 where id = v_cust;
  update public.profiles set full_name = 'Ravi Rider', role = 'rider' where id = v_rider;
  insert into public.addresses (user_id, line1, city, state, pincode, lat, lng)
  values (v_cust, '12 Secret Lane', 'Bengaluru', 'KA', '560001', 12.97, 77.6);
  insert into public.push_tokens (user_id, token, platform) values (v_cust, 'tok-asha', 'android');
  insert into public.analytics_events (user_id, session_id, app, event, query) values (v_cust, 's1', 'web', 'search', 'atta');

  -- Two orders: one delivered by our rider (paid by distance), one still open.
  select * into v_src from public.orders where status = 'delivered' and business_snapshot is null and address_snapshot ? 'lat' order by created_at limit 1;
  if v_src.id is null then raise exception 'no delivered order to copy'; end if;
  insert into public.orders select * from jsonb_populate_record(null::public.orders, to_jsonb(v_src) || jsonb_build_object(
    'id', v_o1, 'order_number', 'RTDEL' || substr(replace(v_o1::text, '-', ''), 1, 10), 'user_id', v_cust, 'rider_id', v_rider,
    'customer_note', 'Call my wife on 9876543210',
    'address_snapshot', jsonb_build_object('line1', '12 Secret Lane', 'recipient_name', 'Asha', 'recipient_phone', '919999900301',
                                           'city', 'Bengaluru', 'state', 'KA', 'pincode', '560001', 'lat', 12.97, 'lng', 77.6)));
  insert into public.orders select * from jsonb_populate_record(null::public.orders, to_jsonb(v_src) || jsonb_build_object(
    'id', v_o2, 'order_number', 'RTOPN' || substr(replace(v_o2::text, '-', ''), 1, 10), 'user_id', v_cust, 'rider_id', null,
    'status', 'placed', 'delivered_at', null,
    'address_snapshot', jsonb_build_object('line1', '12 Secret Lane', 'city', 'Bengaluru', 'state', 'KA', 'pincode', '560001', 'lat', 12.97, 'lng', 77.6)));
  select to_jsonb(l) - 'updated_at' into v_line_before from public.rider_tab_lines l where l.order_id = v_o1;
  if v_line_before is null then raise exception 'no rider tab line for the delivered order'; end if;

  -- A. The customer asks.
  perform set_config('request.jwt.claim.sub', v_cust::text, true);
  v := public.my_account_deletion();
  if not (v->>'can_delete')::boolean or (v->>'waiting')::boolean or (v->>'grace_days')::int <> 7 or (v->>'wallet_balance')::bigint <> 5000 then
    raise exception 'A: before asking: %', v;
  end if;
  begin
    perform public.request_account_deletion(null, 'console');
    raise exception 'A: an unknown source was accepted';
  exception when others then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;
  v := public.request_account_deletion('Moving away', 'app');
  if not (v->>'waiting')::boolean or (v->>'erase_after')::timestamptz not between now() + interval '7 days' - interval '1 minute' and now() + interval '7 days' + interval '1 minute'
     or v->>'waiting_for' <> 'open_orders' then
    raise exception 'A: after asking: %', v;
  end if;
  perform public.request_account_deletion(null, 'website');
  if (select count(*) from public.account_deletions where user_id = v_cust) <> 1 then raise exception 'A: asking twice made two requests'; end if;
  v := public.cancel_account_deletion();
  if (v->>'waiting')::boolean or (select status from public.account_deletions where user_id = v_cust) <> 'cancelled'
     or (select cancelled_by from public.account_deletions where user_id = v_cust) <> v_cust then
    raise exception 'A: Keep my account did not stop it: %', v;
  end if;
  perform public.request_account_deletion('Moving away', 'website');
  select id into v_id from public.account_deletions where user_id = v_cust and status = 'waiting';
  if (select source from public.account_deletions where id = v_id) <> 'website' then raise exception 'A: source not kept'; end if;
  begin
    perform public.admin_account_deletions(null, 10);
    raise exception 'A: a customer read the deletion list';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;

  -- Not before the grace days; then an open order holds it.
  perform set_config('request.jwt.claim.sub', '', true);
  if public.run_account_deletions() <> 0 then raise exception 'A: erased before the grace days'; end if;
  update public.account_deletions set erase_after = now() - interval '1 minute' where id = v_id;
  if public.run_account_deletions() <> 0 then raise exception 'A: erased with an open order'; end if;
  if (select waiting_for from public.account_deletions where id = v_id) <> 'open_orders' then raise exception 'A: waiting_for not set'; end if;
  if (select phone from public.profiles where id = v_cust) <> '919999900301' then raise exception 'A: something was erased while waiting'; end if;

  update public.orders set status = 'cancelled', cancelled_at = now() where id = v_o2;
  if public.run_account_deletions() <> 1 then raise exception 'A: not erased once nothing was open'; end if;
  if (select status from public.account_deletions where id = v_id) <> 'done' or (select done_by from public.account_deletions where id = v_id) is not null
     or (select phone_hash from public.account_deletions where id = v_id) <> encode(sha256(convert_to('919999900301', 'UTF8')), 'hex') then
    raise exception 'A: request not closed: %', (select to_jsonb(d) from public.account_deletions d where id = v_id);
  end if;
  if (select (full_name, phone, email, referral_code) is distinct from ('Deleted customer'::text, null::text, null::text, null::text) from public.profiles where id = v_cust) then
    raise exception 'A: profile not emptied: %', (select to_jsonb(p) from public.profiles p where id = v_cust);
  end if;
  if (select phone from auth.users where id = v_cust) is not null or (select raw_user_meta_data from auth.users where id = v_cust) <> '{}'::jsonb then
    raise exception 'A: login not removed';
  end if;
  if exists (select 1 from public.addresses where user_id = v_cust) or exists (select 1 from public.push_tokens where user_id = v_cust)
     or exists (select 1 from public.analytics_events where user_id = v_cust) then
    raise exception 'A: personal data left';
  end if;
  -- Kept: the orders (street address gone; the delivery point only where a rider was paid by it), the wallet.
  if (select count(*) from public.orders where user_id = v_cust) <> 2 or (select wallet_balance from public.profiles where id = v_cust) <> 5000 then
    raise exception 'A: orders or wallet not kept';
  end if;
  v := (select address_snapshot from public.orders where id = v_o1);
  if v ? 'line1' or v ? 'recipient_phone' or v ? 'recipient_name' or v->>'pincode' <> '560001' or (v->>'lat')::numeric <> 12.97 or not (v ? 'erased')
     or (select customer_note from public.orders where id = v_o1) is not null then
    raise exception 'A: delivered order address: %', v;
  end if;
  v := (select address_snapshot from public.orders where id = v_o2);
  if v ? 'line1' or v ? 'lat' or v->>'city' <> 'Bengaluru' then raise exception 'A: open order address: %', v; end if;
  if (select to_jsonb(l) - 'updated_at' from public.rider_tab_lines l where l.order_id = v_o1) is distinct from v_line_before then
    raise exception 'A: the rider''s line changed';
  end if;
  if (select summary->'kept'->>'wallet_balance' from public.account_deletions where id = v_id) <> '5000'
     or not (select (summary->>'login_removed')::boolean from public.account_deletions where id = v_id) then
    raise exception 'A: summary: %', (select summary from public.account_deletions where id = v_id);
  end if;
  -- The same phone starts a new, empty account.
  insert into auth.users (phone) values ('919999900301') returning id into v_new;
  if (select phone from public.profiles where id = v_new) <> '919999900301' or v_new = v_cust then raise exception 'A: the phone cannot start again'; end if;

  -- B. A delivery partner asks; it waits for an admin. Staff are refused.
  perform set_config('request.jwt.claim.sub', v_rider::text, true);
  v := public.request_account_deletion(null, 'rider_app');
  if v->>'kind' <> 'rider' or v->>'erase_after' is not null then raise exception 'B: rider request: %', v; end if;
  perform set_config('request.jwt.claim.sub', '', true);
  update public.account_deletions set requested_at = now() - interval '60 days' where user_id = v_rider;
  if public.run_account_deletions() <> 0 then raise exception 'B: the job erased a delivery partner'; end if;
  foreach v_id in array array[v_staff, v_admin] loop
    perform set_config('request.jwt.claim.sub', v_id::text, true);
    if (public.my_account_deletion()->>'can_delete')::boolean then raise exception 'B: staff offered deletion'; end if;
    begin
      perform public.request_account_deletion(null, 'app');
      raise exception 'B: staff deleted themselves';
    exception when others then
      if sqlerrm <> 'STAFF_ACCOUNT' then raise; end if;
    end;
  end loop;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  select id into v_id from public.account_deletions where user_id = v_rider and status = 'waiting';
  v := public.admin_erase_account_now(v_id);
  if (select (full_name, phone) is distinct from ('Deleted delivery partner'::text, null::text) from public.profiles where id = v_rider)
     or (select done_by from public.account_deletions where id = v_id) <> v_admin then
    raise exception 'B: rider not erased under the admin: %', v;
  end if;
  if (select count(*) from public.orders where rider_id = v_rider) <> 1 then raise exception 'B: the rider''s delivery not kept'; end if;

  -- C. Admins: a request for a customer who asked by phone, cancelled; the setting, logged.
  v_id := public.admin_request_account_deletion('99999 00001', 'Asked on the phone');
  if (select (source, requested_by, user_id) is distinct from ('support'::text, v_admin, v_other) from public.account_deletions where id = v_id) then
    raise exception 'C: filed request wrong';
  end if;
  v := public.admin_account_deletions('waiting', 50);
  if not exists (select 1 from jsonb_array_elements(v->'requests') r where (r->>'id')::uuid = v_id and (r->>'filed_by_staff')::boolean) then
    raise exception 'C: list: %', v;
  end if;
  begin
    perform public.admin_erase_account_now(v_id);
    -- The smoke customer may have open orders; if not, it was erased: both are right. Console build
    -- (0165, R23): the admin who filed it for them does not erase it at once (SECOND_ADMIN).
  exception when others then
    if sqlerrm not in ('OPEN_ORDERS', 'OPEN_REFUNDS', 'SECOND_ADMIN') then raise; end if;
    perform public.admin_cancel_account_deletion(v_id);
    if (select (status, cancelled_by) is distinct from ('cancelled'::text, v_admin) from public.account_deletions where id = v_id) then
      raise exception 'C: cancel';
    end if;
  end;
  begin
    perform public.admin_request_account_deletion('919999900098');
    raise exception 'C: staff account filed';
  exception when others then
    if sqlerrm <> 'STAFF_ACCOUNT' then raise; end if;
  end;
  begin
    perform public.admin_update_account_deletion_settings(0);
    raise exception 'C: 0 grace days accepted';
  exception when others then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;
  perform public.admin_update_account_deletion_settings(10);
  if not exists (select 1 from public.admin_settings_log where setting = 'account_deletion' and admin_id = v_admin and after->>'grace_days' = '10') then
    raise exception 'C: setting change not logged';
  end if;
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  begin
    perform public.admin_update_account_deletion_settings(5);
    raise exception 'C: staff changed the setting';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;

  -- D. Reporting an AI answer.
  perform set_config('request.jwt.claim.sub', '', true);
  insert into public.ai_recommendations (feature, requested_by, status) values ('smart_search', v_new, 'pending') returning id into v_id;
  insert into public.ai_recommendations (feature, requested_by, status) values ('smart_search', v_other, 'pending');
  perform set_config('request.jwt.claim.sub', v_new::text, true);
  v_id := public.report_ai_answer('smart_search', 'Call +91 98765 43210 or write to a@b.in for order RT26482910365571', 'wrong',
                                  'breakfast under 100, my number 9876543210', 'It suggested chips', v_id, 'website');
  if (select answer from public.ai_reports where id = v_id) <> 'Call [phone number removed] or write to [e-mail removed] for order RT26482910365571'
     or (select asked from public.ai_reports where id = v_id) <> 'breakfast under 100, my number [phone number removed]'
     or (select recommendation_id from public.ai_reports where id = v_id) is null then
    raise exception 'D: report: %', (select to_jsonb(r) from public.ai_reports r where id = v_id);
  end if;
  v_id := public.report_ai_answer('voice_order', 'Added 2 kg sugar', 'not_relevant', null, null,
                                  (select id from public.ai_recommendations where requested_by = v_other order by created_at desc limit 1), 'app');
  if (select recommendation_id from public.ai_reports where id = v_id) is not null then raise exception 'D: someone else''s suggestion linked'; end if;
  foreach v in array array['{"f":"admin_assistant","r":"wrong","a":"x"}', '{"f":"smart_search","r":"bad","a":"x"}', '{"f":"smart_search","r":"wrong","a":" "}']::jsonb[] loop
    begin
      perform public.report_ai_answer(v->>'f', v->>'a', v->>'r');
      raise exception 'D: accepted %', v;
    exception when others then
      if sqlerrm <> 'BAD_REQUEST' then raise; end if;
    end;
  end loop;
  for v_n in 1 .. 18 loop
    perform public.report_ai_answer('list_to_cart', 'line ' || v_n, 'other');
  end loop;
  v_failed := false;
  begin
    perform public.report_ai_answer('list_to_cart', 'one too many', 'other');
  exception when others then
    if sqlerrm <> 'REPORT_LIMIT' then raise; end if;
    v_failed := true;
  end;
  if not v_failed then raise exception 'D: no daily limit'; end if;
  begin
    perform public.admin_ai_reports('new', 10);
    raise exception 'D: a customer read the reports';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v := public.admin_ai_reports('new', 500);
  if (v->'counts'->>'new')::int < 20 or not exists (select 1 from jsonb_array_elements(v->'reports') r where r->>'feature_name' is not null and r->>'reason' = 'wrong') then
    raise exception 'D: admin list: %', v->'counts';
  end if;
  perform public.admin_handle_ai_report(v_id, 'reviewed', 'Wrong unit: told the team');
  if (select (status, handled_by, staff_note) is distinct from ('reviewed'::text, v_admin, 'Wrong unit: told the team'::text) from public.ai_reports where id = v_id) then
    raise exception 'D: handling not logged under the admin';
  end if;
  begin
    perform public.admin_handle_ai_report(v_id, 'done');
    raise exception 'D: a bad status accepted';
  exception when others then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', '', true);
end;
$$;
rollback;
