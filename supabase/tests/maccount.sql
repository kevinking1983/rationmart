-- Runs after the other tests (0126, m-account build). Deleting an account clears the words of the
-- handwritten-list call (0121):
-- A. A photo order that became an order is kept, but its note and what was agreed on the call go.
-- B. The calls, messages and outcome notes on the person's photo orders go.
-- C. Something the person wrote on another customer's photo order loses its words; the row stays.
-- D. A photo order that never became an order still goes whole, and the summary says what went.
-- Everything here is rolled back.
\set ON_ERROR_STOP on
begin;
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_other uuid := (select id from public.profiles where phone = '919999900001');
  v_cust uuid;
  v_store uuid;
  v_src public.orders%rowtype;
  v_order uuid := gen_random_uuid();
  v_kept uuid;
  v_draft uuid;
  v_others uuid;
  v_event bigint;
  v jsonb;
begin
  if v_admin is null or v_other is null then
    raise exception 'test people missing (run after smoke.sql)';
  end if;
  perform set_config('ration.silent', 'on', true);
  insert into auth.users (phone, raw_user_meta_data) values ('919999900311', '{"full_name": "Meena Test"}') returning id into v_cust;
  select id into v_store from public.stores order by created_at limit 1;
  if v_store is null then raise exception 'no store to use'; end if;

  -- A photo order that became an order (kept), one that never did (a draft), and another customer's.
  insert into public.photo_requests (user_id, store_id, channel, image_paths, note, status, agreed_note, call_status)
  values (v_cust, v_store, 'ten_min', array[v_cust::text || '/list.jpg'], 'Ring twice, my mother is at home', 'accepted',
          'Agreed: 2 kg atta instead of 5, call Meena on 9876543210 before coming', 'confirmed')
  returning id into v_kept;
  insert into public.photo_requests (user_id, store_id, channel, image_paths, note, status)
  values (v_cust, v_store, 'ten_min', array[v_cust::text || '/draft.jpg'], 'Draft note', 'draft')
  returning id into v_draft;
  insert into public.photo_requests (user_id, store_id, channel, image_paths, status)
  values (v_other, v_store, 'ten_min', array[v_other::text || '/other.jpg'], 'pending')
  returning id into v_others;

  select * into v_src from public.orders where business_snapshot is null and address_snapshot is not null order by created_at limit 1;
  if v_src.id is null then raise exception 'no order to copy'; end if;
  insert into public.orders select * from jsonb_populate_record(null::public.orders, to_jsonb(v_src) || jsonb_build_object(
    'id', v_order, 'order_number', 'RTMAC' || substr(replace(v_order::text, '-', ''), 1, 10), 'user_id', v_cust, 'rider_id', null,
    'status', 'delivered', 'photo_request_id', v_kept, 'customer_note', null,
    'address_snapshot', jsonb_build_object('line1', '4 Quiet Street', 'city', 'Hyderabad', 'state', 'TS', 'pincode', '500081', 'lat', 17.44, 'lng', 78.38)));
  update public.photo_requests set order_id = v_order where id = v_kept;

  -- The call and messages on the kept request, and the person's words on the other customer's.
  insert into public.photo_request_events (request_id, user_id, kind, by_user) values (v_kept, v_cust, 'call', v_admin);
  insert into public.photo_request_events (request_id, user_id, kind, outcome, body, by_user)
  values (v_kept, v_cust, 'outcome', 'confirmed', 'Meena said the flat is on the 3rd floor', v_admin);
  insert into public.photo_request_events (request_id, user_id, kind, body, by_user) values (v_kept, v_cust, 'message', 'Is the atta 5 kg?', v_admin);
  insert into public.photo_request_events (request_id, user_id, kind, body, by_user) values (v_kept, v_cust, 'reply', 'No, 2 kg please', v_cust);
  insert into public.photo_request_events (request_id, user_id, kind, body, by_user)
  values (v_others, v_other, 'message', 'Meena here, your list is ready', v_cust) returning id into v_event;

  v := core.account_erase(v_cust, v_admin);

  -- A. Kept, without the words.
  if not exists (select 1 from public.photo_requests where id = v_kept) then raise exception 'A: the photo order behind a bill was removed'; end if;
  if (select note from public.photo_requests where id = v_kept) is not null then raise exception 'A: the note stayed'; end if;
  if (select agreed_note from public.photo_requests where id = v_kept) is not null then raise exception 'A: what was agreed on the call stayed'; end if;
  if (select image_paths from public.photo_requests where id = v_kept) is distinct from array[v_cust::text || '/list.jpg'] then
    raise exception 'A: the photo kept with the bill changed';
  end if;
  if (v->'erased'->>'photo_request_notes')::int is distinct from 1 then raise exception 'A: summary should count the notes: %', v; end if;

  -- B. The calls and messages on the person's photo orders.
  if exists (select 1 from public.photo_request_events where user_id = v_cust) then raise exception 'B: the person''s photo order calls stayed'; end if;
  if (v->'erased'->>'photo_request_events')::int is distinct from 4 then raise exception 'B: summary should count 4 events: %', v; end if;

  -- C. The other customer's request: the row stays, the person's words go.
  if not exists (select 1 from public.photo_request_events where id = v_event) then raise exception 'C: another customer''s record was removed'; end if;
  if (select body from public.photo_request_events where id = v_event) is not null then raise exception 'C: the person''s words stayed on another order'; end if;
  if (v->'erased'->>'photo_request_texts')::int is distinct from 1 then raise exception 'C: summary should count the text: %', v; end if;
  if not exists (select 1 from public.photo_requests where id = v_others) then raise exception 'C: another customer''s request was removed'; end if;

  -- D. The draft went whole.
  if exists (select 1 from public.photo_requests where id = v_draft) then raise exception 'D: a photo order that never became an order stayed'; end if;
  if (v->'erased'->>'photo_requests')::int is distinct from 1 then raise exception 'D: summary should count the draft: %', v; end if;
  if (select full_name from public.profiles where id = v_cust) <> 'Deleted customer' then raise exception 'D: the profile was not emptied'; end if;
end;
$$;
rollback;
