-- Runs after smoke.sql. Handwritten list orders (0121, photocall build): the store always calls before
-- the bill; the AI's read is decided line by line under the executive; the customer can send the list
-- or fix it themselves. Everything here is rolled back.
-- A. A draft is the customer's until sent; the store does not see it; sending makes it pending.
-- B. Roles: the request's store (RATION staff for a dark store, the shop's partner for a B2B shop)
--    works on it; another location's people do not; only the customer sees their own request.
-- C. The bill is refused until the list is confirmed (by a call, or by message).
-- D. The call: Call now is logged (attempts); no answer sets next_call_at from the setting (admins
--    change it, logged); call later needs a time within a day; confirmed by message needs a message
--    and the customer's reply after it (0127); what was agreed.
-- E. The AI's lines: the suggestion comes from the reading itself; accepted, edited, rejected, added
--    under the executive; forged readings refused; unchanged lines keep who decided them.
-- F. Sending the bill decides the reading under the executive; an unused reading is rejected.
-- G. Fixed by the customer, withdrawn, expired.
-- H. The AI role sees only whose request it is, and nothing it may write.
\set ON_ERROR_STOP on
begin;
do $$
declare
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_staff uuid := (select id from public.profiles where phone = '919999900098');
  v_partner uuid := (select id from public.profiles where phone = '919999900097');
  v_store uuid;
  v_shop uuid := (select id from public.stores where code = 'RTS1');
  v_addr uuid;
  v_dal uuid := (select id from public.products where slug = 'toor-dal');
  v_milk uuid := (select id from public.products where slug = 'toned-milk');
  v_bread uuid := (select id from public.products where slug = 'brown-bread');
  v_req uuid;
  v_req2 uuid;
  v_b2b uuid;
  v_reading uuid;
  v_other_reading uuid;
  v_foreign uuid;
  v_order uuid;
  v jsonb;
  v_err text;
  v_phone text;
  v_at timestamptz;
  v_rec record;
begin
  if v_user is null or v_admin is null or v_staff is null or v_partner is null or v_shop is null or v_dal is null or v_milk is null or v_bread is null then
    raise exception 'test people, stores or products missing (run after smoke.sql)';
  end if;
  perform set_config('request.jwt.claims', '', true);
  -- A dark store of our own far from the others (the nationwide test store closed so it serves), with
  -- the dark store staff member and stock; the B2B shop from smoke.sql near the smoke address.
  update public.stores set is_open = false where code = 'TEST01';
  insert into public.stores (name, code, address, lat, lng, service_radius_m) values ('Photo Call', 'PCALL', 'A', 25.0, 85.0, 3000) returning id into v_store;
  insert into public.store_members (store_id, user_id, role) values (v_store, v_staff, 'staff');
  insert into public.inventory (store_id, product_id, quantity, listed) values (v_store, v_dal, 50, true), (v_store, v_milk, 50, true), (v_store, v_bread, 50, true)
    on conflict (store_id, product_id) do update set quantity = 50, listed = true;
  insert into public.addresses (user_id, line1, city, state, pincode, lat, lng) values (v_user, '12 MG Road', 'Patna', 'BR', '800001', 25.0, 85.0) returning id into v_addr;
  if (select id from public.find_serving_location('dark_store', 25.0, 85.0)) is distinct from v_store then raise exception 'the test store should serve its point'; end if;
  update public.stores set is_open = true, opens_at = '00:00', closes_at = '00:00' where id in (v_store, v_shop);
  if (select retry_minutes from public.photo_order_settings) <> 10 then raise exception 'retry after no answer should start at 10 minutes'; end if;

  -- A. A draft: the customer's until sent.
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  v_req := public.create_photo_request_draft(v_store, v_addr, array[v_user::text || '/call-list.jpg'], 'Please call before 7 pm');
  if (select status from public.photo_requests where id = v_req) <> 'draft' or (select sent_at from public.photo_requests where id = v_req) is not null then
    raise exception 'a draft should wait for the customer';
  end if;
  if public.my_photo_request(v_req)->>'step' <> 'choose' then raise exception 'a draft is the customer''s choice: %', public.my_photo_request(v_req); end if;
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  begin
    perform public.photo_request_detail(v_req);
    raise exception 'the store saw a draft';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'NOT_FOUND' then raise exception 'draft: expected NOT_FOUND, got %', v_err; end if;
  end;
  begin
    perform public.log_photo_call(v_req);
    raise exception 'the store called about a draft';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'NOT_FOUND' then raise exception 'draft call: expected NOT_FOUND, got %', v_err; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  perform public.send_photo_request(v_req);
  if (select status from public.photo_requests where id = v_req) <> 'pending' or (select sent_at from public.photo_requests where id = v_req) is null
     or (select call_status from public.photo_requests where id = v_req) <> 'to_call' then
    raise exception 'sending should reach the store, to be called';
  end if;
  if public.my_photo_request(v_req)->>'step' <> 'sent' then raise exception 'step should be sent'; end if;
  begin
    perform public.send_photo_request(v_req);
    raise exception 'sent twice';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'INVALID_TRANSITION' then raise exception 'send twice: expected INVALID_TRANSITION, got %', v_err; end if;
  end;

  -- B. Roles: another location's partner, and another person.
  perform set_config('request.jwt.claim.sub', v_partner::text, true);
  begin
    perform public.photo_request_detail(v_req);
    raise exception 'a shop partner read a dark store''s request';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'FORBIDDEN' then raise exception 'partner detail: expected FORBIDDEN, got %', v_err; end if;
  end;
  begin
    perform public.record_photo_call(v_req, 'confirmed', null, null);
    raise exception 'a shop partner recorded a dark store''s call';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'FORBIDDEN' then raise exception 'partner call: expected FORBIDDEN, got %', v_err; end if;
  end;
  begin
    perform public.my_photo_request(v_req);
    raise exception 'someone else read the customer''s request';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'NOT_FOUND' then raise exception 'other person: expected NOT_FOUND, got %', v_err; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform public.record_photo_call(v_req, 'confirmed', null, null);
    raise exception 'the customer confirmed their own call';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'FORBIDDEN' then raise exception 'customer call: expected FORBIDDEN, got %', v_err; end if;
  end;

  -- E. The AI's lines. Two readings recorded against the request (as ai-assist records them): the
  -- customer's of the photo, and an older one of the same photo; a third against another request.
  insert into public.ai_recommendations (feature, subject_type, subject_id, requested_by, input_summary, output, model, status, created_at)
  values ('photo_reading', 'photo_request', v_req::text, v_user, jsonb_build_object('photo', true, 'photo_path', v_user::text || '/call-list.jpg'),
          jsonb_build_object('width', 360, 'height', 480, 'unread', 1, 'lines', jsonb_build_array(
            jsonb_build_object('n', 1, 'text', 'Kandi pappu 1kg', 'status', 'matched', 'quantity', 1, 'unit', 'kg', 'packs', 1, 'confidence', 0.92,
                               'candidates', jsonb_build_array(jsonb_build_object('product_id', v_dal, 'name', 'Toor Dal', 'available', true))),
            jsonb_build_object('n', 2, 'text', 'milk 2', 'status', 'matched', 'quantity', 2, 'unit', null, 'packs', 2, 'confidence', 0.7,
                               'candidates', jsonb_build_array(jsonb_build_object('product_id', v_bread, 'name', 'Brown Bread', 'available', false),
                                                               jsonb_build_object('product_id', v_milk, 'name', 'Toned Milk', 'available', true))),
            jsonb_build_object('n', 3, 'text', 'Agar..', 'status', 'unread', 'quantity', null, 'unit', null, 'packs', 1, 'confidence', 0, 'candidates', '[]'::jsonb))),
          'RapidOCR', 'pending', now())
  returning id into v_reading;
  insert into public.ai_recommendations (feature, subject_type, subject_id, requested_by, input_summary, output, model, status, created_at)
  values ('photo_reading', 'photo_request', v_req::text, v_user, jsonb_build_object('photo', true), jsonb_build_object('lines', '[]'::jsonb), 'RapidOCR', 'pending', now() - interval '1 hour')
  returning id into v_other_reading;
  insert into public.ai_recommendations (feature, subject_type, subject_id, requested_by, output, status)
  values ('photo_reading', 'photo_request', gen_random_uuid()::text, v_user,
          jsonb_build_object('lines', jsonb_build_array(jsonb_build_object('n', 1, 'text', 'x', 'status', 'matched', 'confidence', 1, 'candidates', '[]'::jsonb))), 'pending')
  returning id into v_foreign;
  -- A fix the customer asked for is not a reading.
  insert into public.ai_recommendations (feature, subject_type, subject_id, requested_by, input_summary, output, status)
  values ('photo_reading', 'photo_request', v_req::text, v_user, '{"fix": true}', '{"changes": []}', 'pending');

  v := public.my_photo_request(v_req);
  if jsonb_array_length(v->'readings') <> 1 or (v->'readings'->0->>'id')::uuid <> v_reading or not (v->'readings'->0->>'by_customer')::boolean then
    raise exception 'the customer should see their latest reading of the photo (not the fix): %', v->'readings';
  end if;
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  v := public.photo_request_detail(v_req);
  if (v->'readings'->0->>'id')::uuid <> v_reading or v->'customer'->>'address' not like '12 MG Road%' or (v->>'retry_minutes')::int <> 10
     or v->'request'->>'note' <> 'Please call before 7 pm' or v ? 'phone' or (v->'customer') ? 'phone' then
    raise exception 'the executive''s screen is wrong: %', v;
  end if;

  v := public.save_photo_request_lines(v_req, jsonb_build_array(
    jsonb_build_object('reading_id', v_reading, 'n', 1, 'written', 'changed on screen', 'product_id', v_dal, 'quantity', 1),
    jsonb_build_object('reading_id', v_reading, 'n', 2, 'product_id', v_milk, 'quantity', 2),
    jsonb_build_object('reading_id', v_reading, 'n', 3, 'removed', true),
    jsonb_build_object('written', 'curd', 'product_id', v_bread, 'quantity', 1),
    jsonb_build_object('written', 'taken out again', 'product_id', v_bread, 'quantity', 1, 'removed', true)));
  if v <> '{"lines": 4, "added": 1, "edited": 0, "accepted": 2, "rejected": 1}'::jsonb then raise exception 'line decisions wrong: %', v; end if;
  -- The suggestion kept beside each line, from the reading (not from the screen).
  select * into v_rec from public.photo_request_lines where request_id = v_req and ai_n = 1;
  if v_rec.written <> 'Kandi pappu 1kg' or v_rec.ai_product_id <> v_dal or v_rec.ai_quantity <> 1 or v_rec.ai_sure <> 'clear' or v_rec.decision <> 'accepted' or v_rec.decided_by <> v_staff then
    raise exception 'line 1 wrong: %', row_to_json(v_rec);
  end if;
  select * into v_rec from public.photo_request_lines where request_id = v_req and ai_n = 2;
  -- The first available candidate is the suggestion (the bread is out of stock); a count with no unit is packs.
  if v_rec.ai_product_id <> v_milk or v_rec.ai_quantity <> 2 or v_rec.ai_sure <> 'check' or v_rec.decision <> 'accepted' then
    raise exception 'line 2 wrong: %', row_to_json(v_rec);
  end if;
  select * into v_rec from public.photo_request_lines where request_id = v_req and ai_n = 3;
  if v_rec.ai_product_id is not null or v_rec.ai_sure <> 'unclear' or v_rec.decision <> 'rejected' or not v_rec.removed or v_rec.product_id is not null then
    raise exception 'line 3 wrong: %', row_to_json(v_rec);
  end if;
  if (select decision from public.photo_request_lines where request_id = v_req and ai_n is null) <> 'added' then raise exception 'added line wrong'; end if;
  -- Line 2 with another quantity is edited (only the line that changed).
  v := public.save_photo_request_lines(v_req, jsonb_build_array(
    jsonb_build_object('reading_id', v_reading, 'n', 1, 'product_id', v_dal, 'quantity', 1),
    jsonb_build_object('reading_id', v_reading, 'n', 2, 'product_id', v_milk, 'quantity', 3),
    jsonb_build_object('reading_id', v_reading, 'n', 3, 'removed', true),
    jsonb_build_object('written', 'curd', 'product_id', v_bread, 'quantity', 1)));
  if (v->>'edited')::int <> 1 or (v->>'accepted')::int <> 1 then raise exception 'second save wrong: %', v; end if;
  -- Saved again by an admin: unchanged lines keep who decided them; a changed one is the admin's.
  select decided_at into v_at from public.photo_request_lines where request_id = v_req and ai_n = 1;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.save_photo_request_lines(v_req, jsonb_build_array(
    jsonb_build_object('reading_id', v_reading, 'n', 1, 'product_id', v_dal, 'quantity', 1),
    jsonb_build_object('reading_id', v_reading, 'n', 2, 'product_id', v_milk, 'quantity', 2),
    jsonb_build_object('reading_id', v_reading, 'n', 3, 'removed', true),
    jsonb_build_object('written', 'curd', 'product_id', v_bread, 'quantity', 1)));
  if (select decided_by from public.photo_request_lines where request_id = v_req and ai_n = 1) <> v_staff
     or (select decided_at from public.photo_request_lines where request_id = v_req and ai_n = 1) <> v_at
     or (select decided_by from public.photo_request_lines where request_id = v_req and ai_n = 2) <> v_admin
     or (select decided_by from public.photo_request_lines where request_id = v_req and ai_n is null) <> v_staff then
    raise exception 'who decided each line is wrong';
  end if;
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  -- Forged or repeated readings, bad quantities.
  begin
    perform public.save_photo_request_lines(v_req, jsonb_build_array(jsonb_build_object('reading_id', v_foreign, 'n', 1, 'product_id', v_dal, 'quantity', 1)));
    raise exception 'a reading of another request was used';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'READING_NOT_FOUND' then raise exception 'foreign reading: expected READING_NOT_FOUND, got %', v_err; end if;
  end;
  begin
    perform public.save_photo_request_lines(v_req, jsonb_build_array(jsonb_build_object('reading_id', v_reading, 'n', 9, 'product_id', v_dal, 'quantity', 1)));
    raise exception 'a line the reading does not have was used';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'READING_NOT_FOUND' then raise exception 'missing line: expected READING_NOT_FOUND, got %', v_err; end if;
  end;
  begin
    perform public.save_photo_request_lines(v_req, jsonb_build_array(jsonb_build_object('reading_id', v_reading, 'n', 1, 'product_id', v_dal, 'quantity', 1),
                                                                     jsonb_build_object('reading_id', v_reading, 'n', 1, 'product_id', v_dal, 'quantity', 2)));
    raise exception 'a line was used twice';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'BAD_REQUEST' then raise exception 'twice: expected BAD_REQUEST, got %', v_err; end if;
  end;
  begin
    perform public.save_photo_request_lines(v_req, jsonb_build_array(jsonb_build_object('written', 'x', 'product_id', v_dal, 'quantity', 0)));
    raise exception 'quantity 0 saved';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'INVALID_QUANTITY' then raise exception 'quantity: expected INVALID_QUANTITY, got %', v_err; end if;
  end;
  if (select count(*) from public.photo_request_lines where request_id = v_req) <> 4 then raise exception 'a refused save changed the lines'; end if;
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  if public.my_photo_request(v_req)->>'step' <> 'reading' then raise exception 'step should be reading'; end if;

  -- C. No bill before the list is confirmed.
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  begin
    perform public.bill_photo_request(v_req, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 1)));
    raise exception 'billed without a call';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'CALL_NOT_CONFIRMED' then raise exception 'bill: expected CALL_NOT_CONFIRMED, got %', v_err; end if;
  end;

  -- D. The call.
  v_phone := public.log_photo_call(v_req);
  if v_phone <> '919999900001' then raise exception 'Call now should give the customer''s number, got %', v_phone; end if;
  if (select call_attempts from public.photo_requests where id = v_req) <> 1 or (select called_by from public.photo_requests where id = v_req) <> v_staff
     or (select count(*) from public.photo_request_events where request_id = v_req and kind = 'call' and by_user = v_staff) <> 1 then
    raise exception 'the call should be logged';
  end if;
  v := public.record_photo_call(v_req, 'no_answer', null, null);
  if v->>'call_status' <> 'no_answer' or (v->>'call_attempts')::int <> 1
     or abs(extract(epoch from (v->>'next_call_at')::timestamptz - (now() + interval '10 minutes'))) > 5 then
    raise exception 'no answer: try again in 10 minutes, the logged call counted once: %', v;
  end if;
  -- Called from another phone: still an attempt.
  v := public.record_photo_call(v_req, 'no_answer', null, null);
  if (v->>'call_attempts')::int <> 2 then raise exception 'a call from another phone should count: %', v; end if;
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  if public.my_photo_request(v_req)->>'step' <> 'call' then raise exception 'step should be call'; end if;
  -- The time is the team's setting (admins only, logged).
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  begin
    perform public.admin_set_photo_order_settings(20);
    raise exception 'staff changed the setting';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'FORBIDDEN' then raise exception 'setting: expected FORBIDDEN, got %', v_err; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  begin
    perform public.admin_set_photo_order_settings(0);
    raise exception 'retry of 0 minutes saved';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'BAD_RULES' then raise exception 'setting: expected BAD_RULES, got %', v_err; end if;
  end;
  if (public.admin_set_photo_order_settings(25)->>'retry_minutes')::int <> 25 then raise exception 'setting not saved'; end if;
  if not exists (select 1 from public.admin_settings_log where setting = 'photo_orders' and admin_id = v_admin and after->>'retry_minutes' = '25') then
    raise exception 'the setting change should be logged';
  end if;
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  v := public.record_photo_call(v_req, 'no_answer', null, null);
  if abs(extract(epoch from (v->>'next_call_at')::timestamptz - (now() + interval '25 minutes'))) > 5 then raise exception 'retry should follow the setting: %', v; end if;
  -- Call later: a time within a day.
  foreach v_at in array array[null, now() - interval '1 minute', now() + interval '2 days']::timestamptz[] loop
    begin
      perform public.record_photo_call(v_req, 'call_later', null, v_at);
      raise exception 'call later at % accepted', v_at;
    exception when raise_exception then
      get stacked diagnostics v_err = message_text;
      if v_err <> 'BAD_TIME' then raise exception 'call later: expected BAD_TIME, got %', v_err; end if;
    end;
  end loop;
  v := public.record_photo_call(v_req, 'call_later', 'She is at work till 6', now() + interval '3 hours');
  if v->>'call_status' <> 'call_later' or abs(extract(epoch from (v->>'next_call_at')::timestamptz - (now() + interval '3 hours'))) > 1
     or v->>'agreed_note' <> 'She is at work till 6' then
    raise exception 'call later wrong: %', v;
  end if;
  begin
    perform public.record_photo_call(v_req, 'maybe', null, null);
    raise exception 'an unknown outcome saved';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'BAD_REQUEST' then raise exception 'outcome: expected BAD_REQUEST, got %', v_err; end if;
  end;
  -- Confirmed by message: only after a message, which the customer sees and answers.
  begin
    perform public.record_photo_call(v_req, 'confirmed_by_message', null, null);
    raise exception 'confirmed by message without a message';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'NO_MESSAGE_SENT' then raise exception 'message: expected NO_MESSAGE_SENT, got %', v_err; end if;
  end;
  begin
    perform public.send_photo_request_message(v_req, '   ');
    raise exception 'an empty message sent';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'BAD_REQUEST' then raise exception 'empty message: expected BAD_REQUEST, got %', v_err; end if;
  end;
  perform public.send_photo_request_message(v_req, 'We tried to call you about your list. Is toor dal 1 kg and milk 2 right?');
  -- A message alone is not a confirmation: the customer has to answer it (0127).
  begin
    perform public.record_photo_call(v_req, 'confirmed_by_message', null, null);
    raise exception 'confirmed by message before the customer replied';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'NO_REPLY' then raise exception 'no reply: expected NO_REPLY, got %', v_err; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  begin
    perform public.reply_photo_request(v_req, 'Yes');
    raise exception 'someone else replied';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'NOT_FOUND' then raise exception 'reply: expected NOT_FOUND, got %', v_err; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  perform public.reply_photo_request(v_req, 'Yes, that is right. No agarbatti, I meant ajwain.');
  v := public.my_photo_request(v_req);
  if jsonb_array_length(v->'messages') <> 2 or v->'messages'->0->>'from' <> 'store' or v->'messages'->1->>'from' <> 'you' then
    raise exception 'the customer should see the messages both ways: %', v->'messages';
  end if;
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  v := public.record_photo_call(v_req, 'confirmed_by_message', 'Toor dal 1 kg, milk 2. No agarbatti, she meant ajwain.', null);
  if v->>'call_status' <> 'confirmed_by_message' or v->>'next_call_at' is not null or (v->>'call_attempts')::int <> 4 then
    raise exception 'confirmed by message wrong (a message is not a call): %', v;
  end if;
  if jsonb_array_length(public.photo_request_detail(v_req)->'events') < 8 then raise exception 'the executive should see every call, message and outcome'; end if;

  -- F. The bill, and the reading decided under the executive.
  v_order := public.bill_photo_request(v_req, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 1), jsonb_build_object('product_id', v_milk, 'quantity', 2)));
  if (select status from public.photo_requests where id = v_req) <> 'billed' or (select status from public.orders where id = v_order) <> 'awaiting_customer' then
    raise exception 'the bill should reach the customer to accept';
  end if;
  select * into v_rec from public.ai_recommendations where id = v_reading;
  if v_rec.status <> 'edited' or v_rec.decided_by <> v_staff or (v_rec.applied->>'order_id')::uuid <> v_order or (v_rec.applied->>'rejected')::int <> 1 then
    raise exception 'the reading should be decided line by line under the executive: %', row_to_json(v_rec);
  end if;
  if (select status from public.ai_recommendations where id = v_other_reading) <> 'rejected'
     or (select decision_note from public.ai_recommendations where id = v_other_reading) <> 'Not used for the bill' then
    raise exception 'an unused reading should be rejected';
  end if;
  if exists (select 1 from public.ai_recommendations where subject_id = v_req::text and input_summary->>'fix' = 'true' and status <> 'pending') then
    raise exception 'the customer''s fix is theirs to decide';
  end if;
  begin
    perform public.record_photo_call(v_req, 'confirmed', null, null);
    raise exception 'a call recorded after the bill';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'INVALID_TRANSITION' then raise exception 'after bill: expected INVALID_TRANSITION, got %', v_err; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  if public.my_photo_request(v_req)->>'step' <> 'bill' then raise exception 'step should be bill'; end if;
  begin
    perform public.close_photo_request_fixed(v_req);
    raise exception 'a billed request closed as fixed';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'INVALID_TRANSITION' then raise exception 'fixed after bill: expected INVALID_TRANSITION, got %', v_err; end if;
  end;

  -- G. Fixed by the customer (from a draft, or a sent list not billed yet), withdrawn, expired.
  v_req2 := public.create_photo_request_draft(v_store, v_addr, array[v_user::text || '/fix.jpg'], null);
  perform public.close_photo_request_fixed(v_req2);
  if (select status from public.photo_requests where id = v_req2) <> 'fixed' or public.my_photo_request(v_req2)->>'step' <> 'closed' then
    raise exception 'fixed by the customer should close the request';
  end if;
  v_req2 := public.create_photo_request(v_store, v_addr, array[v_user::text || '/fix2.jpg'], null);
  perform public.close_photo_request_fixed(v_req2);
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  begin
    perform public.log_photo_call(v_req2);
    raise exception 'the store called about a list the customer fixed';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'INVALID_TRANSITION' then raise exception 'fixed: expected INVALID_TRANSITION, got %', v_err; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  v_req2 := public.create_photo_request_draft(v_store, v_addr, array[v_user::text || '/drop.jpg'], null);
  perform public.cancel_photo_request(v_req2);
  if (select status from public.photo_requests where id = v_req2) <> 'cancelled' then raise exception 'a draft should be withdrawn'; end if;
  v_req2 := public.create_photo_request_draft(v_store, v_addr, array[v_user::text || '/old.jpg'], null);
  update public.photo_requests set created_at = now() - interval '13 hours' where id = v_req2;
  -- A list sent 13 hours ago whose customer asked to be called back soon stays; one nobody called back expires.
  v_b2b := public.create_photo_request(v_store, v_addr, array[v_user::text || '/later.jpg'], null);
  update public.photo_requests set sent_at = now() - interval '13 hours', call_status = 'call_later', next_call_at = now() + interval '1 hour' where id = v_b2b;
  perform set_config('request.jwt.claim.sub', '', true);
  perform public.expire_proposals();
  if (select status from public.photo_requests where id = v_req2) <> 'expired' then raise exception 'an old draft should expire'; end if;
  if (select status from public.photo_requests where id = v_b2b) <> 'pending' then raise exception 'a promised call back should keep the list'; end if;

  -- B (shops). The B2B shop's partner works on its own request; RATION's dark store staff do not.
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  v_b2b := public.create_photo_request(v_shop, (select id from public.addresses where user_id = v_user and line1 = '12 MG Road' and city = 'Bengaluru' order by created_at limit 1),
                                       array[v_user::text || '/shop-list.jpg'], null);
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  begin
    perform public.log_photo_call(v_b2b);
    raise exception 'dark store staff called about a shop''s request';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'FORBIDDEN' then raise exception 'staff on shop: expected FORBIDDEN, got %', v_err; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_partner::text, true);
  begin
    perform public.bill_photo_request(v_b2b, null, 50000, 'bills/' || v_shop::text || '/bill-call.jpg');
    raise exception 'a shop billed by total without a call';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'CALL_NOT_CONFIRMED' then raise exception 'shop bill: expected CALL_NOT_CONFIRMED, got %', v_err; end if;
  end;
  perform public.log_photo_call(v_b2b);
  perform public.record_photo_call(v_b2b, 'confirmed', 'Usual brands', null);
  v_order := public.bill_photo_request(v_b2b, null, 50000, 'bills/' || v_shop::text || '/bill-call.jpg');
  if (select status from public.photo_requests where id = v_b2b) <> 'billed' or (select called_by from public.photo_requests where id = v_b2b) <> v_partner then
    raise exception 'the shop''s confirmed request should bill';
  end if;

  -- H. The AI role: whose request it is, read only.
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  v_req2 := public.create_photo_request_draft(v_store, v_addr, array[v_user::text || '/ai.jpg'], null);
  execute 'set local role ai_service';
  v := public.ai_photo_request_scope(v_req2);
  if (v->>'store_id')::uuid <> v_store or v->'image_paths'->>0 <> v_user::text || '/ai.jpg' then raise exception 'scope wrong: %', v; end if;
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  begin
    perform public.ai_photo_request_scope(v_req2);
    raise exception 'the store''s AI read a draft';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'NOT_FOUND' then raise exception 'scope draft: expected NOT_FOUND, got %', v_err; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_partner::text, true);
  begin
    perform public.ai_photo_request_scope(v_req2);
    raise exception 'another shop''s AI read the request';
  exception when raise_exception then
    get stacked diagnostics v_err = message_text;
    if v_err <> 'NOT_FOUND' then raise exception 'scope partner: expected NOT_FOUND, got %', v_err; end if;
  end;
  begin
    perform public.save_photo_request_lines(v_req2, '[]');
    raise exception 'the AI role saved lines';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';
  execute 'set local role authenticated';
  begin
    perform public.ai_photo_request_scope(v_req2);
    raise exception 'a person ran the AI role''s function';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';
  if has_table_privilege('authenticated', 'public.photo_request_lines', 'select') or has_table_privilege('anon', 'public.photo_request_events', 'select')
     or has_table_privilege('authenticated', 'public.photo_order_settings', 'update') then
    raise exception 'the new tables are read through their functions only';
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
end $$;
rollback;
