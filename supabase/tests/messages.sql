-- Account > Messages (0186, messages build; next-level review point 150): every message we send a customer kept in
-- notify_sends (0143) with its kind and what it opens; ONE function adds one (public.message_add, the service role
-- and database functions only); the push and the SMS reported back; "We're now open" (0175) kept for the account
-- with that number; the customer's own messages, newest first, with an unread count, a tap noted (own only, by the
-- functions and by row security); the Console's "didn't reach the phone" (Admin > Notifications and Needs you
-- today); kept 90 days (a setting, logged), removed by the nightly job and at once with the account; the reminders'
-- own figures and pacing still count reminders and admin messages only. Everything is rolled back.
\set ON_ERROR_STOP on
begin;

create function pg_temp.act(p_sub uuid, p_role text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', case when p_role is null then '' else json_build_object('role', p_role)::text end, true);
  perform set_config('request.jwt.claim.role', coalesce(p_role, ''), true);
  perform set_config('request.jwt.claim.sub', coalesce(p_sub::text, ''), true);
end;
$$;

create function pg_temp.refusal(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'ok';
exception when others then
  return sqlerrm;
end;
$$;

do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_prod uuid := (select id from public.products where is_active and slug is not null order by slug limit 1);
  v_slug text;
  v_store uuid; v_other_store uuid;
  v_asha uuid; v_ravi uuid;
  v_order uuid; v_ravi_order uuid;
  m_order uuid; m_failed uuid; m_nophone uuid; m_product uuid; m_standing uuid; m_off uuid; m_rem uuid; m_rem_q uuid; m_old uuid; m_80 uuid;
  v_res jsonb; v_list jsonb; v_x jsonb;
  v_ws uuid; v_wx uuid; v_msg uuid;
  n integer;
begin
  if v_admin is null or v_prod is null then
    raise exception 'test people or the catalogue missing (run after smoke.sql and the seeds)';
  end if;
  select slug into v_slug from public.products where id = v_prod;
  insert into public.stores (name, code, address, lat, lng, service_radius_m, kind, opens_at, closes_at)
  values ('Messages Store', 'MSG1', 'Market', 23.6, 88.6, 5000, 'dark_store', '00:00', '00:00') returning id into v_store;
  insert into public.stores (name, code, address, lat, lng, service_radius_m, kind, opens_at, closes_at)
  values ('Messages Store 2', 'MSG2', 'Market', 23.7, 88.7, 5000, 'dark_store', '00:00', '00:00') returning id into v_other_store;
  insert into auth.users (phone) values ('919999918601') returning id into v_asha;
  insert into auth.users (phone) values ('919999918602') returning id into v_ravi;
  insert into public.orders (user_id, store_id, address_snapshot, status, payment_method, subtotal, total)
  values (v_asha, v_store, '{"area": "Market"}'::jsonb, 'placed', 'cod', 10000, 10000) returning id into v_order;
  insert into public.orders (user_id, store_id, address_snapshot, status, payment_method, subtotal, total)
  values (v_ravi, v_other_store, '{"area": "Market"}'::jsonb, 'placed', 'cod', 10000, 10000) returning id into v_ravi_order;

  -- ============================================================ A. The one function: who may call it, what it refuses
  if has_function_privilege('authenticated', 'public.message_add(uuid, text, text, text, uuid, uuid, boolean, uuid)', 'execute')
     or has_function_privilege('anon', 'public.message_add(uuid, text, text, text, uuid, uuid, boolean, uuid)', 'execute') then
    raise exception 'a customer could add messages';
  end if;
  if not has_function_privilege('service_role', 'public.message_add(uuid, text, text, text, uuid, uuid, boolean, uuid)', 'execute') then
    raise exception 'notify-order cannot add messages';
  end if;
  if pg_temp.refusal(format('select public.message_add(%L, %L, %L, %L)', v_asha, 'reminder', 'x', 'y')) <> 'BAD_KIND' then raise exception 'reminder kind taken'; end if;
  if pg_temp.refusal(format('select public.message_add(%L, %L, %L, %L)', v_asha, 'Order!', 'x', 'y')) <> 'BAD_KIND' then raise exception 'a kind that is not a plain word'; end if;
  if pg_temp.refusal(format('select public.message_add(%L, %L, %L, %L)', v_asha, 'order', '  ', 'y')) <> 'BAD_MESSAGE' then raise exception 'an empty title'; end if;
  if pg_temp.refusal(format('select public.message_add(%L, %L, %L, %L, %L)', v_asha, 'order', 'x', 'y', v_ravi_order)) <> 'BAD_ORDER' then raise exception 'another customer''s order'; end if;
  if pg_temp.refusal(format('select public.message_add(%L, %L, %L, %L)', gen_random_uuid(), 'order', 'x', 'y')) <> 'NOT_FOUND' then raise exception 'nobody'; end if;
  if pg_temp.refusal(format('select public.message_add(%L, %L, %L, %L, null, %L)', v_asha, 'product', 'x', 'y', gen_random_uuid())) <> 'BAD_PRODUCT' then raise exception 'no product'; end if;

  -- ============================================================ B. Messages of every kind, and how they went
  m_order := public.message_add(v_asha, 'order', 'Order confirmed', 'The store has your order. We will update you as it moves.', v_order);
  select to_jsonb(x) into v_x from public.notify_sends x where x.id = m_order;
  if v_x->>'kind' <> 'order' or v_x->>'status' <> 'queued' or v_x->>'posted_at' is null or (v_x->>'store_id')::uuid <> v_store
     or v_x->'opens'->>'kind' <> 'order' or (v_x->'opens'->>'order_id')::uuid <> v_order or (v_x->>'order_id')::uuid <> v_order then
    raise exception 'the order message is not kept as it should be: %', v_x;
  end if;
  update public.notify_sends set planned_at = now() - interval '5 minutes' where id = m_order;
  -- notify-order reports the push and the SMS together.
  if public.notify_sends_delivered(jsonb_build_array(jsonb_build_object('id', m_order, 'devices', 2, 'sms', 'sent'))) <> 1 then raise exception 'not reported'; end if;
  if (select status || '/' || sms from public.notify_sends where id = m_order) <> 'sent/sent' then raise exception 'push and SMS not recorded'; end if;
  if public.notify_sends_delivered(jsonb_build_array(jsonb_build_object('id', m_order, 'devices', 0, 'sms', 'failed'))) <> 0 then raise exception 'reported twice'; end if;

  -- Failed: the phone had the app, the push did not get there, and the SMS failed.
  m_failed := public.message_add(v_asha, 'order', 'On the way', 'Your order is out for delivery.', v_order);
  update public.notify_sends set planned_at = now() - interval '4 minutes' where id = m_failed;
  perform public.notify_sends_delivered(jsonb_build_array(jsonb_build_object('id', m_failed, 'devices', 0, 'error', 'DeviceNotRegistered', 'sms', 'failed')));
  -- No app on a phone and no SMS: kept in Messages only, not counted as a failure.
  m_nophone := public.message_add(v_asha, 'order', 'Being prepared', 'Your order is being prepared at the store.', v_order);
  update public.notify_sends set planned_at = now() - interval '3 minutes' where id = m_nophone;
  perform public.notify_sends_delivered(jsonb_build_array(jsonb_build_object('id', m_nophone, 'devices', 0, 'error', 'no phone')));
  -- Order updates switched off: kept, not pushed, not counted.
  m_off := public.message_add(v_asha, 'order', 'Packing now', 'Your items are being packed.', v_order);
  update public.notify_sends set planned_at = now() - interval '2 minutes' where id = m_off;
  perform public.notify_sends_delivered(jsonb_build_array(jsonb_build_object('id', m_off, 'devices', 0, 'error', 'switched off')));
  -- A product (opens it), and a business's standing order (sent by the function itself: p_push).
  m_product := public.message_add(v_asha, 'product', 'Back in stock', 'It is back. Open RationMart to add it to your cart.', null, v_prod);
  update public.notify_sends set planned_at = now() - interval '1 minute' where id = m_product;
  perform public.notify_sends_delivered(jsonb_build_array(jsonb_build_object('id', m_product, 'devices', 1)));
  if (select opens->>'slug' from public.notify_sends where id = m_product) is distinct from v_slug then raise exception 'the product message does not open the product'; end if;
  m_standing := public.message_add(v_asha, 'standing', 'Tomorrow''s order: about ₹1,800', 'Hotel Saravana · 3 items · 7 to 8 am.', null, null, true, v_store);
  if (select status from public.notify_sends where id = m_standing) <> 'queued' then raise exception 'the pushed message is not waiting for its result'; end if;
  -- The notifier's job never takes these as reminders (handed over already).
  perform public.run_notifier(now());
  if exists (select 1 from public.notify_sends where id = m_standing and status <> 'queued') then raise exception 'the notifier touched a message'; end if;
  -- A reminder that went, one still queued (waiting for the store), an admin message: their kinds.
  insert into public.notify_sends (user_id, store_id, hook, occasion, title, body, opens, status, planned_at, sent_at, devices)
  values (v_asha, v_store, 'morning', 'morning:test', 'RationMart', 'Good morning. Milk, bread and eggs are in.', '{"kind": "search", "q": "milk"}', 'sent', now() - interval '1 hour', now() - interval '1 hour', 1)
  returning id into m_rem;
  insert into public.notify_sends (user_id, store_id, hook, occasion, title, body, status, planned_at)
  values (v_asha, v_store, 'weekend', 'weekend:test', 'RationMart', 'Weekend cooking plans? Fresh vegetables and basics are in.', 'queued', now()) returning id into m_rem_q;
  if (select kind from public.notify_sends where id = m_rem) <> 'reminder' then raise exception 'a reminder is not of kind reminder'; end if;
  insert into public.notify_admin_messages (body, send_at, created_by, status) values ('Store news for everyone.', now() - interval '2 hours', v_admin, 'sent')
  returning id into v_msg;
  insert into public.notify_sends (user_id, store_id, admin_message_id, hook, occasion, title, body, status, planned_at, sent_at, devices)
  values (v_asha, v_store, v_msg, 'admin', 'admin:' || v_msg, 'RationMart', 'Store news for everyone.', 'sent', now() - interval '2 hours', now() - interval '2 hours', 1);
  if (select kind from public.notify_sends where user_id = v_asha and admin_message_id is not null) <> 'admin' then raise exception 'an admin message is not of kind admin'; end if;
  -- Ravi's own message.
  perform public.message_add(v_ravi, 'order', 'Order confirmed', 'The store has your order.', v_ravi_order);

  -- ============================================================ C. "We're now open" for the account with that number
  insert into public.open_waitlist (name, phone, area, source, lat, lng) values ('Asha', '919999918601', 'Market', 'app', 23.6, 88.6) returning id into v_ws;
  insert into public.open_waitlist (name, phone, area, source, lat, lng) values ('Nobody', '919999918699', 'Market', 'app', 23.6, 88.6) returning id into v_wx;
  insert into public.open_waitlist_sends (signup_ids, store_id, list, channel, result, phone_end) values (array[v_ws, v_wx], v_store, 'household', 'app', 'sent', '8601');
  insert into public.open_waitlist_sends (signup_ids, store_id, list, channel, result, phone_end)
  values (array[v_ws], v_store, 'household', 'sms', 'skipped: no DLT template ID or sender ID yet (Console > Settings > SMS messages)', '8601');
  if (select count(*) from public.notify_sends where kind = 'open') <> 1 then raise exception 'We''re now open: one message for the one account with that number'; end if;
  if (select title || '/' || status || '/' || sms from public.notify_sends where kind = 'open' and user_id = v_asha) <> 'We''re now open/sent/skipped' then
    raise exception 'We''re now open not kept as it went: %', (select to_jsonb(x) from public.notify_sends x where kind = 'open');
  end if;

  -- ============================================================ D. Account > Messages: own only, newest first, unread, a tap
  perform pg_temp.act(v_asha, 'authenticated');
  v_res := public.my_messages(null, 40);
  v_list := v_res->'messages';
  -- Shown: the six order/product/standing messages, the open one, the sent reminder and the admin message (not the queued reminder).
  if jsonb_array_length(v_list) <> 9 then raise exception 'Asha sees % messages: %', jsonb_array_length(v_list), v_list; end if;
  if exists (select 1 from jsonb_array_elements(v_list) e where (e->>'id')::uuid = m_rem_q) then raise exception 'a reminder still waiting is shown'; end if;
  if exists (select 1 from jsonb_array_elements(v_list) e(a) join public.notify_sends x on x.id = (a->>'id')::uuid where x.user_id <> v_asha) then raise exception 'another customer''s message shown'; end if;
  if exists (select 1 from jsonb_array_elements(v_list) with ordinality a(e, i) join jsonb_array_elements(v_list) with ordinality b(e, j) on j = i + 1
              where (a.e->>'at')::timestamptz < (b.e->>'at')::timestamptz) then raise exception 'not newest first'; end if;
  if (v_res->>'unread')::int <> 9 or public.my_messages_unread() <> 9 then raise exception 'unread: %', v_res->>'unread'; end if;
  select e into v_x from jsonb_array_elements(v_list) e where (e->>'id')::uuid = m_order;
  if v_x->'opens'->>'kind' <> 'order' or v_x->'opens'->>'order_number' is null or (v_x->>'read')::boolean then raise exception 'the order message: %', v_x; end if;
  -- Paging.
  v_res := public.my_messages(null, 4);
  if jsonb_array_length(v_res->'messages') <> 4 or not (v_res->>'more')::boolean then raise exception 'first page: %', v_res; end if;
  v_res := public.my_messages((v_res->'messages'->3->>'at')::timestamptz, 40);
  if jsonb_array_length(v_res->'messages') <> 5 or (v_res->>'more')::boolean then raise exception 'second page: %', v_res; end if;
  -- A tap: noted once, opens the order.
  v_x := public.notify_opened(m_order);
  if v_x->>'kind' <> 'order' or (v_x->>'order_id')::uuid <> v_order then raise exception 'the tap opens %', v_x; end if;
  if public.my_messages_unread() <> 8 then raise exception 'the opened message is still unread'; end if;
  -- Ravi sees only his own, and cannot open Asha's.
  perform pg_temp.act(v_ravi, 'authenticated');
  if jsonb_array_length(public.my_messages()->'messages') <> 1 then raise exception 'Ravi sees others'' messages'; end if;
  if public.notify_opened(m_failed) is not null then raise exception 'Ravi opened Asha''s message'; end if;
  perform pg_temp.act(null, null);
  if pg_temp.refusal('select public.my_messages()') <> 'UNAUTHENTICATED' then raise exception 'messages without a login'; end if;
  if has_function_privilege('anon', 'public.my_messages(timestamptz, integer)', 'execute') then raise exception 'anon may read messages'; end if;

  -- ============================================================ E. The Console: didn't reach the phone
  perform pg_temp.act(v_ravi, 'authenticated');
  if pg_temp.refusal('select public.admin_account_messages()') <> 'FORBIDDEN' then raise exception 'a customer reads the Console figures'; end if;
  if pg_temp.refusal('select public.admin_set_account_messages_settings(60)') <> 'FORBIDDEN' then raise exception 'a customer changes the setting'; end if;
  perform pg_temp.act(v_admin, 'authenticated');
  v_res := public.admin_account_messages(null, null, null);
  if (v_res->'totals'->>'not_reached')::int <> 1 then raise exception 'not reached: % (%)', v_res->'totals', v_res->'not_reached'; end if;
  if (v_res->'not_reached'->0->>'id')::uuid <> m_failed or v_res->'not_reached'->0->>'order_number' is null or v_res->'not_reached'->0 ? 'phone' then
    raise exception 'the list: %', v_res->'not_reached';
  end if;
  if (v_res->'settings'->>'keep_days')::int <> 90 then raise exception 'kept 90 days by default'; end if;
  if (select (k->>'messages')::int from jsonb_array_elements(v_res->'by_kind') k where k->>'kind' = 'order') <> 5 then raise exception 'by kind: %', v_res->'by_kind'; end if;
  if (public.admin_account_messages(null, null, v_other_store)->'totals'->>'not_reached')::int <> 0 then raise exception 'the store filter'; end if;
  -- A pushed message never reported back counts after two hours (dropped by the notifier's job).
  update public.notify_sends set planned_at = now() - interval '3 hours' where id = m_standing;
  perform public.run_notifier(now());
  if (select status from public.notify_sends where id = m_standing) <> 'dropped' then raise exception 'an unreported message is not dropped'; end if;
  -- Needs you today, group Customers.
  v_res := public.admin_needs_you_today(null);
  select l into v_x from jsonb_array_elements(v_res->'lines') l where l->>'key' = 'messages_not_reached';
  if v_x is null or (v_x->>'count')::int <> 2 or v_x->>'group' <> 'customers' or v_x->>'href' <> '/notifications?view=not_reached' then
    raise exception 'Needs you today: %', v_res->'lines';
  end if;
  if exists (select 1 from jsonb_array_elements(public.admin_needs_you_today(v_other_store)->'lines') l where l->>'key' = 'messages_not_reached') then
    raise exception 'another store''s page shows the line';
  end if;
  -- The reminders' figures count reminders and admin messages only (order updates are not theirs).
  v_res := public.admin_notifier_overview((now() at time zone 'Asia/Kolkata')::date - 1, (now() at time zone 'Asia/Kolkata')::date, null, null);
  if (v_res->'totals'->>'sent')::int <> 2 then raise exception 'the reminders'' overview counts other messages: %', v_res->'totals'; end if;
  if (public.admin_notifier_serving(null)->>'queued')::int <> 1 then raise exception 'Serving now counts other messages as queued'; end if;

  -- ============================================================ F. Kept 90 days (a setting), the nightly job, the account's deletion
  if pg_temp.refusal('select public.admin_set_account_messages_settings(10)') <> 'BAD_DAYS' then raise exception 'ten days accepted'; end if;
  insert into public.notify_sends (user_id, kind, hook, occasion, title, body, status, planned_at, posted_at)
  values (v_asha, 'order', 'msg:order', 'order:old', 'Delivered', 'Old message.', 'sent', now() - interval '100 days', now() - interval '100 days') returning id into m_old;
  insert into public.notify_sends (user_id, kind, hook, occasion, title, body, status, planned_at, posted_at)
  values (v_asha, 'order', 'msg:order', 'order:80', 'Delivered', 'Message of 80 days.', 'sent', now() - interval '80 days', now() - interval '80 days') returning id into m_80;
  perform pg_temp.act(v_asha, 'authenticated');
  if exists (select 1 from jsonb_array_elements(public.my_messages()->'messages') e where (e->>'id')::uuid = m_old) then raise exception 'a message past 90 days shown'; end if;
  if not exists (select 1 from jsonb_array_elements(public.my_messages()->'messages') e where (e->>'id')::uuid = m_80) then raise exception 'a message of 80 days hidden'; end if;
  perform pg_temp.act(null, null);
  perform public.purge_housekeeping();
  if exists (select 1 from public.notify_sends where id = m_old) or not exists (select 1 from public.notify_sends where id = m_80) then raise exception 'the nightly job: 90 days'; end if;
  perform pg_temp.act(v_admin, 'authenticated');
  if (public.admin_set_account_messages_settings(60)->>'keep_days')::int <> 60 then raise exception 'not saved'; end if;
  if not exists (select 1 from public.admin_settings_log where setting = 'account_messages') then raise exception 'the change is not in the settings log'; end if;
  perform pg_temp.act(null, null);
  perform public.purge_housekeeping();
  if exists (select 1 from public.notify_sends where id = m_80) then raise exception 'the nightly job: 60 days'; end if;
  -- Deleting the account removes every message at once.
  perform core.account_erase(v_asha, null);
  if exists (select 1 from public.notify_sends where user_id = v_asha) then raise exception 'messages kept after the account was deleted'; end if;
  if not exists (select 1 from public.notify_sends where user_id = v_ravi) then raise exception 'another customer''s messages went'; end if;
end $$;

-- ============================================================ G. Row security: own only, even if the table were granted
do $$
declare
  v_a uuid; v_b uuid;
begin
  insert into auth.users (phone) values ('919999918611') returning id into v_a;
  insert into auth.users (phone) values ('919999918612') returning id into v_b;
  perform public.message_add(v_a, 'order', 'One', 'For A.');
  perform public.message_add(v_b, 'order', 'Two', 'For B.');
  perform set_config('request.jwt.claim.sub', v_a::text, true);
end $$;
set local role authenticated;
do $$
begin
  perform count(*) from public.notify_sends;
  raise exception 'a customer reads the table directly';
exception when insufficient_privilege then null;
end $$;
reset role;
grant select on public.notify_sends to authenticated;
-- (Supabase lets logged-in callers use auth.uid(); the test database's auth schema needs it said.)
grant usage on schema auth to authenticated;
set local role authenticated;
do $$
begin
  if (select count(*) from public.notify_sends) <> 1 or exists (select 1 from public.notify_sends where user_id <> auth.uid()) then
    raise exception 'row security lets a customer see others'' messages';
  end if;
end $$;
reset role;
rollback;
