-- Runs after the other tests. The codebase check's fixes (0127, fixes build). Everything here is rolled back.
-- A. Home rows read the customer's own orders (not every delivered order), and still fill.
-- B. Deleting an account removes the location answers the person gave, the words read from their
--    lists and the AI's readings of them; old location answers go with the nightly housekeeping.
-- C. core.first_name is null without a name ("Someone"); the family cart says "Family member".
-- D. A draft photo list is not visible to the store's people through the table.
-- E. Family cart invite links: at most 20 a day per household.
-- F. Share and location links are kept as a hash only.
-- G. AI reports take the delivery-time estimate and the delivery app's assistant.
\set ON_ERROR_STOP on
begin;
insert into auth.users (phone) values ('919999900131'), ('919999900132'), ('919999900133');

create function pg_temp.fx_expect(p_sql text, p_code text, p_what text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    if sqlerrm = p_code then return; end if;
    raise exception '%: expected %, got %', p_what, p_code, sqlerrm;
  end;
  raise exception '%: expected %, but it worked', p_what, p_code;
end;
$$;

do $$
declare
  v_asker uuid := (select id from public.profiles where phone = '919999900001');
  v_partner uuid := (select id from public.profiles where phone = '919999900097');
  v_answerer uuid := (select id from public.profiles where phone = '919999900131');
  v_noname uuid := (select id from public.profiles where phone = '919999900132');
  v_writer uuid := (select id from public.profiles where phone = '919999900133');
  v_shop uuid := (select id from public.stores where code = 'RTS1');
  v_dal uuid := (select id from public.products where slug = 'toor-dal');
  v_req jsonb;
  v_token text;
  v_kept uuid;
  v_gone uuid;
  v_order uuid;
  v_reading uuid;
  v_gone_reading uuid;
  v_draft uuid;
  v_n integer;
  v_fn text;
  v jsonb;
begin
  if v_asker is null or v_partner is null or v_answerer is null or v_shop is null or v_dal is null then
    raise exception 'test people, the shop or products missing (run after smoke.sql and the seeds)';
  end if;

  -- A. The three home rows no longer go through real_delivered_orders (every delivered order).
  foreach v_fn in array array['because_you_bought', 'brands_you_buy', 'top_up_suggestions'] loop
    if (select pg_get_functiondef(p.oid) from pg_proc p where p.proname = v_fn and p.pronamespace = 'public'::regnamespace) ~ 'real_delivered_orders' then
      raise exception '% still reads every delivered order', v_fn;
    end if;
  end loop;

  -- C. Names.
  if core.first_name('  ') is not null or core.first_name(' Lakshmi  Devi ') <> 'Lakshmi' then raise exception 'core.first_name should be 0120''s'; end if;
  if core.household_first_name(null) <> 'Family member' or core.household_first_name('Ravi Kumar') <> 'Ravi' then raise exception 'household_first_name wrong'; end if;
  update public.profiles set full_name = null where id = v_noname;

  -- B and F. A location request answered by someone, who then deletes their account.
  perform set_config('request.jwt.claim.sub', v_noname::text, true);
  v_req := public.create_location_request('Ravi');
  v_token := v_req->>'token';
  if exists (select 1 from public.location_requests where token_hash = v_token) or not exists (select 1 from public.location_requests where token_hash = core.token_hash(v_token)) then
    raise exception 'a location link should be kept as its hash only';
  end if;
  perform set_config('request.jwt.claim.sub', v_answerer::text, true);
  -- The asker has no name: the receiver reads "Someone" (not "Family member").
  if public.location_request_by_token(v_token)->>'from_first_name' <> 'Someone' then
    raise exception 'a nameless asker should read as Someone: %', public.location_request_by_token(v_token);
  end if;
  perform public.answer_location_request(' ' || v_token || ' ', 17.46, 78.36, 'Plot 14', null, true);
  perform set_config('request.jwt.claim.sub', v_noname::text, true);
  if public.my_location_request(v_token)->>'status' <> 'answered' or public.my_location_request(v_token)->>'token' <> v_token then
    raise exception 'the asker should read the answer back with the link''s token';
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
  v := core.account_erase(v_answerer, null);
  if exists (select 1 from public.location_requests where id = (v_req->>'id')::uuid) or (v->'erased'->>'location_answers')::int <> 1 then
    raise exception 'the deleted person''s location answer was kept: %', v;
  end if;

  -- Old answers go with the nightly housekeeping.
  perform set_config('request.jwt.claim.sub', v_noname::text, true);
  v_req := public.create_location_request('Anil');
  update public.location_requests set expires_at = now() - interval '3 days' where id = (v_req->>'id')::uuid;
  perform set_config('request.jwt.claim.sub', '', true);
  perform public.purge_housekeeping();
  if exists (select 1 from public.location_requests where id = (v_req->>'id')::uuid) then raise exception 'housekeeping kept an old location answer'; end if;

  -- The words of a person's lists: a kept list (it became an order) and one that did not.
  update public.stores set is_open = true, opens_at = '00:00', closes_at = '00:00' where id = v_shop;
  insert into public.photo_requests (user_id, store_id, channel, image_paths, status)
  values (v_writer, v_shop, 'b2b', array[v_writer::text || '/list.jpg'], 'pending') returning id into v_kept;
  insert into public.photo_requests (user_id, store_id, channel, image_paths, status)
  values (v_writer, v_shop, 'b2b', array[v_writer::text || '/list2.jpg'], 'pending') returning id into v_gone;
  -- Any order pointing at the list keeps it (the bill's photos); an existing one is enough here.
  update public.orders set photo_request_id = v_kept
   where id = (select id from public.orders where photo_request_id is null order by created_at limit 1)
  returning id into v_order;
  if v_order is null then raise exception 'no order to link the list to'; end if;
  -- The readings were asked for by the store (not the customer), as most are.
  insert into public.ai_recommendations (feature, subject_type, subject_id, requested_by, input_summary, output, status)
  values ('photo_reading', 'photo_request', v_kept::text, v_partner, '{"photo": true}', '{"lines": [{"n": 1, "text": "Kandi pappu"}]}', 'pending')
  returning id into v_reading;
  insert into public.ai_recommendations (feature, subject_type, subject_id, requested_by, input_summary, output, status)
  values ('photo_reading', 'photo_request', v_gone::text, v_partner, '{"photo": true}', '{"lines": [{"n": 1, "text": "Ajwain"}]}', 'pending')
  returning id into v_gone_reading;
  insert into public.photo_request_lines (request_id, position, written, recommendation_id, ai_n, product_id, quantity, decision, decided_by)
  values (v_kept, 1, 'Kandi pappu 1kg', v_reading, 1, v_dal, 1, 'accepted', v_partner);
  v := core.account_erase(v_writer, null);
  if (select written from public.photo_request_lines where request_id = v_kept) is not null
     or (select product_id from public.photo_request_lines where request_id = v_kept) is distinct from v_dal then
    raise exception 'the words read from a kept list should go, the line stay';
  end if;
  if exists (select 1 from public.ai_recommendations where id in (v_reading, v_gone_reading)
              and (output is not null or input_summary is not null or text_deleted_at is null)) then
    raise exception 'the AI''s readings of the person''s lists kept their text: %', v;
  end if;

  -- D. A draft is not in the store's table view; once sent it is.
  insert into public.photo_requests (user_id, store_id, channel, image_paths, status)
  values (v_asker, v_shop, 'b2b', array[v_asker::text || '/draft.jpg'], 'draft') returning id into v_draft;
  perform set_config('request.jwt.claim.sub', v_partner::text, true);
  execute 'set local role authenticated';
  select count(*) into v_n from public.photo_requests where id = v_draft;
  execute 'reset role';
  if v_n <> 0 then raise exception 'the store''s people saw a draft through the table'; end if;
  update public.photo_requests set status = 'pending' where id = v_draft;
  execute 'set local role authenticated';
  select count(*) into v_n from public.photo_requests where id = v_draft;
  execute 'reset role';
  if v_n <> 1 then raise exception 'the store''s people should see a sent list'; end if;
  if not exists (select 1 from pg_policies where tablename = 'photo_requests' and policyname = 'photo_requests support read' and qual ~ 'draft') then
    raise exception 'support should not see drafts either';
  end if;

  -- E. Family cart invites: 20 a day per household, then TOO_MANY_REQUESTS.
  perform set_config('request.jwt.claim.sub', v_noname::text, true);
  for v_n in 1..20 loop
    perform public.create_household_invite();
  end loop;
  perform pg_temp.fx_expect('select public.create_household_invite()', 'TOO_MANY_REQUESTS', 'the 21st invite link of the day');
  if (select count(*) from public.household_invites i join public.household_members m on m.household_id = i.household_id
       where m.user_id = v_noname and i.stopped_at is null) <> 10 then
    raise exception 'at most 10 invite links should work at once';
  end if;
  -- The family cart names a nameless member "Family member".
  if public.family_cart()->'household'->'members'->0->>'first_name' <> 'Family member' then
    raise exception 'the family cart should say Family member: %', public.family_cart();
  end if;

  -- G. AI reports.
  perform set_config('request.jwt.claim.sub', v_asker::text, true);
  if public.report_ai_answer('delivery_time_estimate', 'Arrives in about 25 min', 'wrong', null, null, null, 'website') is null
     or public.report_ai_answer('rider_assistant', 'Marked as delivered?', 'not_relevant', 'delivered', null, null, 'app') is null then
    raise exception 'the delivery estimate and the delivery app''s assistant should take reports';
  end if;
  perform pg_temp.fx_expect('select public.report_ai_answer(''pricing_magic'', ''x'', ''wrong'')', 'BAD_REQUEST', 'an unknown AI feature');
end;
$$;

select 'fixes OK' as result;
rollback;
