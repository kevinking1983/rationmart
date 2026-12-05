-- Runs after the other tests. The customer build's fixes (0166, 5 Dec 2026):
-- A. R36: "We're now open" can be sent: its SMS texts exist (no DLT template ID yet, so nothing goes);
--    once the texts are ready the queued numbers go in batches, one SMS per number and list kind, marked
--    sent when MSG91 took them, tried again after a failure (three tries), "not ready" not counted; the
--    timed job and the report are for the database and notify-order only.
-- B. R37: a logged-in area sign-up the push did not reach goes back to waiting, and a later press tries again.
-- C. R38: one list per area however it is typed (spaces, punctuation, capitals).
-- D. R42: "Similar items" and cart replacements: a veg item's replacements are veg (store and default list).
-- Everything here is rolled back.
\set ON_ERROR_STOP on
begin;
-- waitlist build (0175, point 132): the household list is told by location when a store opens, no longer
-- queued by area name; these SMS checks queue it as the rule would (pg_temp.queue_area).
create function pg_temp.queue_area(p_area text) returns integer language sql as $q$
  with q as (update public.open_waitlist set open_message = 'queued', open_queued_at = now()
              where area_key = core.open_waitlist_area_key(p_area) and not for_business and open_message is null returning 1)
  select count(*)::integer from q;
$q$;
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_customer uuid := (select id from public.profiles where phone = '919999900001');
  v_store uuid;
  v_cat uuid;
  v_veg uuid;
  v_veg2 uuid;
  v_nonveg uuid;
  v_unknown uuid;
  v_ids uuid[];
  v_a uuid;
  v_batch jsonb;
  v_r jsonb;
  v_n integer;
  v_fn text;
begin
  if v_admin is null or v_customer is null then
    raise exception 'test people missing (run after smoke.sql and the seeds)';
  end if;
  delete from public.open_waitlist;
  delete from public.open_waitlist_tries;
  update public.opening_soon_settings set is_on = false, planned_areas = '{}';

  -- A. R36 ---------------------------------------------------------------------------------------
  if (select count(*) from public.sms_messages where kind in ('waitlist_open', 'business_open') and dlt_template_id is null
        and cardinality(variables) = 0 and core.sms_text_problem(body, 0) is null) <> 2 then
    raise exception 'the two "We''re now open" SMS texts are missing or not in DLT''s format';
  end if;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  if not exists (select 1 from jsonb_array_elements(public.admin_sms_messages()->'messages') m where m->>'kind' = 'waitlist_open') then
    raise exception 'the Console''s SMS list does not show "We''re now open"';
  end if;
  -- Ravi on two household lists, Sita on one, Anil on a business list; all queued by an admin.
  insert into public.open_waitlist (name, phone, area, source) values
    ('Ravi', '919876500001', 'Kondapur', 'web'), ('Ravi', '919876500001', 'Gachibowli', 'app'), ('Sita', '919876500002', 'Kondapur', 'web');
  insert into public.open_waitlist (name, phone, area, source, for_business) values ('Anil', '919876500003', 'Kondapur', 'web', true);
  if pg_temp.queue_area('Kondapur') <> 2 or pg_temp.queue_area('Gachibowli') <> 1
     or public.admin_open_waitlist_queue('Kondapur', true) <> 1 then
    raise exception 'queueing failed';
  end if;
  -- Not ready (no template ID, no sender ID): nothing claimed; the job claims nothing without notify-order either.
  if core.open_waitlist_sms_due('waitlist_open', 25) is not null then raise exception 'sent without a DLT template ID'; end if;
  if public.run_open_waitlist_sms() <> 0 or exists (select 1 from public.open_waitlist where open_tries > 0) then
    raise exception 'the job claimed numbers it cannot send';
  end if;
  update public.sms_messages set dlt_template_id = '1107170000000000066' where kind = 'waitlist_open';
  if core.open_waitlist_sms_due('waitlist_open', 25) is not null then raise exception 'sent without a sender ID'; end if;
  update public.sms_settings set sender_id = 'RATNMT';
  -- Ready: one SMS for Ravi (both his lists), one for Sita; the business list waits for its own text.
  v_batch := core.open_waitlist_sms_due('waitlist_open', 25);
  if jsonb_array_length(coalesce(v_batch, '[]')) <> 2
     or (select jsonb_array_length(b->'ids') from jsonb_array_elements(v_batch) b where b->>'phone' = '919876500001') <> 2
     or exists (select 1 from jsonb_array_elements(v_batch) b where b->>'kind' <> 'waitlist_open') then
    raise exception 'batch: %', v_batch;
  end if;
  if core.open_waitlist_sms_due('business_open', 25) is not null then raise exception 'the business list went with the household text'; end if;
  if (select count(*) from public.open_waitlist where open_tries = 1 and open_tried_at is not null and not for_business) <> 3 then
    raise exception 'the numbers sent were not marked tried';
  end if;
  if core.open_waitlist_sms_due('waitlist_open', 25) is not null then raise exception 'sent again at once'; end if;
  -- Ravi's went; Sita's failed (tried again later); then MSG91 was not ready for Sita (the try given back).
  v_n := public.open_waitlist_sms_sent(jsonb_build_array(
    jsonb_build_object('ids', (select b->'ids' from jsonb_array_elements(v_batch) b where b->>'phone' = '919876500001'), 'result', 'sent'),
    jsonb_build_object('ids', (select b->'ids' from jsonb_array_elements(v_batch) b where b->>'phone' = '919876500002'), 'result', 'failed: 500')));
  if v_n <> 2 or (select count(*) from public.open_waitlist where phone = '919876500001' and open_message = 'sent' and open_sent_at is not null) <> 2 then
    raise exception 'sent not recorded (%)', v_n;
  end if;
  if (select open_message from public.open_waitlist where phone = '919876500002') <> 'queued' then raise exception 'a failed send was marked sent'; end if;
  update public.open_waitlist set open_tried_at = now() - interval '31 minutes' where phone = '919876500002';
  v_batch := core.open_waitlist_sms_due('waitlist_open', 25);
  if jsonb_array_length(coalesce(v_batch, '[]')) <> 1 or v_batch->0->>'phone' <> '919876500002' then raise exception 'no second try: %', v_batch; end if;
  perform public.open_waitlist_sms_sent(jsonb_build_array(jsonb_build_object('ids', v_batch->0->'ids', 'result', 'not ready: SMS sending is off')));
  if (select open_tries from public.open_waitlist where phone = '919876500002') <> 1 then raise exception '"not ready" counted as a try'; end if;
  -- Three tries at most.
  update public.open_waitlist set open_tries = 3, open_tried_at = now() - interval '2 hours' where phone = '919876500002';
  if core.open_waitlist_sms_due('waitlist_open', 25) is not null then raise exception 'a fourth try'; end if;
  -- The nightly purge deletes what was sent (0139).
  perform public.purge_open_waitlist();
  if exists (select 1 from public.open_waitlist where phone = '919876500001') then raise exception 'sent sign-ups kept'; end if;
  -- Who may call what.
  foreach v_fn in array array['public.run_open_waitlist_sms()', 'public.open_waitlist_sms_sent(jsonb)', 'public.schedule_waitlist_sms_job()',
                               'core.open_waitlist_sms_due(text, integer)', 'public.area_waitlist_not_reached(uuid, uuid)'] loop
    if has_function_privilege('anon', v_fn, 'execute') or has_function_privilege('authenticated', v_fn, 'execute') then
      raise exception '% is open to the apps', v_fn;
    end if;
  end loop;
  if not has_function_privilege('service_role', 'public.open_waitlist_sms_sent(jsonb)', 'execute')
     or not has_function_privilege('service_role', 'public.area_waitlist_not_reached(uuid, uuid)', 'execute') then
    raise exception 'notify-order cannot report back';
  end if;

  -- B. R37 ---------------------------------------------------------------------------------------
  insert into public.stores (name, code, address, lat, lng, service_radius_m) values ('Fixcust far', 'FXCUST', 'F', 47.5, 9.7, 2000) returning id into v_store;
  delete from public.area_waitlist where user_id = v_customer;
  insert into public.area_waitlist (user_id, lat, lng, area) values (v_customer, 47.501, 9.701, 'Fixcust place') returning id into v_a;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  if public.admin_notify_area_waitlist(v_store) <> 1 then raise exception 'the sign-up was not sent'; end if;
  -- The push reached no phone (a website user): back to waiting, shown waiting, and a later press tries again.
  if public.area_waitlist_not_reached(v_a, gen_random_uuid()) <> 0 then raise exception 'put back for another store'; end if;
  v_n := public.area_waitlist_not_reached(v_a, v_store);
  if v_n <> 1 or exists (select 1 from public.area_waitlist where id = v_a and (notified_at is not null or notified_store_id is not null)) then
    raise exception 'a sign-up the push did not reach stayed "told"';
  end if;
  if (select (s->>'waiting')::int from jsonb_array_elements(public.admin_area_waitlist()->'stores') s where s->>'id' = v_store::text) <> 1 then
    raise exception 'the Console does not show it waiting';
  end if;
  if public.admin_notify_area_waitlist(v_store) <> 1 then raise exception 'a later press did not try again'; end if;
  if public.admin_notify_area_waitlist(v_store) <> 0 then raise exception 'told twice'; end if;

  -- C. R38 ---------------------------------------------------------------------------------------
  if core.open_waitlist_area_key('  Kukat pally. ') <> core.open_waitlist_area_key('KUKATPALLY')
     or core.open_waitlist_area_key('Kukat-Pally') <> 'kukatpally' then
    raise exception 'area key: %', core.open_waitlist_area_key('  Kukat pally. ');
  end if;
  if core.open_waitlist_area_key('Kondapur') = core.open_waitlist_area_key('Gachibowli') then raise exception 'two areas made one'; end if;
  v_r := public.waitlist_join_open('Meena', '9876500011', 'Kukatpally', null, null, null, 'web', 'device-fixcust-1', null, true, false, null, null);
  if v_r->>'status' <> 'joined' then raise exception 'join: %', v_r; end if;
  v_r := public.waitlist_join_open('Meena', '9876500011', 'kukat pally.', 48.0, 11.0, null, 'app', 'device-fixcust-1', null, true, false, null, null);
  if v_r->>'status' <> 'already' then raise exception 'the same area typed another way made a second list: %', v_r; end if;
  v_r := public.waitlist_join_open('Ramu', '9876500012', 'KUKAT-PALLY', null, null, null, 'web', 'device-fixcust-2', null, true, false, null, null);
  if pg_temp.queue_area('Kukatpally') <> 2 then raise exception '"Queue" left out a sign-up typed another way'; end if;
  if (select count(*) from jsonb_array_elements(public.admin_open_waitlist()->'areas') a where lower(a->>'area') like 'kukat%') <> 1 then
    raise exception 'the Console shows the area twice';
  end if;

  -- D. R42 ---------------------------------------------------------------------------------------
  insert into public.stores (name, code, address, lat, lng, service_radius_m) values ('Fixcust veg', 'FXVEG', 'V', 46.5, 8.7, 2000) returning id into v_store;
  insert into public.categories (name, slug) values ('Fixcust pickles', 'fixcust-pickles') returning id into v_cat;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, is_veg, images) values
    (v_cat, 'Fixcust mango pickle', 'fixcust-mango', '300 g', 20000, 15000, true, array['https://img.test/fx1.jpg']) returning id into v_veg;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, is_veg, images) values
    (v_cat, 'Fixcust lime pickle', 'fixcust-lime', '300 g', 20000, 14000, true, array['https://img.test/fx2.jpg']) returning id into v_veg2;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, is_veg, images) values
    (v_cat, 'Fixcust chicken pickle', 'fixcust-chicken', '300 g', 20000, 15000, false, array['https://img.test/fx3.jpg']) returning id into v_nonveg;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, is_veg, images) values
    (v_cat, 'Fixcust mixed pickle', 'fixcust-mixed', '300 g', 20000, 15000, null, array['https://img.test/fx4.jpg']) returning id into v_unknown;
  insert into public.inventory (store_id, product_id, quantity, listed)
  select v_store, x, 20, true from unnest(array[v_veg, v_veg2, v_nonveg, v_unknown]) x;
  v_ids := array(select public.similar_products(v_store, v_veg, 12));
  if v_ids is distinct from array[v_veg2] then raise exception 'a veg item''s similar items: % (only the veg lime pickle)', v_ids; end if;
  -- A non-veg item (or one not marked) is matched as before.
  v_ids := array(select public.similar_products(v_store, v_nonveg, 12));
  if not (v_ids @> array[v_veg, v_veg2, v_unknown]) then raise exception 'a non-veg item''s similar items: %', v_ids; end if;
  -- The default list (before a location) the same.
  delete from public.default_list_items where section = 'dark_store';
  insert into public.default_list_items (section, slot, product_id, listed)
  select 'dark_store', 'active', x, true from unnest(array[v_veg, v_veg2, v_nonveg, v_unknown]) x;
  v_ids := array(select public.default_list_similar('dark_store', v_veg, 12));
  if v_ids is distinct from array[v_veg2] then raise exception 'the default list''s similar items for a veg item: %', v_ids; end if;
  v_ids := array(select public.default_list_similar('dark_store', v_unknown, 12));
  if not (v_ids @> array[v_veg, v_veg2, v_nonveg]) then raise exception 'an unmarked item''s similar items: %', v_ids; end if;
end $$;
rollback;
