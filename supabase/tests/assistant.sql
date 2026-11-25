-- Runs after ai.sql. The shopping assistant (0053): its AI features start off and have allowances
-- and a per-minute limit; the AI role matches words to the location's real products and can write
-- nothing else; the customer's own pairings are saved only by the customer and can be seen and removed.
\set ON_ERROR_STOP on
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_store uuid := (select id from public.stores where code = 'RC01');
  v_tomato uuid;
  v_onion uuid;
  v_potato uuid;
  v jsonb;
  n integer;
begin
  -- Three new features, off, with their own daily allowances; the earlier ones keep the standard 30.
  if (select count(*) from public.ai_features where key in ('voice_order', 'photo_search', 'smart_search') and mode = 'off') <> 3 then
    raise exception 'assistant features missing or not off';
  end if;
  if (select daily_allowance from public.ai_features where key = 'voice_order') <> 120 or (select daily_allowance from public.ai_features where key = 'ask_data') is not null then
    raise exception 'daily allowances wrong';
  end if;
  -- Local only (0097): photo search reads photos on the local model (gemma3:4b) once OLLAMA_IMAGES is on.
  if (select route::text || local_model from public.ai_features where key = 'photo_search') <> '{local}gemma3:4b' then raise exception 'photo search: local only, on a model that reads photos'; end if;

  select i.product_id into v_tomato from public.inventory i join public.products p on p.id = i.product_id
   where i.store_id = v_store and p.name = 'Tomato' and p.orderable and public.available(i) > 0 limit 1;
  select i.product_id into v_onion from public.inventory i join public.products p on p.id = i.product_id
   where i.store_id = v_store and p.name = 'Onion' and p.orderable and public.available(i) > 0 limit 1;
  select i.product_id into v_potato from public.inventory i join public.products p on p.id = i.product_id
   where i.store_id = v_store and p.name = 'Potato' and p.orderable and public.available(i) > 0 limit 1;
  if v_tomato is null or v_onion is null or v_potato is null then raise exception 'seed has no tomato, onion or potato at RC01'; end if;

  -- Matching: only the AI role runs it; real products with price, stock, pack amount and the customer's usual.
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  execute 'set local role authenticated';
  begin
    perform public.ai_store_candidates(v_store, array['potato']);
    raise exception 'expected permission denied (ai_store_candidates for a customer)';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';
  execute 'set local role ai_service';
  v := public.ai_store_candidates(v_store, array['potato', 'zzzz-nothing', 'tomato'], 3);
  if jsonb_array_length(v) <> 3 or jsonb_array_length(v->0->'candidates') <> 3 or jsonb_array_length(v->1->'candidates') <> 0
     or v->0->'candidates'->0->>'name' <> 'Potato' or (v->0->'candidates'->0->>'price')::bigint <= 0
     or v->0->'candidates'->0->>'amount' is null or v->0->'candidates'->0->>'base' <> 'g'
     or v->0->'candidates'->0->>'available' <> 'true' or v->0->'candidates'->0 ? 'usual' is not true then
    raise exception 'store candidates wrong: %', v;
  end if;
  -- Filters: a price limit and vegetarian only.
  v := public.ai_store_candidates(v_store, array['tomato'], 10, 4000, true);
  if exists (select 1 from jsonb_array_elements(v->0->'candidates') c where (c->>'price')::bigint > 4000 or c->>'is_veg' = 'false') then
    raise exception 'price or veg filter ignored: %', v;
  end if;
  -- The AI role still cannot save a pairing or touch a cart.
  begin
    perform public.customer_set_pairing(v_tomato, v_onion);
    raise exception 'expected permission denied (customer_set_pairing for the AI role)';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.customer_pairings (user_id, product_id, suggest_id) values (v_user, v_tomato, v_onion);
    raise exception 'expected permission denied (customer_pairings for the AI role)';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';
  -- Without a person behind the request, nothing.
  perform set_config('request.jwt.claim.sub', '', true);
  execute 'set local role ai_service';
  begin
    perform public.ai_store_candidates(v_store, array['potato']);
    raise exception 'expected UNAUTHENTICATED';
  exception when others then
    if sqlerrm <> 'UNAUTHENTICATED' then raise; end if;
  end;
  execute 'reset role';

  -- Allowances: 12 a minute, then the feature's daily allowance.
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.admin_update_ai_feature('voice_order', '{"mode": "on"}');
  begin
    perform public.admin_update_ai_feature('voice_order', '{"daily_allowance": "0"}');
    raise exception 'expected BAD_REQUEST for a zero allowance';
  exception when others then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;
  perform public.admin_update_ai_feature('voice_order', '{"daily_allowance": 15}');
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  insert into public.ai_recommendations (feature, subject_type, subject_id, requested_by, output, status, provider)
  select 'voice_order', 'cart', v_store::text, v_user, '{}'::jsonb, 'pending', 'local' from generate_series(1, 12);
  execute 'set local role ai_service';
  begin
    perform public.ai_begin('voice_order');
    raise exception 'expected AI_TOO_FAST';
  exception when others then
    if sqlerrm <> 'AI_TOO_FAST' then raise; end if;
  end;
  execute 'reset role';
  update public.ai_recommendations set created_at = now() - interval '2 hours' where feature = 'voice_order' and requested_by = v_user;
  execute 'set local role ai_service';
  v := public.ai_begin('voice_order');
  if v->>'mode' <> 'on' then raise exception 'ai_begin wrong: %', v; end if;
  execute 'reset role';
  insert into public.ai_recommendations (feature, subject_type, subject_id, requested_by, output, status, provider, created_at)
  select 'voice_order', 'cart', v_store::text, v_user, '{}'::jsonb, 'pending', 'local', now() - interval '2 hours' from generate_series(1, 3);
  execute 'set local role ai_service';
  begin
    perform public.ai_begin('voice_order');
    raise exception 'expected AI_LIMIT_REACHED at 15 a day';
  exception when others then
    if sqlerrm <> 'AI_LIMIT_REACHED' then raise; end if;
  end;
  execute 'reset role';
  -- The customer decides on a suggestion (accepting it in the app records it).
  perform public.ai_decide((select id from public.ai_recommendations where feature = 'voice_order' and requested_by = v_user limit 1), 'accepted');

  -- Pairings: the customer saves one ("suggest onions when I add tomatoes"); it comes first.
  execute 'set local role authenticated';
  begin
    insert into public.customer_pairings (user_id, product_id, suggest_id) values (v_user, v_tomato, v_onion);
    raise exception 'expected permission denied (customers save pairings through the function)';
  exception when insufficient_privilege then null;
  end;
  perform public.customer_set_pairing(v_tomato, v_onion);
  perform public.customer_set_pairing(v_tomato, v_onion);  -- twice is fine
  begin
    perform public.customer_set_pairing(v_tomato, v_tomato);
    raise exception 'expected BAD_REQUEST pairing an item with itself';
  exception when others then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;
  if (select count(*) from public.customer_pairings) <> 1 then raise exception 'customer sees pairings other than their own, or none'; end if;
  select count(*) into n from public.assistant_related(v_store, array[v_tomato], 3) r where r.product_id = v_onion and r.kind = 'mine' and r.for_product_id = v_tomato;
  if n <> 1 then raise exception 'own pairing not offered: %', (select jsonb_agg(r) from public.assistant_related(v_store, array[v_tomato], 3) r); end if;
  -- Nothing already in the request is offered back.
  if exists (select 1 from public.assistant_related(v_store, array[v_tomato, v_onion], 3) r where r.product_id in (v_tomato, v_onion)) then
    raise exception 'offered an item that was just added';
  end if;
  v := public.customer_memory();
  if jsonb_array_length(v->'pairings') <> 1 or v->'pairings'->0->>'suggest_name' <> 'Onion' or v->'pairings'->0->>'name' <> 'Tomato' then
    raise exception 'memory does not show the pairing: %', v->'pairings';
  end if;
  execute 'reset role';

  -- Items the team linked as going together are offered too, after the customer's own.
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.admin_link_products(v_tomato, v_potato, 'complement');
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  if (select string_agg(r.kind, ',' order by r.kind) from public.assistant_related(v_store, array[v_tomato], 3) r) <> 'goes_with,mine' then
    raise exception 'related items wrong: %', (select jsonb_agg(r) from public.assistant_related(v_store, array[v_tomato], 3) r);
  end if;

  -- Removing one, and forgetting all preferences, deletes pairings.
  execute 'set local role authenticated';
  perform public.customer_set_pairing(v_tomato, v_onion, false);
  if exists (select 1 from public.customer_pairings) then raise exception 'pairing not removed'; end if;
  perform public.customer_set_pairing(v_tomato, v_onion);
  perform public.customer_forget_preferences();
  if exists (select 1 from public.customer_pairings) then raise exception 'forget did not delete pairings'; end if;
  execute 'reset role';

  -- Back to off
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.admin_link_products(v_tomato, v_potato, 'complement', true);
  update public.ai_features set mode = 'off';
  perform set_config('request.jwt.claim.sub', '', true);
  raise notice 'shopping assistant OK';
end $$;

-- Event guests (anonymous accounts that signed up with the event code, 0051) can use the
-- assistant like any customer. Rolled back, so the event test later starts with no code.
begin;
do $$
declare
  v_salt text := 'assistant-test-salt';
  v_guest uuid;
  v_store uuid := (select id from public.stores where code = 'RC01');
  v_onion uuid := (select p.id from public.products p join public.inventory i on i.product_id = p.id and i.store_id = (select id from public.stores where code = 'RC01') where p.name = 'Onion' limit 1);
  v_tomato uuid := (select p.id from public.products p join public.inventory i on i.product_id = p.id and i.store_id = (select id from public.stores where code = 'RC01') where p.name = 'Tomato' limit 1);
  v jsonb;
begin
  insert into public.event_codes (code_salt, code_hash, seats) values (v_salt, encode(sha256(convert_to(v_salt || 'GUESTS1', 'UTF8')), 'hex'), 5);
  insert into auth.users (is_anonymous, raw_user_meta_data) values (true, '{"event_code": "GUESTS1", "full_name": "Guest"}') returning id into v_guest;
  update public.ai_features set mode = 'on' where key = 'voice_order';
  perform set_config('request.jwt.claim.sub', v_guest::text, true);
  execute 'set local role ai_service';
  v := public.ai_begin('voice_order');
  v := public.ai_store_candidates(v_store, array['onion'], 2);
  if jsonb_array_length(v->0->'candidates') < 1 then raise exception 'guest gets no candidates'; end if;
  perform public.ai_record_recommendation('voice_order', 'cart', v_store::text, '{"characters": 10}', '{"lines": []}', 'fake', 'ai-assist 3', 'pending', null, 10, 1, 1, 0, 'local', '[]');
  execute 'reset role';
  execute 'set local role authenticated';
  perform public.ai_decide((select id from public.ai_recommendations where requested_by = v_guest), 'accepted');
  perform public.customer_set_pairing(v_tomato, v_onion);
  if jsonb_array_length(public.customer_memory()->'pairings') <> 1 then raise exception 'guest pairing not saved'; end if;
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', '', true);
  raise notice 'shopping assistant for event guests OK';
end $$;
rollback;
