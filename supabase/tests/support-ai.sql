-- Runs after the other tests. Support AI for agents and real usage as training data (0057): the
-- features start off; the AI role reads tickets only through functions that check the agent and
-- hide names, phone numbers and addresses; it writes nothing but its recommendations; Accept goes
-- through support_update_ticket and is logged under the agent; the request as the model saw it is
-- kept only when the owner switched it on; only the owner (or the database owner) exports it.
-- Everything here is rolled back.
\set ON_ERROR_STOP on
begin;
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_support uuid := (select id from public.profiles where phone = '919999900096');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_order uuid := (select id from public.orders where user_id = (select id from public.profiles where phone = '919999900001') order by created_at desc limit 1);
  v_ticket uuid;
  v_msg uuid;
  v_note uuid;
  v_rec uuid;
  v_rec2 uuid;
  v jsonb;
  v_n integer;
  v_text text;
begin
  if v_admin is null or v_support is null or v_user is null then
    raise exception 'test people missing (run after smoke.sql)';
  end if;

  -- The register: three new features, all off; nothing kept for training anywhere.
  if (select count(*) from public.ai_features where key in ('support_triage', 'support_summary', 'support_translate') and mode = 'off') <> 3 then
    raise exception 'support AI features missing or not off';
  end if;
  if exists (select 1 from public.ai_features where keep_for_training) then raise exception 'training data kept by default'; end if;
  if (select purpose from public.ai_features where key = 'support_reply_draft') !~ 'situation' then raise exception 'reply drafts do not mention situations'; end if;

  -- A ticket whose messages carry the customer's name, a phone number, an e-mail and an agent's name.
  update public.profiles set full_name = 'Lakshmi Devi' where id = v_user;
  update public.profiles set full_name = 'Suresh Babu' where id = v_support;
  insert into public.support_tickets (ticket_number, user_id, order_id, category, kind, source, first_response_due)
  values ('RTT269990001', v_user, v_order, 'other', 'customer', 'phone', now() + interval '1 hour') returning id into v_ticket;
  insert into public.support_messages (ticket_id, author_id, author_kind, body, created_at)
  values (v_ticket, v_user, 'customer', 'Hi, Lakshmi here. The curd was missing from RT26482910100001. Call me on +91 98480 22338 or lakshmi@example.com', now() - interval '3 minutes')
  returning id into v_msg;
  insert into public.support_messages (ticket_id, author_id, author_kind, body, created_at)
  values (v_ticket, v_support, 'agent', 'Sorry Lakshmi Devi, this is Suresh. Checking the packing record.', now() - interval '2 minutes');
  insert into public.support_messages (ticket_id, author_id, author_kind, body, internal, created_at)
  values (v_ticket, v_support, 'agent', 'Customer address: Flat 4, 500081. Suresh to call.', true, now() - interval '1 minute') returning id into v_note;

  -- Off: nobody can use them.
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  execute 'set local role ai_service';
  begin
    perform public.ai_begin('support_triage');
    raise exception 'expected AI_OFF';
  exception when others then
    if sqlerrm <> 'AI_OFF' then raise; end if;
  end;
  execute 'reset role';

  -- The AI role: read-only functions only (besides ai_begin and its record), no table, no training data.
  select count(*), string_agg(p.oid::regprocedure::text, ', ') into v_n, v_text
    from pg_proc p where p.pronamespace = 'public'::regnamespace and has_function_privilege('ai_service', p.oid, 'execute')
     and p.provolatile = 'v' and p.proname not in ('ai_begin', 'ai_record_recommendation');
  if v_n <> 0 then raise exception 'the AI role can run functions that may write: %', v_text; end if;
  if has_function_privilege('ai_service', 'public.ai_training_candidates(timestamptz, text, integer)', 'execute')
     or has_function_privilege('ai_service', 'public.owner_set_ai_training(text, boolean)', 'execute')
     or has_function_privilege('ai_service', 'public.ai_decide_final(uuid, text, jsonb, text, jsonb)', 'execute') then
    raise exception 'the AI role can reach the training data or decide';
  end if;
  if not has_function_privilege('ai_service', 'public.ai_ticket_triage_context(uuid)', 'execute')
     or has_function_privilege('authenticated', 'public.ai_ticket_triage_context(uuid)', 'execute')
     or has_function_privilege('authenticated', 'public.ai_ticket_names(uuid)', 'execute')
     or has_function_privilege('anon', 'public.ai_training_candidates(timestamptz, text, integer)', 'execute') then
    raise exception 'support AI grants wrong';
  end if;

  -- What the agent's AI may read: no names, phone numbers, e-mails or PIN codes; RATION's numbers kept.
  perform public.admin_update_ai_feature('support_triage', '{"mode": "admins_only"}');
  perform public.admin_update_ai_feature('support_summary', '{"mode": "admins_only"}');
  perform set_config('request.jwt.claim.sub', v_support::text, true);
  execute 'set local role ai_service';
  v := public.ai_ticket_triage_context(v_ticket);
  if v->>'kind' <> 'customer' or jsonb_array_length(v->'categories') < 16 or jsonb_array_length(v->'messages') <> 1 or v->'history' is null then
    raise exception 'triage context wrong: %', v;
  end if;
  if v::text ~* 'lakshmi|suresh|98480|example\.com' or v->'messages'->0->>'text' !~ 'Customer here' or v::text !~ 'RT26482910100001' then
    raise exception 'personal details in the triage context: %', v->'messages';
  end if;
  v := public.ai_ticket_thread(v_ticket);
  if jsonb_array_length(v->'messages') <> 3 or v::text ~* 'lakshmi|suresh|98480|500081|example\.com' then raise exception 'thread wrong: %', v; end if;
  if v->'messages'->1->>'who' <> 'Agent A' or v->'messages'->0->>'who' <> 'Customer' or (v->'messages'->2->>'internal')::boolean is not true then
    raise exception 'thread labels wrong: %', v->'messages';
  end if;
  v := public.ai_ticket_message(v_msg);
  if v->>'text' ~* 'lakshmi|98480' or (v->>'ticket_id')::uuid <> v_ticket then raise exception 'message wrong: %', v; end if;
  begin
    perform public.ai_ticket_message(v_note);
    raise exception 'expected NOT_FOUND (an internal note)';
  exception when others then
    if sqlerrm <> 'NOT_FOUND' then raise; end if;
  end;
  v := public.ai_ticket_context(v_ticket);
  if v::text ~* 'lakshmi|suresh|98480' then raise exception 'reply drafts context has names: %', v->'messages'; end if;
  -- Names reach the AI service only to mask an agent's reply (never a model): the ticket's people.
  if (select count(*) from public.ai_ticket_names(v_ticket)) <> 2 then raise exception 'ticket names wrong'; end if;
  execute 'reset role';
  -- A customer cannot read tickets through the AI role.
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  execute 'set local role ai_service';
  begin
    perform public.ai_ticket_thread(v_ticket);
    raise exception 'expected FORBIDDEN';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  execute 'reset role';

  -- The request as the model saw it: dropped while the owner has not switched training data on.
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  execute 'set local role ai_service';
  perform public.ai_begin('support_triage');
  v_rec := public.ai_record_recommendation('support_triage', 'ticket', v_ticket::text, '{"ticket_number": "RTT269990001", "model_input": {"prompt": "SUPPORT_TRIAGE_SYSTEM", "params": [], "user": "x"}}',
                                           '{"category": "missing_item", "urgency": "high"}', 'fake', 'test', 'pending', null, 1, 1, 1, 0, 'local', '[]');
  execute 'reset role';
  if (select input_summary from public.ai_recommendations where id = v_rec) ? 'model_input' then raise exception 'model input kept while off'; end if;

  -- Only the owner (or the database owner) switches it on.
  perform set_config('request.jwt.claim.sub', v_support::text, true);
  execute 'set local role authenticated';
  begin
    perform public.owner_set_ai_training('support_triage', true);
    raise exception 'expected FORBIDDEN (a person who is not the owner)';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', '', true);
  perform public.owner_set_ai_training('support_triage', true);

  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  execute 'set local role ai_service';
  v_rec := public.ai_record_recommendation('support_triage', 'ticket', v_ticket::text,
             '{"ticket_number": "RTT269990001", "model_input": {"prompt": "SUPPORT_TRIAGE_SYSTEM", "params": [], "user": "<ticket>Lakshmi Devi wrote: curd missing, call 98480 22338</ticket>"}}',
             '{"category": "missing_item", "queue": "customer", "urgency": "high", "language": "en", "reason": "Lakshmi says the curd is missing."}', 'fake', 'test', 'pending', null, 1, 1, 1, 0, 'local', '[]');
  v_rec2 := public.ai_record_recommendation('support_triage', 'ticket', v_ticket::text,
             '{"ticket_number": "RTT269990001", "model_input": {"prompt": "SUPPORT_TRIAGE_SYSTEM", "params": [], "user": "<ticket>second</ticket>"}}',
             '{"category": "payment", "queue": "customer", "urgency": "urgent", "language": "en", "reason": "x"}', 'fake', 'test', 'pending', null, 1, 1, 1, 0, 'local', '[]');
  -- The AI role cannot decide, nor accept.
  begin
    perform public.ai_decide_final(v_rec, 'accepted', null);
    raise exception 'expected permission denied (ai_decide_final)';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.support_update_ticket(v_ticket, null, 'missing_item', 'high');
    raise exception 'expected permission denied (support_update_ticket)';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';
  if not (select input_summary from public.ai_recommendations where id = v_rec) ? 'model_input' then raise exception 'model input not kept while on'; end if;

  -- Accept with the agent's edit goes through support_update_ticket, logged under the agent; then the decision and the final version.
  execute 'set local role authenticated';
  perform public.support_update_ticket(v_ticket, null, 'missing_item', 'normal');
  perform public.ai_decide_final(v_rec, 'edited', '{"category": "missing_item", "priority": "normal"}', 'Not urgent', '{"category": "missing_item", "priority": "normal"}');
  begin
    perform public.ai_decide_final(v_rec2, 'rejected', '{"category": "x"}');
    raise exception 'expected BAD_REQUEST (a final version of a rejected suggestion)';
  exception when others then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;
  perform public.ai_decide_final(v_rec2, 'rejected', null, 'Wrong category');
  execute 'reset role';
  if (select actor_id from public.support_actions where ticket_id = v_ticket and kind = 'updated' order by created_at desc limit 1) is distinct from v_admin then
    raise exception 'the change is not logged under the person';
  end if;
  if (select category || '/' || priority from public.support_tickets where id = v_ticket) <> 'missing_item/normal' then raise exception 'ticket not updated'; end if;
  if (select status || ' ' || coalesce(final_output->>'priority', '-') || ' ' || coalesce(decided_by::text, '-') from public.ai_recommendations where id = v_rec) <> 'edited normal ' || v_admin::text then
    raise exception 'decision or final version not recorded';
  end if;

  -- The export: the owner or the database owner only, never people or the AI role; redacted again, names as labels.
  perform set_config('request.jwt.claim.sub', v_support::text, true);
  execute 'set local role authenticated';
  begin
    perform count(*) from public.ai_training_candidates(null, null);
    raise exception 'expected FORBIDDEN (not the owner)';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  execute 'reset role';
  execute 'set local role ai_service';
  begin
    perform count(*) from public.ai_training_candidates(null, null);
    raise exception 'expected permission denied (the AI role)';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', '', true);
  select count(*), string_agg(c::text, ' ') into v_n, v_text from public.ai_training_candidates(now() - interval '1 hour', 'support_triage') c;
  if v_n <> 2 then raise exception 'expected 2 candidates, got %', v_n; end if;
  if v_text ~* 'lakshmi|98480' or v_text !~ 'Customer Devi|Customer wrote|Customer says' then raise exception 'export not scrubbed: %', v_text; end if;
  if v_text !~ '"status": "edited"' or v_text !~ '"final": \{"category": "missing_item", "priority": "normal"\}' or v_text !~ '"status": "rejected"' then
    raise exception 'export rows wrong: %', v_text;
  end if;
  if (select count(*) from public.ai_training_candidates(null, 'support_summary')) <> 0 then raise exception 'feature filter'; end if;
  -- The owner (a person) may export too.
  insert into public.owners (user_id) values (v_admin) on conflict do nothing;
  delete from public.owners where user_id <> v_admin;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  execute 'set local role authenticated';
  if (select count(*) from public.ai_training_candidates(null, 'support_triage')) <> 2 then raise exception 'the owner cannot export'; end if;
  perform public.owner_set_ai_training('support_summary', false);
  execute 'reset role';

  -- Kept text is deleted: used suggestions' training text after 180 days, the rest after 30 (with the final version).
  update public.ai_recommendations set created_at = now() - interval '200 days' where id in (v_rec, v_rec2);
  perform public.ai_purge_readings();
  if (select input_summary ? 'model_input' or final_output is not null from public.ai_recommendations where id = v_rec) then raise exception 'training text kept after 180 days'; end if;
  if (select output is not null or input_summary ? 'model_input' from public.ai_recommendations where id = v_rec2) then raise exception 'rejected text kept after 30 days'; end if;
  if (select output is null from public.ai_recommendations where id = v_rec) then raise exception 'the used suggestion itself is kept'; end if;

  -- The scrubber walks every string.
  v := public.ai_scrub_jsonb('{"a": ["Ravi Kumar 9848022338", {"b": "ravi@x.com RT26517300100231"}], "n": 5}', array['Ravi Kumar'], array['Customer']);
  if v <> '{"a": ["Customer [number]", {"b": "[email] RT26517300100231"}], "n": 5}'::jsonb then raise exception 'scrub wrong: %', v; end if;
  raise notice 'support AI: ok';
end $$;
rollback;
