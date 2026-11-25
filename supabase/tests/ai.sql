-- Runs after the other tests. The AI features: their own database role, off by default, budgets
-- and allowances, recommendations decided by people, and personal details kept out of prompts.
\set ON_ERROR_STOP on
-- A second customer (the earlier tests may not have made one).
insert into auth.users (phone) select '919999900071' where not exists (select 1 from auth.users where phone = '919999900071');
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_support uuid := (select id from public.profiles where phone = '919999900096');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_other uuid := (select id from public.profiles where phone = '919999900071');
  v_store uuid := (select id from public.stores where code = 'RC01');
  v_order uuid := (select id from public.orders where user_id = (select id from public.profiles where phone = '919999900001') order by created_at desc limit 1);
  v_po uuid := (select id from public.purchase_orders order by created_at desc limit 1);
  v_ticket uuid;
  v_rec uuid;
  v jsonb;
begin
  if (select count(*) from public.ai_features where mode <> 'off') <> 0 or (select count(*) from public.ai_features) < 4 then
    raise exception 'AI features must start off';
  end if;
  if public.ai_feature_modes()->>'ask_data' <> 'off' then raise exception 'feature modes wrong'; end if;
  -- Nothing runs through PUBLIC: each role has only the functions granted to it (0050).
  if exists (select 1 from pg_proc p where p.pronamespace in ('public'::regnamespace, 'core'::regnamespace) and has_function_privilege('public', p.oid, 'execute')) then
    raise exception 'functions anyone may run: %', (select string_agg(p.oid::regprocedure::text, ', ') from pg_proc p
                                                     where p.pronamespace in ('public'::regnamespace, 'core'::regnamespace) and has_function_privilege('public', p.oid, 'execute'));
  end if;

  -- Without the AI role the service refuses to work.
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  begin
    perform public.ai_begin('ask_data');
    raise exception 'expected AI_ROLE_MISSING';
  exception when others then
    if sqlerrm <> 'AI_ROLE_MISSING' then raise; end if;
  end;

  -- Off: nobody can use it, not even an admin.
  execute 'set local role ai_service';
  begin
    perform public.ai_begin('ask_data');
    raise exception 'expected AI_OFF';
  exception when others then
    if sqlerrm <> 'AI_OFF' then raise; end if;
  end;
  execute 'reset role';

  -- Admins only (testing): admins yes, customers no.
  perform public.admin_update_ai_feature('ask_data', '{"mode": "admins_only", "owner": "Ops lead"}');
  perform public.admin_update_ai_feature('list_to_cart', '{"mode": "admins_only"}');
  execute 'set local role ai_service';
  v := public.ai_begin('ask_data');
  if v->>'model' <> 'claude-opus-5-5' then raise exception 'ai_begin wrong: %', v; end if;
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  execute 'set local role ai_service';
  begin
    perform public.ai_begin('list_to_cart');
    raise exception 'expected AI_OFF for a customer';
  exception when others then
    if sqlerrm <> 'AI_OFF' then raise; end if;
  end;
  execute 'reset role';

  -- The AI role can read only what it is given, and write nothing but its recommendations.
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  execute 'set local role ai_service';
  begin
    perform public.staff_cancel_order(v_order, 'x');
    raise exception 'expected permission denied (staff_cancel_order)';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.orders limit 1;
    raise exception 'expected permission denied (orders)';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.inventory set quantity = quantity + 1 where store_id = v_store;
    raise exception 'expected permission denied (inventory)';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.ai_features set mode = 'on';
    raise exception 'expected permission denied (ai_features)';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.admin_update_ai_feature('ask_data', '{"mode": "on"}');
    raise exception 'expected permission denied (admin_update_ai_feature)';
  exception when insufficient_privilege then null;
  end;
  -- nor any function made after the AI role (nothing runs through PUBLIC)
  begin
    perform public.admin_replace_default_list('ten_min', 'active', 'x', null, null, null);
    raise exception 'expected permission denied (admin_replace_default_list)';
  exception when insufficient_privilege then null;
  end;
  -- reports it may read
  v := public.admin_control_room();
  if v is null then raise exception 'control room not readable by the AI role'; end if;
  v_rec := public.ai_record_recommendation('ask_data', 'question', null, '{"question": "How are we doing?"}', '{"answer": "Fine"}',
                                           'claude-opus-5-5', 'ai-assist 1', 'pending', null, 1200, 1000, 200, 0.02);
  execute 'reset role';

  -- People cannot forge recommendations directly.
  execute 'set local role authenticated';
  begin
    perform public.ai_record_recommendation('ask_data', null, null, null, '{}', null, null);
    raise exception 'expected permission denied (ai_record_recommendation)';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';

  -- The pre-request hook switches a request with the AI header to the AI role.
  perform set_config('request.headers', '{"x-ration-service": "ai"}', true);
  execute 'set local role authenticated';
  perform public.ration_pre_request();
  if public.ai_service_role() <> 'ai_service' then raise exception 'pre-request did not switch to ai_service'; end if;
  execute 'reset role';
  perform set_config('request.headers', '{}', true);
  execute 'set local role authenticated';
  perform public.ration_pre_request();
  if public.ai_service_role() <> 'authenticated' then raise exception 'pre-request switched without the header'; end if;
  execute 'reset role';

  -- A person decides: once, and only the one who asked or an admin.
  perform set_config('request.jwt.claim.sub', v_other::text, true);
  begin
    perform public.ai_decide(v_rec, 'accepted');
    raise exception 'expected INVALID_TRANSITION for someone else';
  exception when others then
    if sqlerrm <> 'INVALID_TRANSITION' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.ai_decide(v_rec, 'edited', 'Rounded the figure');
  if (select status || ':' || decided_by::text from public.ai_recommendations where id = v_rec) <> 'edited:' || v_admin then
    raise exception 'decision not recorded';
  end if;
  begin
    perform public.ai_decide(v_rec, 'rejected');
    raise exception 'expected INVALID_TRANSITION twice';
  exception when others then
    if sqlerrm <> 'INVALID_TRANSITION' then raise; end if;
  end;
  if (select edited from public.admin_ai_feature_stats(30) where feature = 'ask_data') <> 1 then raise exception 'stats wrong'; end if;

  -- Budget: once the month's spend reaches it, the feature stops.
  perform public.admin_update_ai_feature('ask_data', '{"monthly_budget_usd": 0.01}');
  execute 'set local role ai_service';
  begin
    perform public.ai_begin('ask_data');
    raise exception 'expected AI_BUDGET_REACHED';
  exception when others then
    if sqlerrm <> 'AI_BUDGET_REACHED' then raise; end if;
  end;
  execute 'reset role';

  -- Personal details never reach a prompt.
  if public.ai_redact('Call me on +91 98480 22338 or mail a.b@example.com, pin 500081') <> 'Call me on [number] or mail [email], pin [pin]' then
    raise exception 'redaction wrong: %', public.ai_redact('Call me on +91 98480 22338 or mail a.b@example.com, pin 500081');
  end if;
  insert into public.support_tickets (ticket_number, user_id, order_id, category, first_response_due)
  values ('TEST-AI-0001', v_user, v_order, 'missing_item', now() + interval '1 hour') returning id into v_ticket;
  insert into public.support_messages (ticket_id, author_id, author_kind, body) values
    (v_ticket, v_user, 'customer', 'Milk was missing. My number is 9848022338.');
  insert into public.support_messages (ticket_id, author_id, author_kind, body, internal) values
    (v_ticket, v_support, 'agent', 'Internal: customer is a regular', true);
  perform set_config('request.jwt.claim.sub', v_support::text, true);
  execute 'set local role ai_service';
  v := public.ai_ticket_context(v_ticket);
  execute 'reset role';
  if v::text like '%9848022338%' or v::text like '%Internal%' or jsonb_array_length(v->'messages') <> 1 or v->'order'->>'order_number' is null
     or v->'playbook'->>'steps' is null then
    raise exception 'ticket context wrong: %', v;
  end if;
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  execute 'set local role ai_service';
  begin
    perform public.ai_ticket_context(v_ticket);
    raise exception 'expected FORBIDDEN for a customer';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  v := public.ai_catalog_candidates(v_store, array['toor dal', 'zzzz-nothing']);
  if jsonb_array_length(v) <> 2 or jsonb_array_length(v->0->'candidates') < 1 or jsonb_array_length(v->1->'candidates') <> 0 then
    raise exception 'catalogue candidates wrong: %', v;
  end if;
  begin
    perform public.ai_po_context(v_po);
    raise exception 'expected FORBIDDEN for the bill reader as a customer';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  execute 'set local role ai_service';
  v := public.ai_po_context(v_po);
  execute 'reset role';
  if v_po is not null and jsonb_array_length(v->'lines') < 1 then raise exception 'purchase order context wrong: %', v; end if;

  -- Routes: each feature tries providers in order; the register edits them and refuses nonsense.
  -- The current AI plan (0097): local only.
  if (select route from public.ai_features where key = 'bill_reader') <> '{local}' or (select route from public.ai_features where key = 'ask_data') <> '{local}' then
    raise exception 'default routes wrong';
  end if;
  perform public.admin_update_ai_feature('ask_data', '{"route": ["gemini", "local"], "local_model": "qwen3:4b", "monthly_budget_usd": 10}');
  if (select route::text || local_model from public.ai_features where key = 'ask_data') <> '{gemini,local}qwen3:4b' then raise exception 'route not saved'; end if;
  begin
    perform public.admin_update_ai_feature('ask_data', '{"route": ["gemini", "gemini"]}');
    raise exception 'expected BAD_REQUEST for a repeated provider';
  exception when others then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;
  begin
    perform public.admin_update_ai_feature('ask_data', '{"route": ["openai"]}');
    raise exception 'expected BAD_REQUEST for an unknown provider';
  exception when others then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;
  execute 'set local role ai_service';
  v := public.ai_begin('ask_data');
  if v->'route' <> '["gemini", "local"]'::jsonb or v->>'local_model' <> 'qwen3:4b' or v->>'gemini_model' is null then raise exception 'ai_begin route wrong: %', v; end if;
  v_rec := public.ai_record_recommendation('ask_data', 'question', null, '{"question": "Stock?", "characters": 6}', '{"answer": "Fine"}',
                                           'gemma3:4b', 'ai-assist 2', 'pending', null, 900, 500, 100, 0, 'local', '[{"provider": "gemini", "error": "not set up"}]');
  execute 'reset role';
  if (select provider || jsonb_array_length(attempts) from public.ai_recommendations where id = v_rec) <> 'local1' then raise exception 'provider not recorded'; end if;
  if not ((select by_provider from public.admin_ai_feature_stats(30) where feature = 'ask_data') ? 'local') then raise exception 'stats by provider missing'; end if;

  -- Readings not accepted keep their text for 30 days only; accepted ones stay.
  update public.ai_recommendations set created_at = now() - interval '31 days' where id = v_rec;
  perform public.purge_housekeeping();
  if (select output is null and text_deleted_at is not null and input_summary = '{"characters": 6}'::jsonb from public.ai_recommendations where id = v_rec) is not true then
    raise exception 'old reading not purged: %', (select to_jsonb(r) from public.ai_recommendations r where id = v_rec);
  end if;
  update public.ai_recommendations set created_at = now() - interval '31 days' where status = 'edited';
  perform public.ai_purge_readings();
  if exists (select 1 from public.ai_recommendations where status = 'edited' and output is null) then raise exception 'decided reading purged'; end if;

  -- Supplier bill photos are kept with the purchase order and the goods-received entry.
  if v_po is not null then
    begin
      perform public.admin_add_bill_photo(v_po, 'po/someone-else/x.jpg');
      raise exception 'expected BAD_REQUEST for a path outside the order';
    exception when others then
      if sqlerrm <> 'BAD_REQUEST' then raise; end if;
    end;
    perform public.admin_add_bill_photo(v_po, 'po/' || v_po || '/bill-1.jpg');
    insert into public.purchase_receipts (purchase_order_id, received_by, lines) values (v_po, v_admin, '[]');
    if (select receipt_id from public.purchase_bill_photos where path = 'po/' || v_po || '/bill-1.jpg') is null then raise exception 'bill photo not linked to the receipt'; end if;
  end if;

  -- Back to off
  update public.ai_features set mode = 'off';
  perform set_config('request.jwt.claim.sub', '', true);
  raise notice 'ai OK';
end $$;
