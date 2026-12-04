-- 0166 (build "customer", 5 Dec 2026): the scheduled fixes from the 4 Dec code check for the area
-- waitlists and "Similar items". Fixed rules the team controls, nothing AI.
--
-- 1. R36: "We're now open" could never be sent. The SMS texts allowed only five kinds (0111) and "Queue
--    We're now open" (0139, 0151) only set a flag nothing read. Now:
--    (a) two more SMS texts in Console > Settings > SMS messages: "We're now open" (waitlist_open) and
--        "Business delivery is open" (business_open), in DLT's format with no values. Like every SMS text
--        they are sent only once the owner has pasted their DLT template ID and the sender ID;
--    (b) a timed job (every minute) sends the queued numbers of a list whose text is ready, a small batch
--        at a time, through notify-order's SMS path. A number on several lists of the same kind gets one
--        SMS. What went is marked sent (and so deleted by the nightly purge, as 0139 says); a failed send
--        is tried again after 30 minutes, three times at most; "not ready" (sending switched off) does not
--        count as a try.
--    Review point 132's link to the area, the merge of spellings in the Console and the conversion count
--    are not built here (not decided).
-- 2. R37: a logged-in area waitlist message could be lost for good. admin_notify_area_waitlist (0084)
--    marks the sign-ups told before the push goes; a person with no phone that takes pushes (a website
--    user) got nothing and could never be told again. The marking stays first (so two presses never
--    send twice), and notify-order now puts a sign-up back to waiting when the push reached no phone
--    (area_waitlist_not_reached), so the Console shows them waiting and a later press tries again.
-- 3. R38: one area typed two ways became two waitlists. The list's area key (0139) only lower-cased and
--    trimmed; it now also ignores spaces and punctuation ("Kukat pally", "Kukatpally." and "KUKATPALLY"
--    are one list). Sign-ups already saved get the new key; a number now on the same list twice keeps
--    its furthest-along sign-up (sent, then queued, then the earliest). Different names for one place
--    ("KPHB", "Kukatpally Housing Board") stay apart: merging them is review point 132.
-- 4. R42: "Similar items" and the cart's replacements for a sold-out line never offer a vegetarian
--    item's place to one that is not marked vegetarian (similar_products, default_list_similar). Items
--    that are not vegetarian, or not marked, are matched as before.
--
-- Replaced: core.open_waitlist_area_key (0139), public.admin_notify_area_waitlist (0084),
-- public.similar_products (0108), public.default_list_similar (0098).
-- Altered: public.sms_messages (the kind check: two more kinds, and their two rows),
-- public.open_waitlist (open_tries, open_tried_at; area_key recomputed, duplicates removed).
-- New: core.open_waitlist_sms_due, public.run_open_waitlist_sms, public.open_waitlist_sms_sent,
-- public.area_waitlist_not_reached, public.schedule_waitlist_sms_job; the timed job ration-waitlist-sms.

-- ---------------------------------------------------------------------------------------------
-- 1. R36: "We're now open" by SMS
-- ---------------------------------------------------------------------------------------------
alter table public.sms_messages drop constraint sms_messages_kind_check;
alter table public.sms_messages add constraint sms_messages_kind_check
  check (kind in ('login_otp', 'order_placed', 'out_for_delivery', 'delivered', 'refund_done', 'waitlist_open', 'business_open'));
-- The texts the owner submits to DLT (and may change in the Console first). No values: the same words
-- for every area, so a number on two lists gets one message.
insert into public.sms_messages (kind, position, name, body, variables) values
  ('waitlist_open', 6, 'We''re now open (area waitlist)',
   'Good news from RationMart: we now deliver in your area. Open the RationMart app or our website to start shopping.',
   array[]::text[]),
  ('business_open', 7, 'Business delivery is open (business waitlist)',
   'Good news from RationMart: business delivery is now open in your area. Open the RationMart app or our website to order for your business.',
   array[]::text[])
on conflict (kind) do nothing;

-- Each send tried: how many times, and when last (a failed send waits 30 minutes before the next try).
alter table public.open_waitlist
  add column open_tries smallint not null default 0 check (open_tries between 0 and 10),
  add column open_tried_at timestamptz;

-- The next batch of one list kind (p_kind waitlist_open or business_open) to send, marked tried:
-- [{ids: [...], phone, kind}], one entry per number. Null when there is nothing to send or the text is
-- not ready (no DLT template ID or no sender ID: nothing is claimed then).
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
  with due as (
    select w.id from public.open_waitlist w
     where w.open_message = 'queued' and w.for_business = (p_kind = 'business_open')
       and w.open_tries < 3 and (w.open_tried_at is null or w.open_tried_at < now() - interval '30 minutes')
     order by w.open_queued_at, w.id
     limit greatest(1, least(coalesce(p_limit, 25), 100))
     for update skip locked
  ), tried as (
    update public.open_waitlist w set open_tries = w.open_tries + 1, open_tried_at = now()
      from due where w.id = due.id
    returning w.id, w.phone
  )
  select jsonb_agg(jsonb_build_object('ids', g.ids, 'phone', g.phone, 'kind', p_kind)) into v_batch
    from (select t.phone, jsonb_agg(t.id order by t.id) as ids from tried t group by t.phone) g;
  return v_batch;
end;
$$;
revoke execute on function core.open_waitlist_sms_due(text, integer) from public, anon, authenticated, service_role;

-- The timed job: one batch of each kind whose text is ready, posted to notify-order (type
-- WAITLIST_SMS). 25 numbers a list a minute keeps each call to notify-order short (every SMS is its
-- own request to MSG91). Nothing is claimed where notify-order cannot be reached (no vault or pg_net:
-- CI, a stack being set up). Answers how many numbers were posted.
create or replace function public.run_open_waitlist_sms()
returns integer language plpgsql security definer set search_path = public as $$
declare
  k text;
  v_batch jsonb;
  v_n integer := 0;
begin
  if to_regclass('vault.decrypted_secrets') is null or to_regnamespace('net') is null then
    return 0;
  end if;
  -- (A separate statement: the vault is named only where it exists.)
  if (select count(*) from vault.decrypted_secrets where name in ('ration_functions_url', 'ration_service_role_key')) < 2 then
    return 0;
  end if;
  foreach k in array array['waitlist_open', 'business_open'] loop
    v_batch := core.open_waitlist_sms_due(k, 25);
    if v_batch is not null then
      perform core.notify_post(jsonb_build_object('type', 'WAITLIST_SMS', 'sends', v_batch));
      v_n := v_n + jsonb_array_length(v_batch);
    end if;
  end loop;
  return v_n;
end;
$$;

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
      update public.open_waitlist set open_message = 'sent', open_sent_at = now()
       where id = any (v_ids) and open_message = 'queued';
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

-- For projects where pg_cron is enabled after the migrations ran (the runner calls it at every start).
create or replace function public.schedule_waitlist_sms_job()
returns text language plpgsql security definer set search_path = public as $$
begin
  if to_regnamespace('cron') is null then
    return 'pg_cron is not enabled: enable it under Database, Extensions, then run this again';
  end if;
  perform cron.schedule('ration-waitlist-sms', '* * * * *', 'select public.run_open_waitlist_sms()');
  return 'scheduled';
end;
$$;

do $$
begin
  if to_regnamespace('cron') is not null then
    perform public.schedule_waitlist_sms_job();
  end if;
end $$;

revoke execute on function public.run_open_waitlist_sms(), public.open_waitlist_sms_sent(jsonb), public.schedule_waitlist_sms_job()
  from public, anon, authenticated, service_role;
grant execute on function public.open_waitlist_sms_sent(jsonb) to service_role;

-- ---------------------------------------------------------------------------------------------
-- 2. R37: a sign-up the push did not reach goes back to waiting
-- ---------------------------------------------------------------------------------------------
-- As 0084, with each sign-up's id in the message, so notify-order can say which one it did not reach.
create or replace function public.admin_notify_area_waitlist(p_store_id uuid)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_store public.stores;
  v_url text;
  v_key text;
  v_row record;
  n integer := 0;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into v_store from public.stores where id = p_store_id and kind in ('dark_store', 'godown');
  if v_store.id is null then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if to_regclass('vault.decrypted_secrets') is not null and to_regnamespace('net') is not null then
    select decrypted_secret into v_url from vault.decrypted_secrets where name = 'ration_functions_url';
    select decrypted_secret into v_key from vault.decrypted_secrets where name = 'ration_service_role_key';
  end if;
  -- Marked first, so a second press never sends twice; one the push does not reach is put back
  -- (area_waitlist_not_reached, from notify-order).
  for v_row in
    update public.area_waitlist a set notified_at = now(), notified_store_id = v_store.id, notified_by = auth.uid()
     where a.notified_at is null and public.location_serves(v_store, a.lat, a.lng)
    returning a.id, a.user_id, a.area
  loop
    n := n + 1;
    if v_url is not null and v_key is not null then
      perform net.http_post(
        url := v_url || '/notify-order',
        body := jsonb_build_object('type', 'AREA_OPEN', 'table', 'area_waitlist',
                                   'record', jsonb_build_object('id', v_row.id, 'user_id', v_row.user_id, 'store_id', v_store.id, 'kind', v_store.kind, 'area', v_row.area)),
        headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_key),
        timeout_milliseconds := 5000
      );
    end if;
  end loop;
  return n;
end;
$$;

-- notify-order (service key): the "we deliver here now" push reached no phone of this sign-up. It
-- waits again (the Console shows it waiting; a later press tries again). Only while it is still
-- marked told for that store. Answers 1, or 0 when nothing changed.
create or replace function public.area_waitlist_not_reached(p_id uuid, p_store_id uuid)
returns integer language plpgsql security definer set search_path = public as $$
declare
  n integer;
begin
  update public.area_waitlist set notified_at = null, notified_store_id = null, notified_by = null
   where id = p_id and notified_at is not null and notified_store_id is not distinct from p_store_id;
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke execute on function public.area_waitlist_not_reached(uuid, uuid) from public, anon, authenticated;
grant execute on function public.area_waitlist_not_reached(uuid, uuid) to service_role;

-- ---------------------------------------------------------------------------------------------
-- 3. R38: one list per area however it is typed
-- ---------------------------------------------------------------------------------------------
-- The area as the list compares it: lower case, without spaces or punctuation ("Kukat pally",
-- "Kukatpally." and "KUKATPALLY" are one list).
create or replace function core.open_waitlist_area_key(p_area text)
returns text language sql immutable set search_path = pg_catalog as $$
  select lower(regexp_replace(coalesce(p_area, ''), '[[:space:][:punct:]]+', '', 'g'));
$$;
revoke execute on function core.open_waitlist_area_key(text) from public, anon, authenticated, service_role;

-- A number now on the same list twice keeps its furthest-along sign-up (sent, queued, then the
-- earliest); then every saved key is worked out again (an update recomputes the stored column).
delete from public.open_waitlist w
 using (select id, row_number() over (partition by phone, core.open_waitlist_area_key(area), for_business
                                       order by case open_message when 'sent' then 0 when 'queued' then 1 else 2 end, created_at, id) as rn
          from public.open_waitlist) d
 where w.id = d.id and d.rn > 1;
update public.open_waitlist set area = area where area_key is distinct from core.open_waitlist_area_key(area);

-- ---------------------------------------------------------------------------------------------
-- 4. R42: a vegetarian item is never offered a replacement that is not marked vegetarian
-- ---------------------------------------------------------------------------------------------
-- As 0108, with the veg rule.
create or replace function public.similar_products(p_store_id uuid, p_product_id uuid, p_limit integer default 12)
returns setof uuid language sql stable set search_path = public as $$
  select p.id
    from public.products me
    join public.products p on p.category_id = me.category_id and p.id <> me.id
                          and (me.group_id is null or p.group_id is distinct from me.group_id)
                          and public.size_key(p.unit_label) = public.size_key(me.unit_label)
                          -- customer build (0166, R42): a veg item's replacement is veg too.
                          and (me.is_veg is not true or p.is_veg is true)
    join public.store_stock i on i.product_id = p.id and i.store_id = p_store_id and i.listed
   where me.id = p_product_id and p.is_active and not p.is_basin
   order by i.available > 0 and p.orderable desc, abs(coalesce(i.price_override, p.price) - me.price), p.name
   limit greatest(1, least(coalesce(p_limit, 12), 40));
$$;

-- As 0098, with the veg rule.
create or replace function public.default_list_similar(p_section text, p_product_id uuid, p_limit integer default 12)
returns setof uuid language plpgsql stable security definer set search_path = public as $$
begin
  perform public.default_list_browsable(p_section);
  return query
  select p.id
    from public.products me
    join public.products p on p.category_id = me.category_id and p.id <> me.id
                          and (me.group_id is null or p.group_id is distinct from me.group_id)
                          and public.size_key(p.unit_label) = public.size_key(me.unit_label)
                          -- customer build (0166, R42): a veg item's replacement is veg too.
                          and (me.is_veg is not true or p.is_veg is true)
    join public.default_list_offer(p_section) l on l.product_id = p.id
   where me.id = p_product_id
   order by p.orderable desc, abs(l.price - me.price), p.name
   limit greatest(1, least(coalesce(p_limit, 12), 40));
end;
$$;
