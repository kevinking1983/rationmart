-- Runs after the other tests. Reminders that reach a closed phone and Console > Notifications (0143,
-- build "notify"). Everything here is rolled back.
-- A. The section 8 check: the owner's approved sentences pass; habits, pressure, guilt, day counts,
--    exclamation marks, capitals and (outside admin messages) prices and offers fail; no failing
--    sentence can be stored as approved.
-- B. The estimate: 3 buys give a usual gap; fewer stay learning; pack size counts (a 5 kg bag lasts
--    five times 1 kg); the window opens 2 days before and stays open until a buy, which resets it;
--    after twice the gap without a buy the item stops (habit changed) and is learnt again when bought,
--    the long gap left out.
-- C. The notifier: only when switched on, only to phones with the app, only while the store is open;
--    a sentence that is true (the foods it names are in); at most one message per occasion, a least
--    time between two, never the same hook twice in a row; the month for everyone; store news only
--    with new stock; a tap noted once, only by its customer; "bought after" counted.
-- D. Admin messages: the check (offers allowed), the confirmation's record, store hours kept, cancel.
-- E. The Console: admins only; totals only (no customer in what it has learnt); the rules saved and
--    logged; topics and phrases under the admin; AI suggestions split, checked, decided by an admin.
-- F. The smart monthly list: left out when bought recently, a similar item for one out of stock, the
--    budget, seasonal extras apart.
-- G. Who may call what.
\set ON_ERROR_STOP on
begin;

create function pg_temp.nt_order(p_user uuid, p_store uuid, p_at timestamptz, p_items jsonb, p_status text default 'delivered')
returns uuid language plpgsql as $$
declare
  v_id uuid;
  i jsonb;
begin
  -- Test orders are history placed directly: not held to the store's opening hours, which read the real clock
  -- (before 07:00 India time the test store is closed and the insert was refused).
  perform set_config('ration.any_hours', 'on', true);
  insert into public.orders (user_id, store_id, address_snapshot, status, payment_method, subtotal, discount, total, created_at, delivered_at, channel)
  values (p_user, p_store, '{"city": "Test"}', p_status::public.order_status, 'cod', 1000, 0, 1000, p_at,
          case when p_status = 'delivered' then p_at + interval '9 minutes' end, 'ten_min')
  returning id into v_id;
  for i in select * from jsonb_array_elements(p_items) loop
    insert into public.order_items (order_id, product_id, name, unit_label, quantity, unit_price, mrp, line_total)
    values (v_id, (i->>0)::uuid, 'Item', '1 pc', (i->>1)::int, 1000, 1000, (i->>1)::int * 1000);
  end loop;
  perform set_config('ration.any_hours', '', true);
  return v_id;
end;
$$;

do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  u uuid;
  u2 uuid;
  u3 uuid;
  v_store uuid;
  v_group uuid;
  rice1 uuid;
  rice5 uuid;
  dal1 uuid;
  dal2 uuid;
  milk uuid;
  v_now timestamptz := '2027-03-10 08:30:00+05:30';
  h public.notify_habits%rowtype;
  v_r jsonb;
  v_n integer;
  v_id uuid;
  v_send public.notify_sends%rowtype;
  v_msg uuid;
  v_rec uuid;
  v_sg uuid;
  v_topic uuid;
  v_txt text;
  v_bad record;
begin
  if v_admin is null then
    raise exception 'test admin missing (run after smoke.sql)';
  end if;
  insert into auth.users (phone) select x from unnest(array['919999901431', '919999901432', '919999901433']) x
   where not exists (select 1 from auth.users where phone = x);
  u := (select id from public.profiles where phone = '919999901431');
  u2 := (select id from public.profiles where phone = '919999901432');
  u3 := (select id from public.profiles where phone = '919999901433');
  update public.profiles set role = 'customer' where id in (u, u2, u3);
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  -- Nothing else in the way: no festival coming, no other customer's phone.
  update public.festivals set active = false;
  delete from public.push_tokens;
  delete from public.notify_sends;

  -- A. The section 8 check -----------------------------------------------------------------------
  foreach v_txt in array array['New month, fresh shelves. Monthly essentials are ready to deliver.', 'Fresh rice and dals are in today.',
                               'Getting ready for the weekend? Your kitchen basics are a tap away.',
                               'Weekend cooking plans? Fresh vegetables and basics are in.'] loop
    if cardinality(core.notify_phrase_problems(v_txt)) > 0 then
      raise exception 'an approved example fails: % (%)', v_txt, core.notify_phrase_problems(v_txt);
    end if;
  end loop;
  for v_bad in select * from (values
      ('Running low on dal? Order now before it goes.', 'habits'),
      ('Hurry, only today: fresh paneer is in.', 'pressure'),
      ('We miss you. Fresh rice is in.', 'guilty'),
      ('It has been 12 days. Fresh rice is in.', 'days'),
      ('Fresh rice is in today!', 'exclamation'),
      ('Fresh rice is in TODAY.', 'capitals'),
      ('Fresh rice at 10% off today.', 'offer'),
      ('Based on your orders, rice is in.', 'habits'),
      ('Time for a top-up? Rice is in.', 'habits'),
      ('Fresh {veggies} are in.', 'curly'),
      ('Fresh rice is in', 'full stop')) b(body, why) loop
    if cardinality(core.notify_phrase_problems(v_bad.body)) = 0 then
      raise exception 'passed the check: % (should fail: %)', v_bad.body, v_bad.why;
    end if;
  end loop;
  if cardinality(core.notify_phrase_problems('Fresh paneer at 10% off this weekend.', true)) > 0 then
    raise exception 'an admin message may mention an offer';
  end if;
  if core.notify_phrase_groups('Fresh rice and dals are in today.') <> array['dals', 'rice'] then
    raise exception 'the foods a phrase names: %', core.notify_phrase_groups('Fresh rice and dals are in today.');
  end if;
  begin
    insert into public.notify_phrases (topic_id, body) select id, 'Hurry, last chance for rice.' from public.notify_topics where key = 'store_news';
    raise exception 'a failing sentence was stored';
  exception when others then
    if sqlerrm <> 'PHRASE_FAILS_CHECK' then raise; end if;
  end;
  if exists (select 1 from public.notify_phrases p where p.status = 'approved' and cardinality(core.notify_phrase_problems(p.body)) > 0) then
    raise exception 'a seeded sentence fails the check';
  end if;
  if core.notify_fill('{dish} tonight? The shelves have fresh {items}.', core.notify_join(array['oil and ghee', 'rice', 'dals']), null, 'Dal Tadka')
     <> 'Dal tadka tonight? The shelves have fresh rice, dals, oil and ghee.' then
    raise exception 'filled: %', core.notify_fill('{dish} tonight? The shelves have fresh {items}.', core.notify_join(array['oil and ghee', 'rice', 'dals']), null, 'Dal Tadka');
  end if;

  -- The store and its items ----------------------------------------------------------------------
  insert into public.stores (name, code, address, lat, lng, service_radius_m, opens_at, closes_at)
  values ('Notify A', 'NTFYA', 'A', -33.7, 18.6, 3000, '00:00', '00:00') returning id into v_store;
  insert into public.product_groups (name, kind, status) values ('Notify rice', 'branded', 'ok') returning id into v_group;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, images, group_id, size_amount, size_unit)
  values ((select id from public.categories where slug = 'atta-rice-dal-rice'), 'Notify Rice 1 kg', 'notify-rice-1', '1 kg', 10000, 9000, array['https://img.test/nr1.jpg'], v_group, 1000, 'g')
  returning id into rice1;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, images, group_id, size_amount, size_unit)
  values ((select id from public.categories where slug = 'atta-rice-dal-rice'), 'Notify Rice 5 kg', 'notify-rice-5', '5 kg', 45000, 42000, array['https://img.test/nr5.jpg'], v_group, 5000, 'g')
  returning id into rice5;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, images)
  values ((select id from public.categories where slug = 'atta-rice-dal-dal'), 'Notify Toor Dal', 'notify-dal-1', '1 kg', 20000, 18000, array['https://img.test/nd1.jpg'])
  returning id into dal1;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, images)
  values ((select id from public.categories where slug = 'atta-rice-dal-dal'), 'Notify Moong Dal', 'notify-dal-2', '1 kg', 19000, 17000, array['https://img.test/nd2.jpg'])
  returning id into dal2;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, images)
  values ((select id from public.categories where slug = 'dairy-bread-eggs-milk'), 'Notify Milk', 'notify-milk', '500 ml', 3000, 2900, array['https://img.test/nm.jpg'])
  returning id into milk;
  insert into public.inventory (store_id, product_id, quantity, listed)
  select v_store, x, 50, true from unnest(array[rice1, rice5, dal1, dal2, milk]) x;
  insert into public.push_tokens (user_id, token, platform) values (u, 'ExponentPushToken[nt-u]', 'android'), (u2, 'ExponentPushToken[nt-u2]', 'android');

  -- B. The estimate --------------------------------------------------------------------------------
  -- Rice, 1 kg every 10 days: usual gap 10; due 2 days ago, so the window is open.
  perform pg_temp.nt_order(u, v_store, v_now - interval '32 days', jsonb_build_array(jsonb_build_array(rice1, 1)));
  perform pg_temp.nt_order(u, v_store, v_now - interval '22 days', jsonb_build_array(jsonb_build_array(rice1, 1)));
  perform pg_temp.nt_order(u, v_store, v_now - interval '12 days 9 minutes', jsonb_build_array(jsonb_build_array(rice1, 1)));
  -- Dal: two buys only (learning).
  perform pg_temp.nt_order(u, v_store, v_now - interval '30 days', jsonb_build_array(jsonb_build_array(dal1, 1)));
  perform pg_temp.nt_order(u, v_store, v_now - interval '20 days', jsonb_build_array(jsonb_build_array(dal1, 1)));
  -- Milk every 2 days, then a long break (habit changed), then bought again twice.
  perform pg_temp.nt_order(u, v_store, v_now - interval '40 days', jsonb_build_array(jsonb_build_array(milk, 1)));
  perform pg_temp.nt_order(u, v_store, v_now - interval '38 days', jsonb_build_array(jsonb_build_array(milk, 1)));
  perform pg_temp.nt_order(u, v_store, v_now - interval '36 days', jsonb_build_array(jsonb_build_array(milk, 1)));
  perform pg_temp.nt_order(u, v_store, v_now - interval '34 days', jsonb_build_array(jsonb_build_array(milk, 1)));
  perform core.notify_learn(u, v_now - interval '20 days');
  select * into h from public.notify_habits where user_id = u and item_key = 'p:' || milk;
  if h.status <> 'stopped' or h.usual_gap_days <> 2 then
    raise exception 'milk after a long break should have stopped (habit changed): % gap %', h.status, h.usual_gap_days;
  end if;
  perform pg_temp.nt_order(u, v_store, v_now - interval '5 days 9 minutes', jsonb_build_array(jsonb_build_array(milk, 1)));
  perform pg_temp.nt_order(u, v_store, v_now - interval '1 day 9 minutes', jsonb_build_array(jsonb_build_array(milk, 1)));
  v_n := core.notify_learn(u, v_now);
  if v_n <> 3 then raise exception 'three items learnt expected, got %', v_n; end if;
  select * into h from public.notify_habits where user_id = u and item_key = 'g:' || v_group;
  if h.status <> 'open' or h.usual_gap_days <> 10 or h.group_key <> 'rice' or h.product_id <> rice1
     or h.window_opens_at <> h.due_at - interval '2 days' or h.buys <> 3 then
    raise exception 'rice: % gap % group % opens % due %', h.status, h.usual_gap_days, h.group_key, h.window_opens_at, h.due_at;
  end if;
  if (select status from public.notify_habits where user_id = u and item_key = 'p:' || dal1) <> 'learning' then
    raise exception 'two buys should still be learning';
  end if;
  select * into h from public.notify_habits where user_id = u and item_key = 'p:' || milk;
  if h.status <> 'open' or h.usual_gap_days <> 2 or h.relearned_at is null or h.relearned_at > v_now - interval '5 days' then
    raise exception 'milk bought again should be learnt again (the long gap left out): % gap % relearned %', h.status, h.usual_gap_days, h.relearned_at;
  end if;
  -- Pack size: a 5 kg bag after 1 kg every 10 days lasts 50 days; without the adjustment, 10.
  perform pg_temp.nt_order(u2, v_store, v_now - interval '50 days', jsonb_build_array(jsonb_build_array(rice1, 1)));
  perform pg_temp.nt_order(u2, v_store, v_now - interval '40 days', jsonb_build_array(jsonb_build_array(rice1, 1)));
  perform pg_temp.nt_order(u2, v_store, v_now - interval '30 days', jsonb_build_array(jsonb_build_array(rice1, 1)));
  perform pg_temp.nt_order(u2, v_store, v_now - interval '20 days', jsonb_build_array(jsonb_build_array(rice5, 1)));
  perform core.notify_learn(u2, v_now);
  select * into h from public.notify_habits where user_id = u2 and item_key = 'g:' || v_group;
  if h.usual_gap_days <> 50 or h.status <> 'waiting' or h.product_id <> rice5 then
    raise exception 'pack size: % days, %', h.usual_gap_days, h.status;
  end if;
  update public.notify_settings set pack_adjust = false;
  perform core.notify_learn(u2, v_now);
  if (select usual_gap_days from public.notify_habits where user_id = u2 and item_key = 'g:' || v_group) <> 10 then
    raise exception 'without the pack-size rule the gap is 10 days';
  end if;
  update public.notify_settings set pack_adjust = true;
  -- A different rule: 4 buys needed, so rice (3 buys) is learning again.
  update public.notify_settings set min_buys = 4;
  perform core.notify_learn(u, v_now);
  if (select status from public.notify_habits where user_id = u and item_key = 'g:' || v_group) <> 'learning' then
    raise exception 'with 4 buys needed, 3 buys are learning';
  end if;
  update public.notify_settings set min_buys = 3;
  perform core.notify_learn(null, v_now);

  -- C. The notifier --------------------------------------------------------------------------------
  update public.notify_settings set is_on = false;
  if core.notify_plan(v_now) <> 0 then raise exception 'switched off, it sent'; end if;
  update public.notify_settings set is_on = true;
  -- The store closed by its hours (opens at 9 am): held.
  update public.stores set opens_at = '09:00', closes_at = '21:00' where id = v_store;
  perform core.notify_plan(v_now);
  if exists (select 1 from public.notify_sends where user_id in (u, u2)) then
    raise exception 'sent while the store was closed';
  end if;
  update public.stores set opens_at = '07:00', closes_at = '21:00' where id = v_store;
  -- Closed now by an admin: held too.
  update public.stores set is_open = false, closed_by = 'admin' where id = v_store;
  perform core.notify_plan(v_now);
  if exists (select 1 from public.notify_sends where user_id in (u, u2)) then
    raise exception 'sent while the store was closed now';
  end if;
  update public.stores set is_open = true, closed_by = null where id = v_store;
  -- Open at 8:30 am: the morning, with milk (rice is not a morning food; bread and eggs are not in, so
  -- "Milk, bread and eggs are in." is not used). u2's rice window is not open: nothing for u2.
  perform core.notify_plan(v_now);
  select * into v_send from public.notify_sends where user_id = u;
  if v_send.id is null or v_send.hook <> 'morning' or v_send.body <> 'Good morning. The shelves have fresh milk and curd today.'
     or v_send.opens->>'kind' <> 'search' or v_send.opens->>'q' <> 'milk' or v_send.opens->'ready' <> jsonb_build_array(milk::text)
     or v_send.occasion <> 'morning:2027-03-10' or v_send.status <> 'queued' or v_send.store_id <> v_store then
    raise exception 'the morning message: %', to_jsonb(v_send);
  end if;
  if exists (select 1 from public.notify_sends where user_id = u2) then raise exception 'u2 has no open window'; end if;
  -- notify-order reports it reached the phone (a message never delivered does not count for pacing).
  perform public.notify_sends_delivered(jsonb_build_array(jsonb_build_object('id', v_send.id, 'devices', 1)));
  -- Pacing: an hour later nothing (6 hours between two); with 1 hour, still nothing (the morning is used, no other occasion).
  if core.notify_plan(v_now + interval '1 hour') <> 0 then raise exception 'sent again within the least time'; end if;
  update public.notify_settings set min_gap_hours = 1, morning_to = '23:00';
  if core.notify_plan(v_now + interval '2 hours') <> 0 then raise exception 'two messages for one occasion'; end if;
  -- New stock of rice at the store: store news, naming rice (not "rice and dals": dal came in too?
  -- no, only rice did).
  insert into public.stock_movements (store_id, product_id, kind, quantity, quantity_after, created_at)
  values (v_store, rice5, 'intake', 10, 60, v_now + interval '3 hours');
  if core.notify_plan(v_now + interval '4 hours') <> 1 then raise exception 'store news expected'; end if;
  select * into v_send from public.notify_sends where user_id = u order by planned_at desc limit 1;
  if v_send.hook <> 'store_news' or v_send.body not in ('Fresh stock of rice came in today.', 'New stock came in today, with fresh rice.')
     or v_send.opens->>'q' <> 'rice' or v_send.opens->'ready' <> jsonb_build_array(rice1::text) then
    raise exception 'store news: %', to_jsonb(v_send);
  end if;
  perform public.notify_sends_delivered(jsonb_build_array(jsonb_build_object('id', v_send.id, 'devices', 1)));
  -- Never the same hook twice in a row: more rice stock, a new day, store news again is refused.
  insert into public.stock_movements (store_id, product_id, kind, quantity, quantity_after, created_at)
  values (v_store, rice1, 'intake', 10, 60, v_now + interval '1 day 3 hours');
  update public.notify_settings set morning_from = '07:00', morning_to = '08:00';
  if core.notify_plan(v_now + interval '1 day 4 hours') <> 0 then raise exception 'the same hook twice in a row'; end if;
  update public.notify_settings set no_same_hook = false;
  if core.notify_plan(v_now + interval '1 day 4 hours') <> 1 then raise exception 'store news again once allowed'; end if;
  update public.notify_settings set no_same_hook = true, min_gap_hours = 6, morning_from = '07:00', morning_to = '10:00';
  -- A buy in the window resets it (and the buy was in its window).
  perform pg_temp.nt_order(u, v_store, v_now + interval '1 day 5 hours', jsonb_build_array(jsonb_build_array(rice1, 1)));
  perform core.notify_learn(u, v_now + interval '1 day 6 hours');
  select * into h from public.notify_habits where user_id = u and item_key = 'g:' || v_group;
  if h.status <> 'waiting' or not h.last_in_window then
    raise exception 'a buy closes the window: % in window %', h.status, h.last_in_window;
  end if;
  -- The month: in its first days, for everyone with the app (u2 has no open window).
  update public.notify_settings set min_gap_hours = 1;
  v_n := core.notify_plan('2027-04-02 11:00:00+05:30');
  select * into v_send from public.notify_sends where user_id = u2;
  if v_send.hook <> 'month' or v_send.opens <> '{"kind": "monthly"}'::jsonb or v_send.body not like '%month%' then
    raise exception 'the month for everyone: %', to_jsonb(v_send);
  end if;
  update public.notify_settings set min_gap_hours = 6;
  -- No app (no push token): nothing.
  if exists (select 1 from public.notify_sends where user_id = u3) then raise exception 'sent to a customer without the app'; end if;
  -- Not delivered in time: dropped; delivered: counted.
  perform public.notify_sends_delivered(jsonb_build_array(jsonb_build_object('id', v_send.id, 'devices', 1)));
  if (select status from public.notify_sends where id = v_send.id) <> 'sent' then raise exception 'delivery report'; end if;
  perform core.notify_plan('2027-04-03 11:00:00+05:30');
  if exists (select 1 from public.notify_sends where status = 'queued' and planned_at < '2027-04-03 09:00:00+05:30') then
    raise exception 'old queued messages should be dropped';
  end if;
  -- A tap: noted once, only by its own customer.
  select * into v_send from public.notify_sends where user_id = u and hook = 'morning';
  perform set_config('request.jwt.claim.sub', u2::text, true);
  if public.notify_opened(v_send.id) is not null then raise exception 'another customer opened it'; end if;
  perform set_config('request.jwt.claim.sub', u::text, true);
  v_r := public.notify_opened(v_send.id);
  if v_r->>'q' <> 'milk' or v_r->>'send_id' <> v_send.id::text or (select opened_at from public.notify_sends where id = v_send.id) is null then
    raise exception 'opened: %', v_r;
  end if;
  -- Bought after: an order with milk within a day of the tap.
  update public.notify_sends set status = 'sent', opened_at = now() where id = v_send.id;
  perform pg_temp.nt_order(u, v_store, now() + interval '1 hour', jsonb_build_array(jsonb_build_array(milk, 2)), 'placed');
  if (core.notify_counts(array[v_send.id])->>'bought')::int <> 1 then raise exception 'bought after: %', core.notify_counts(array[v_send.id]); end if;

  -- D. Admin messages ------------------------------------------------------------------------------
  perform set_config('request.jwt.claim.sub', u::text, true);
  begin
    perform public.admin_notifier_send_message('{"body": "Fresh paneer is in."}');
    raise exception 'a customer sent an admin message';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  begin
    perform public.admin_notifier_send_message('{"body": "Hurry, fresh paneer is in!", "opens": {"kind": "home"}}');
    raise exception 'a failing admin message was accepted';
  exception when others then
    if sqlerrm <> 'PHRASE_FAILS_CHECK' then raise; end if;
  end;
  begin
    perform public.admin_notifier_send_message('{"body": "Fresh paneer is in.", "opens": {"kind": "search"}}');
    raise exception 'a search without a word was accepted';
  exception when others then
    if sqlerrm <> 'BAD_DESTINATION' then raise; end if;
  end;
  if public.admin_notifier_reach(v_store, null, null) <> 2 then raise exception 'reach of the store: %', public.admin_notifier_reach(v_store, null, null); end if;
  -- rv-notify (0146): a message with an offer reaches only customers who said yes to offers; these two did.
  insert into public.notification_prefs (user_id, offers) select a.user_id, 'weekly' from core.notify_audience(v_store, null, null) a
  on conflict (user_id) do update set offers = 'weekly';
  v_msg :=public.admin_notifier_send_message(jsonb_build_object('body', 'Fresh paneer at 10% off this weekend.', 'audience', 'store', 'store_id', v_store,
                                                                 'opens', jsonb_build_object('kind', 'search', 'q', 'paneer')));
  if (select reach from public.notify_admin_messages where id = v_msg) <> 2
     or not exists (select 1 from public.notify_log where message_id = v_msg and admin_id = v_admin) then
    raise exception 'the admin message is not recorded under the admin';
  end if;
  -- The store closed: held; open: sent to both, once.
  update public.stores set is_open = false, closed_by = 'admin' where id = v_store;
  perform core.notify_plan(now());
  if exists (select 1 from public.notify_sends where admin_message_id = v_msg) or (select status from public.notify_admin_messages where id = v_msg) <> 'sending' then
    raise exception 'an admin message went while the store was closed';
  end if;
  update public.stores set is_open = true, closed_by = null, opens_at = '00:00', closes_at = '00:00' where id = v_store;
  perform core.notify_plan(now());
  perform core.notify_plan(now());
  if (select count(*) from public.notify_sends where admin_message_id = v_msg) <> 2
     or (select status from public.notify_admin_messages where id = v_msg) <> 'sent'
     or (select body from public.notify_sends where admin_message_id = v_msg and user_id = u) <> 'Fresh paneer at 10% off this weekend.' then
    raise exception 'the admin message: % sends', (select count(*) from public.notify_sends where admin_message_id = v_msg);
  end if;
  v_msg := public.admin_notifier_send_message(jsonb_build_object('body', 'New filter coffee is in.', 'send_at', now() + interval '2 days',
                                                                 'opens', jsonb_build_object('kind', 'monthly')));
  perform public.admin_notifier_cancel_message(v_msg);
  begin
    perform public.admin_notifier_cancel_message(v_msg);
    raise exception 'cancelled twice';
  exception when others then
    if sqlerrm <> 'INVALID_TRANSITION' then raise; end if;
  end;

  -- E. The Console ---------------------------------------------------------------------------------
  perform set_config('request.jwt.claim.sub', u::text, true);
  foreach v_txt in array array['select public.admin_notifier()', 'select public.admin_notifier_learnt()', 'select public.admin_notifier_serving(null)',
                               'select public.admin_notifier_overview(null, null)', 'select public.notify_phrase_check(''x'')'] loop
    begin
      execute v_txt;
      raise exception 'a customer ran %', v_txt;
    exception when others then
      if sqlerrm <> 'FORBIDDEN' then raise; end if;
    end;
  end loop;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v_r := public.admin_notifier();
  if jsonb_array_length(v_r->'topics') < 7 or jsonb_array_length(v_r->'item_groups') < 10 or v_r->'settings'->>'min_buys' <> '3' then
    raise exception 'the page: %', left(v_r::text, 400);
  end if;
  v_r := public.admin_notifier_learnt();
  if (v_r->>'habits')::int < 2 or v_r::text like '%' || u::text || '%' or v_r::text like '%' || u2::text || '%' then
    raise exception 'what it has learnt: totals only, %', v_r;
  end if;
  v_r := public.admin_notifier_serving(null);
  if v_r::text like '%' || u::text || '%' then raise exception 'serving now names a customer'; end if;
  v_r := public.admin_notifier_overview((now() at time zone 'Asia/Kolkata')::date - 1, (now() at time zone 'Asia/Kolkata')::date, null, null);
  if (v_r->'totals'->>'admin_messages')::int < 1 or (v_r->'totals'->>'phones')::int < 2 then raise exception 'overview: %', v_r->'totals'; end if;
  if (public.notify_phrase_check('Hurry, rice is in.')->>'ok')::boolean or not (public.notify_phrase_check('Fresh rice is in today.')->>'ok')::boolean then
    raise exception 'the check as the Console runs it';
  end if;
  -- Rules: nonsense refused; a change saved and logged under the admin.
  begin
    perform public.admin_notifier_save_rules('{"window_days": 40}');
    raise exception 'a 40-day window was saved';
  exception when others then
    if sqlerrm <> 'BAD_RULES' then raise; end if;
  end;
  perform public.admin_notifier_save_rules('{"window_days": 3, "min_gap_hours": 8}');
  if (select window_days from public.notify_settings) <> 3 or (select updated_by from public.notify_settings) <> v_admin
     or not exists (select 1 from public.admin_settings_log where setting = 'notifier') then
    raise exception 'rules not saved or not logged';
  end if;
  -- A topic: refused with a failing sentence; added paused under the admin; switched on.
  begin
    perform public.admin_notifier_save_topic(null, '{"name": "Exam season", "date_from": "02-10", "date_to": "03-25", "mentions": ["breakfast", "tea_coffee"]}',
                                             array['Last chance for exam snacks.']);
    raise exception 'a topic with a failing sentence was added';
  exception when others then
    if sqlerrm <> 'PHRASE_FAILS_CHECK' then raise; end if;
  end;
  v_topic := public.admin_notifier_save_topic(null, '{"name": "Exam season", "date_from": "02-10", "date_to": "03-25", "mentions": ["breakfast", "tea_coffee"]}',
                                              array['Busy mornings? Quick breakfasts are in.', 'Late study nights? Tea and coffee are in.']);
  if (select status from public.notify_topics where id = v_topic) <> 'paused' or (select created_by from public.notify_topics where id = v_topic) <> v_admin
     or (select count(*) from public.notify_phrases where topic_id = v_topic and added_by = v_admin and source = 'admin') <> 2 then
    raise exception 'the new topic';
  end if;
  perform public.admin_notifier_topic_status(v_topic, true);
  -- Phrases: edit one never sent (in place), retire one.
  select id into v_id from public.notify_phrases where topic_id = v_topic order by body limit 1;
  if public.admin_notifier_edit_phrase(v_id, 'Busy mornings? Oats and poha are in.') <> v_id then raise exception 'edit in place'; end if;
  perform public.admin_notifier_retire_phrase(v_id);
  if (select status from public.notify_phrases where id = v_id) <> 'retired' then raise exception 'retire'; end if;
  -- A sent phrase edited: the old one retired, the new wording added.
  select phrase_id into v_id from public.notify_sends where hook = 'morning' and user_id = u;
  v_topic := public.admin_notifier_edit_phrase(v_id, 'Good morning. The shelves have {items} today.');
  if v_topic = v_id or (select status from public.notify_phrases where id = v_id) <> 'retired' then
    raise exception 'a sent phrase is kept as it was sent';
  end if;
  -- AI suggestions: split, checked, decided one by one by an admin.
  insert into public.ai_recommendations (feature, subject_type, requested_by, output, service_version)
  values ('notify_suggest', 'notifications', v_admin, jsonb_build_object('suggestions', jsonb_build_array(
            jsonb_build_object('kind', 'phrase', 'topic_key', 'weekend', 'phrase', 'Slow Sunday? Fresh dosa batter and chutney are in.', 'why', 'A fifth weekend phrase.'),
            jsonb_build_object('kind', 'phrase', 'topic_key', 'store_news', 'phrase', 'Running low on dal? Order now before it goes.', 'why', 'Dal searches went up.'),
            jsonb_build_object('kind', 'topic', 'topic', jsonb_build_object('name', 'Monsoon', 'date_from', '06-15', 'date_to', '09-15', 'mentions', jsonb_build_array('tea_coffee', 'snacks', 'nope')),
                               'phrase', 'Rainy evening? Tea and snacks are in.', 'why', 'Tea searches rise in the rains.'))), 'notify-suggest 1')
  returning id into v_rec;
  if (select count(*) from public.notify_suggestions where recommendation_id = v_rec) <> 3
     or (select cardinality(problems) from public.notify_suggestions where recommendation_id = v_rec and phrase like 'Running low%') = 0
     or (select topic->'mentions' from public.notify_suggestions where recommendation_id = v_rec and kind = 'topic') <> '["tea_coffee", "snacks"]'::jsonb then
    raise exception 'the AI answer was not split and checked';
  end if;
  select id into v_sg from public.notify_suggestions where recommendation_id = v_rec and phrase like 'Running low%';
  begin
    perform public.admin_notifier_decide(v_sg, 'accepted');
    raise exception 'a failing suggestion was accepted';
  exception when others then
    if sqlerrm <> 'PHRASE_FAILS_CHECK' then raise; end if;
  end;
  perform public.admin_notifier_decide(v_sg, 'edited', 'Fresh dals are in today.');
  if not exists (select 1 from public.notify_phrases where body = 'Fresh dals are in today.' and source = 'ai' and added_by = v_admin and recommendation_id = v_rec) then
    raise exception 'an edited suggestion is added under the admin, marked as from AI';
  end if;
  select id into v_sg from public.notify_suggestions where recommendation_id = v_rec and kind = 'topic';
  v_r := public.admin_notifier_decide(v_sg, 'accepted');
  if (select status from public.notify_topics where id = (v_r->>'topic_id')::uuid) <> 'paused' then raise exception 'an accepted topic starts paused'; end if;
  if (select status from public.ai_recommendations where id = v_rec) <> 'pending' then raise exception 'decided before every suggestion was'; end if;
  select id into v_sg from public.notify_suggestions where recommendation_id = v_rec and topic_id = (select id from public.notify_topics where key = 'weekend');
  perform public.admin_notifier_decide(v_sg, 'rejected');
  if (select status from public.ai_recommendations where id = v_rec) <> 'edited' or (select decided_by from public.ai_recommendations where id = v_rec) <> v_admin then
    raise exception 'the AI record after every decision: %', (select status from public.ai_recommendations where id = v_rec);
  end if;
  begin
    perform public.admin_notifier_decide(v_sg, 'accepted');
    raise exception 'decided twice';
  exception when others then
    if sqlerrm <> 'INVALID_TRANSITION' then raise; end if;
  end;

  -- F. The smart monthly list (u3: real dates) ------------------------------------------------------
  perform pg_temp.nt_order(u3, v_store, now() - interval '3 days', jsonb_build_array(jsonb_build_array(rice1, 1)));
  insert into public.ration_plans (user_id, section, monthly_budget, people, items)
  values (u3, 'ten_min', 1000000, 3, jsonb_build_array(jsonb_build_object('product_id', rice1, 'quantity', 1), jsonb_build_object('product_id', dal1, 'quantity', 2),
                                                        jsonb_build_object('product_id', milk, 'quantity', 4)));
  update public.inventory set quantity = 0 where store_id = v_store and product_id = dal1;
  perform set_config('request.jwt.claim.sub', u3::text, true);
  v_r := public.monthly_list_smart(v_store, 'ten_min');
  if v_r->'left_out'->0->>'product_id' <> rice1::text
     or (select count(*) from jsonb_array_elements(v_r->'lines') l where l->>'product_id' = dal2::text and l->'similar_for'->>'product_id' = dal1::text and (l->>'quantity')::int = 2) <> 1
     or (select count(*) from jsonb_array_elements(v_r->'lines') l where l->>'product_id' = milk::text and (l->>'quantity')::int = 4) <> 1
     or (v_r->>'total')::bigint <> 17000 * 2 + 2900 * 4 then
    raise exception 'the monthly list: %', v_r;
  end if;
  update public.ration_plans set monthly_budget = 20000 where user_id = u3;
  v_r := public.monthly_list_smart(v_store, 'ten_min');
  if jsonb_array_length(v_r->'over_budget') <> 1 or (v_r->>'total')::bigint > 20000 then
    raise exception 'the budget: %', v_r;
  end if;
  -- Seasonal extras: a dated topic on today, its words matched to products in stock, not in the total.
  insert into public.products (category_id, name, slug, unit_label, mrp, price, images)
  values ((select id from public.categories where slug = 'oil-ghee-masala-salt-sugar-jaggery'), 'Notify Jaggery', 'notify-jaggery', '1 kg', 9000, 9000, array['https://img.test/nj.jpg'])
  returning id into v_id;
  insert into public.inventory (store_id, product_id, quantity, listed) values (v_store, v_id, 10, true);
  update public.notify_topics set date_from = to_char(now() at time zone 'Asia/Kolkata', 'MM-DD'), date_to = to_char(now() at time zone 'Asia/Kolkata', 'MM-DD'),
         extra_words = '{notify jaggery}' where key = 'winter';
  v_r := public.monthly_list_smart(v_store, 'ten_min');
  if v_r->'extras'->0->>'product_id' <> v_id::text then raise exception 'seasonal extras: %', v_r->'extras'; end if;
  perform set_config('request.jwt.claim.sub', '', true);
  begin
    perform public.monthly_list_smart(v_store, 'ten_min');
    raise exception 'the monthly list without a login';
  exception when others then
    if sqlerrm <> 'UNAUTHENTICATED' then raise; end if;
  end;

  -- G. Who may call what ---------------------------------------------------------------------------
  foreach v_txt in array array['public.run_notifier(timestamptz)', 'public.notify_sends_delivered(jsonb)', 'public.schedule_notifier_job()'] loop
    if has_function_privilege('anon', v_txt, 'execute') or has_function_privilege('authenticated', v_txt, 'execute') then
      raise exception '% is open to the apps', v_txt;
    end if;
  end loop;
  if not has_function_privilege('service_role', 'public.notify_sends_delivered(jsonb)', 'execute') then
    raise exception 'notify-order cannot report deliveries';
  end if;
  foreach v_txt in array array['public.notify_opened(uuid)', 'public.monthly_list_smart(uuid, text)', 'public.admin_notifier()',
                               'public.admin_notifier_send_message(jsonb)', 'public.ai_notify_context()'] loop
    if has_function_privilege('anon', v_txt, 'execute') then
      raise exception '% is open without a login', v_txt;
    end if;
  end loop;
  if has_function_privilege('authenticated', 'public.ai_notify_context()', 'execute') or not has_function_privilege('ai_service', 'public.ai_notify_context()', 'execute') then
    raise exception 'the AI context is for the AI role only';
  end if;
  if has_function_privilege('ai_service', 'public.admin_notifier_add_phrase(uuid, text, uuid)', 'execute') then
    raise exception 'the AI role can add a phrase';
  end if;
  foreach v_txt in array array['notify_habits', 'notify_sends', 'notify_phrases', 'notify_settings'] loop
    if has_table_privilege('authenticated', 'public.' || v_txt, 'select') or has_table_privilege('anon', 'public.' || v_txt, 'select') then
      raise exception '% is readable from the apps', v_txt;
    end if;
  end loop;
  -- The job itself runs from the database's timetable.
  v_r := public.run_notifier();
  if not (v_r ? 'planned') then raise exception 'run_notifier: %', v_r; end if;
end $$;

rollback;
