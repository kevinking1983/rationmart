-- 0170 (fixer "rvcust", 5 Dec 2026): the review of the customer build (0166), finding 2. Fixed rules,
-- nothing AI.
--
-- "We're now open" by SMS: a number on several lists of the same kind was merged into one SMS only
-- when its sign-ups fell in the same batch of 25. With more than 25 queued sign-ups between them, the
-- number got the SMS twice (one batch a minute). Now:
--   (a) a batch picks up to 25 numbers (not sign-ups), and claims every queued sign-up of each number
--       for that list kind, so one SMS covers them all; the tries and the 30-minute wait are counted on
--       each sign-up as before;
--   (b) a good send marks sent every queued sign-up of that number and list kind, also one queued while
--       the SMS was on its way (the words name no area, so the one SMS told them all).
-- The batch size and the tries stay as 0166 set them (the customer build's owner question 5).
--
-- Replaced (latest definitions: 0166): core.open_waitlist_sms_due(text, integer),
-- public.open_waitlist_sms_sent(jsonb). Grants as 0166.

-- The next batch of one list kind (p_kind waitlist_open or business_open) to send, marked tried:
-- [{ids: [...], phone, kind}], one entry per number, with all of that number's queued sign-ups of the
-- kind. Null when there is nothing to send or the text is not ready (no DLT template ID or no sender
-- ID: nothing is claimed then).
create or replace function core.open_waitlist_sms_due(p_kind text, p_limit integer default 25)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_batch jsonb;
begin
  if p_kind not in ('waitlist_open', 'business_open')
     or (select sender_id from public.sms_settings where id) is null
     or (select dlt_template_id from public.sms_messages where kind = p_kind) is null then
    return null;
  end if;
  with phones as (
    -- The numbers with a sign-up due (its tries and its wait as 0166), oldest queue first.
    select w.phone from public.open_waitlist w
     where w.open_message = 'queued' and w.for_business = (p_kind = 'business_open')
       and w.open_tries < 3 and (w.open_tried_at is null or w.open_tried_at < now() - interval '30 minutes')
     group by w.phone
     order by min(w.open_queued_at), w.phone
     limit greatest(1, least(coalesce(p_limit, 25), 100))
  ), due as (
    -- rvcust (finding 2): every queued sign-up of those numbers for this kind, whichever batch it would
    -- have fallen in, so the number gets one SMS.
    select w.id from public.open_waitlist w join phones p on p.phone = w.phone
     where w.open_message = 'queued' and w.for_business = (p_kind = 'business_open')
     for update of w skip locked
  ), tried as (
    -- (A sign-up past its three tries can now ride along with a newer one: capped at the column's 10.)
    update public.open_waitlist w set open_tries = least(w.open_tries + 1, 10), open_tried_at = now()
      from due where w.id = due.id
    returning w.id, w.phone
  )
  select jsonb_agg(jsonb_build_object('ids', g.ids, 'phone', g.phone, 'kind', p_kind)) into v_batch
    from (select t.phone, jsonb_agg(t.id order by t.id) as ids from tried t group by t.phone) g;
  return v_batch;
end;
$$;
revoke execute on function core.open_waitlist_sms_due(text, integer) from public, anon, authenticated, service_role;

-- notify-order (service key): what each send did. [{ids: [...], result}] with result "sent", "not
-- ready: ..." (the try is given back) or why it failed (tried again later, three tries at most).
-- Answers how many sign-ups were marked sent.
create or replace function public.open_waitlist_sms_sent(p_results jsonb)
returns integer language plpgsql security definer set search_path = public as $$
declare
  r jsonb;
  v_ids uuid[];
  v_n integer := 0;
  v_k integer;
begin
  for r in select x from jsonb_array_elements(coalesce(p_results, '[]'::jsonb)) x loop
    v_ids := array(select (i #>> '{}')::uuid from jsonb_array_elements(case when jsonb_typeof(r->'ids') = 'array' then r->'ids' else '[]'::jsonb end) i);
    continue when cardinality(v_ids) = 0;
    if r->>'result' = 'sent' then
      -- rvcust (finding 2): the sign-ups sent for, and every other queued one of the same number and
      -- list kind (one queued since the batch was picked would otherwise get a second SMS).
      update public.open_waitlist w set open_message = 'sent', open_sent_at = now()
       where w.open_message = 'queued'
         and (w.id = any (v_ids)
              or (w.phone, w.for_business) in (select s.phone, s.for_business from public.open_waitlist s where s.id = any (v_ids)));
      get diagnostics v_k = row_count;
      v_n := v_n + v_k;
    elsif coalesce(r->>'result', '') like 'not ready%' then
      update public.open_waitlist set open_tries = greatest(open_tries - 1, 0)
       where id = any (v_ids) and open_message = 'queued';
    end if;
  end loop;
  return v_n;
end;
$$;
revoke execute on function public.open_waitlist_sms_sent(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.open_waitlist_sms_sent(jsonb) to service_role;
