-- Review of the pause's messages (rv-msgs, 0200): a message kept by message_add is never handed over again by the
-- reminders' job (it was pushed a second time when its result was not reported within 15 minutes), while a reminder
-- not confirmed still is; Account > Messages shows every message when several were kept at the same moment (a page
-- no longer ends between them). Everything is rolled back.
\set ON_ERROR_STOP on
begin;

do $$
declare
  v_user uuid;
  m_window uuid;
  m_recall uuid;
  m_rem uuid;
  v_before timestamptz;
  v_run jsonb;
  r jsonb;
  r2 jsonb;
  i integer;
begin
  insert into auth.users (phone) values ('919999920001') returning id into v_user;

  -- ============================================================ 1. The reminders' job hands over reminders only
  -- A 2-day window message (pushed by the database, 0194) and a recall notice (sent by its own function, 0195) whose
  -- results never came back, and a reminder never confirmed: all handed over 16 minutes ago, still queued.
  m_window := public.message_add(v_user, 'delivery_window', 'Your delivery time', 'Your RationMart order comes tomorrow between 8:30 am and 9:30 am.', null, null, true);
  m_recall := public.message_add(v_user, 'recall', 'Safety notice: please do not use this item', 'Please do not use Toor Dal 1 kg from your order.');
  insert into public.notify_sends (user_id, hook, occasion, title, body, status, planned_at, posted_at)
  values (v_user, 'morning', 'morning:rv-msgs', 'RationMart', 'Good morning. Milk, bread and eggs are in.', 'queued', now() - interval '20 minutes', now() - interval '16 minutes')
  returning id into m_rem;
  update public.notify_sends set planned_at = now() - interval '20 minutes', posted_at = now() - interval '16 minutes' where id in (m_window, m_recall);
  v_before := now() - interval '16 minutes';
  v_run := public.run_notifier(now());
  if exists (select 1 from public.notify_sends where id in (m_window, m_recall) and posted_at <> v_before) then
    raise exception 'the reminders'' job handed a kept message over again (a second push): %', v_run;
  end if;
  if (select posted_at from public.notify_sends where id = m_rem) = v_before then
    raise exception 'a reminder not confirmed in 15 minutes is no longer handed over again';
  end if;
  if (v_run->>'posted')::int <> 1 then
    raise exception 'the job handed over % messages, expected the reminder only', v_run->>'posted';
  end if;
  -- The kept messages still wait for their result (dropped after two hours, as before).
  if exists (select 1 from public.notify_sends where id in (m_window, m_recall) and status <> 'queued') then
    raise exception 'the job changed a kept message';
  end if;
  delete from public.notify_sends where user_id = v_user;

  -- ============================================================ 2. Account > Messages: messages of one moment
  -- An older message, then three kept in one transaction (the same moment: a recall about three orders).
  perform public.message_add(v_user, 'order', 'Delivered', 'Order #RT1 was delivered.');
  update public.notify_sends set planned_at = now() - interval '1 day' where user_id = v_user;
  for i in 1..3 loop
    perform public.message_add(v_user, 'recall', 'Safety notice', 'Please do not use the item from order ' || i || '.');
  end loop;
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  r := public.my_messages(null, 2);
  if jsonb_array_length(r->'messages') <> 3 or not (r->>'more')::boolean then
    raise exception 'a page ended between messages of one moment (% shown, more %)', jsonb_array_length(r->'messages'), r->'more';
  end if;
  r2 := public.my_messages((r->'messages'->-1->>'at')::timestamptz, 2);
  if jsonb_array_length(r2->'messages') <> 1 or r2->'messages'->0->>'title' <> 'Delivered' or (r2->>'more')::boolean then
    raise exception 'the next page is wrong: %', r2;
  end if;
  -- Exactly a page: no "more"; fewer than a page: all of them.
  r := public.my_messages(null, 4);
  if jsonb_array_length(r->'messages') <> 4 or (r->>'more')::boolean then
    raise exception 'a full page says there is more: %', r->'more';
  end if;
  r := public.my_messages(null, 40);
  if jsonb_array_length(r->'messages') <> 4 or (r->>'more')::boolean or (r->>'unread')::int <> 4 then
    raise exception 'the first page is wrong: %', r;
  end if;
  -- Newest first, as before.
  if r->'messages'->3->>'title' <> 'Delivered' then
    raise exception 'the list is not newest first';
  end if;
  -- Another customer sees none of them.
  perform set_config('request.jwt.claim.sub', (select id from public.profiles where id <> v_user and role = 'customer' limit 1)::text, true);
  if exists (select 1 from jsonb_array_elements(public.my_messages(null, 100)->'messages') e where (e->>'id')::uuid in (select id from public.notify_sends where user_id = v_user)) then
    raise exception 'a customer sees another customer''s messages';
  end if;
end $$;

rollback;
