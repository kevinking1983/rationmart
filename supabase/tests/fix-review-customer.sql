-- Runs after the other tests. Fixer "rvcust" (0170, 5 Dec 2026), the review of the customer build,
-- finding 2: a number on several waitlists of the same kind gets one "We're now open" SMS, also when
-- its sign-ups would fall in different batches of 25, and also for a sign-up queued while its SMS was
-- on the way. The app and website findings are tested in scripts/fix-customer.test.mjs.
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
  v_batch jsonb;
  v_ravi jsonb;
  v_n integer;
  i integer;
begin
  if v_admin is null then
    raise exception 'test people missing (run after smoke.sql and the seeds)';
  end if;
  delete from public.open_waitlist;
  delete from public.open_waitlist_tries;
  update public.sms_messages set dlt_template_id = '1107170000000000066' where kind in ('waitlist_open', 'business_open');
  update public.sms_settings set sender_id = 'RATNMT';
  perform set_config('request.jwt.claim.sub', v_admin::text, true);

  -- Ravi joined Kondapur first and Gachibowli last; 30 other numbers joined Kondapur in between, so his
  -- two sign-ups sit more than a batch of 25 apart in the queue. Ravi is also on a business list.
  insert into public.open_waitlist (name, phone, area, source) values ('Ravi', '919876500001', 'Kondapur', 'web');
  if pg_temp.queue_area('Kondapur') <> 1 then raise exception 'queue Ravi'; end if;
  for i in 1..30 loop
    insert into public.open_waitlist (name, phone, area, source) values ('Person ' || i, '91977' || lpad(i::text, 7, '0'), 'Madhapur', 'web');
  end loop;
  update public.open_waitlist set open_message = 'queued', open_queued_at = now() - interval '1 minute' where area = 'Madhapur';
  update public.open_waitlist set open_queued_at = now() - interval '2 minutes' where phone = '919876500001';
  insert into public.open_waitlist (name, phone, area, source) values ('Ravi', '919876500001', 'Gachibowli', 'app');
  if pg_temp.queue_area('Gachibowli') <> 1 then raise exception 'queue Ravi again'; end if;
  insert into public.open_waitlist (name, phone, area, source, for_business) values ('Ravi', '919876500001', 'Kondapur', 'web', true);
  if public.admin_open_waitlist_queue('Kondapur', true) <> 1 then raise exception 'queue Ravi''s business'; end if;

  -- The first batch: 25 numbers, Ravi's entry carrying both his household sign-ups (not his business one).
  v_batch := core.open_waitlist_sms_due('waitlist_open', 25);
  if jsonb_array_length(coalesce(v_batch, '[]')) <> 25 then raise exception 'batch of %', jsonb_array_length(coalesce(v_batch, '[]')); end if;
  v_ravi := (select b from jsonb_array_elements(v_batch) b where b->>'phone' = '919876500001');
  if v_ravi is null or jsonb_array_length(v_ravi->'ids') <> 2 then
    raise exception 'Ravi''s sign-ups were split over batches: %', v_ravi;
  end if;
  if exists (select 1 from jsonb_array_elements(v_ravi->'ids') x join public.open_waitlist w on w.id = (x #>> '{}')::uuid where w.for_business) then
    raise exception 'the business sign-up went with the household text';
  end if;
  -- The second batch: the 6 numbers left, Ravi not again.
  v_batch := core.open_waitlist_sms_due('waitlist_open', 25);
  if jsonb_array_length(coalesce(v_batch, '[]')) <> 6 or exists (select 1 from jsonb_array_elements(v_batch) b where b->>'phone' = '919876500001') then
    raise exception 'second batch: %', v_batch;
  end if;

  -- A sign-up queued while Ravi's SMS was on the way: marked sent with the others, so no second SMS.
  insert into public.open_waitlist (name, phone, area, source) values ('Ravi', '919876500001', 'Kothaguda', 'web');
  if pg_temp.queue_area('Kothaguda') <> 1 then raise exception 'queue Kothaguda'; end if;
  v_n := public.open_waitlist_sms_sent(jsonb_build_array(jsonb_build_object('ids', v_ravi->'ids', 'result', 'sent')));
  if v_n <> 3 or exists (select 1 from public.open_waitlist where phone = '919876500001' and not for_business and open_message <> 'sent') then
    raise exception 'Ravi''s other sign-ups not marked sent (%)', v_n;
  end if;
  if (select open_message from public.open_waitlist where phone = '919876500001' and for_business) <> 'queued' then
    raise exception 'the household SMS marked the business list sent';
  end if;
  update public.open_waitlist set open_tried_at = now() - interval '31 minutes' where not for_business;
  v_batch := core.open_waitlist_sms_due('waitlist_open', 25);
  if exists (select 1 from jsonb_array_elements(coalesce(v_batch, '[]')) b where b->>'phone' = '919876500001') then
    raise exception 'Ravi got the household SMS twice';
  end if;

  -- A failed send: tried again later with all of the number's sign-ups; a sign-up past its three tries
  -- rides along with a newer one (capped, never an error).
  delete from public.open_waitlist where not for_business;
  insert into public.open_waitlist (name, phone, area, source) values ('Sita', '919876500002', 'Kondapur', 'web'), ('Sita', '919876500002', 'Gachibowli', 'web');
  perform pg_temp.queue_area('Kondapur');
  perform pg_temp.queue_area('Gachibowli');
  update public.open_waitlist set open_tries = 10, open_tried_at = now() - interval '2 hours' where phone = '919876500002' and area = 'Kondapur';
  v_batch := core.open_waitlist_sms_due('waitlist_open', 25);
  if jsonb_array_length(coalesce(v_batch, '[]')) <> 1 or jsonb_array_length(v_batch->0->'ids') <> 2 then raise exception 'Sita: %', v_batch; end if;
  if (select max(open_tries) from public.open_waitlist where phone = '919876500002') <> 10 then raise exception 'tries past the cap'; end if;
  perform public.open_waitlist_sms_sent(jsonb_build_array(jsonb_build_object('ids', v_batch->0->'ids', 'result', 'failed: 500')));
  if exists (select 1 from public.open_waitlist where phone = '919876500002' and open_message <> 'queued') then raise exception 'a failed send was marked sent'; end if;

  -- Who may call what (as 0166).
  if has_function_privilege('authenticated', 'core.open_waitlist_sms_due(text, integer)', 'execute')
     or has_function_privilege('service_role', 'core.open_waitlist_sms_due(text, integer)', 'execute')
     or has_function_privilege('anon', 'public.open_waitlist_sms_sent(jsonb)', 'execute')
     or has_function_privilege('authenticated', 'public.open_waitlist_sms_sent(jsonb)', 'execute')
     or not has_function_privilege('service_role', 'public.open_waitlist_sms_sent(jsonb)', 'execute') then
    raise exception 'grants changed';
  end if;
  raise notice 'fix-review-customer: ok';
end $$;
rollback;
