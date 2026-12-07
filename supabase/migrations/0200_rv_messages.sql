-- 0200: review of the pause's messages (rv-msgs, 6 Dec 2026): Account > Messages (0186) and the messages other
-- builds keep with message_add (0193 statement, 0194 2-day window and redelivery, 0195 recall). No AI.
--
-- 1. A kept message was pushed a second time by the reminders' job. message_add (0186) marks its message handed over
--    (posted_at) and leaves it queued until its sender reports back; the reminders' job (run_notifier, 0165) hands
--    over again any queued message not confirmed within 15 minutes, as a reminder, whatever its kind and even with
--    Reminders to customers Off. So an order update, a "Your delivery time" or a recall notice whose result was not
--    reported in time reached the customer twice. The job now hands over only the reminders and admin messages.
-- 2. Account > Messages skipped messages: a page ended at its last message's time and the next page asked for
--    messages before that time, so a second message kept at the same moment (one transaction: a recall about two
--    orders, two orders' 2-day windows) was never shown, and "Show older messages" opened an empty page. A page now
--    takes every message of its last moment (my_messages; the app and the website are unchanged).
-- (3, notify-order, no SQL: the 2-day window follows the customer's Order updates switch, as the other order updates.)
--
-- Replaced (latest definitions in brackets): public.run_notifier (0165), public.my_messages (0186). Grants unchanged.

-- As 0165, handing over the reminders and admin messages only (marked).
create or replace function public.run_notifier(p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_learned integer;
  v_planned integer;
  v_posted integer := 0;
  v_batch jsonb;
  st public.notify_state%rowtype;
  v_local timestamp := p_now at time zone 'Asia/Kolkata';
  v_user uuid;
begin
  select * into st from public.notify_state where id;
  -- rv-notify (0146): learning every customer's 400 days of orders took about 8 ms a customer (80 s
  -- for 10,000) every hour, and grows with the history. Now: everyone once a night (02:00-05:00
  -- India time, or when a day and a half went by, or when the rules changed: learned_at is null), and
  -- hourly only the customers with a delivery since the last learning; the windows that opened or
  -- stopped since are brought up to date in one statement.
  if st.learned_at is null or st.full_learned_at is null or st.full_learned_at < p_now - interval '36 hours'
     or (v_local::time >= '02:00' and v_local::time < '05:00' and st.full_learned_at < p_now - interval '12 hours') then
    v_learned := core.notify_learn(null, p_now);
    -- b2bhome build (0154): Business buyers too, from their Business orders.
    v_learned := v_learned + core.b2b_learn(null, p_now);
    update public.notify_state set learned_at = p_now, full_learned_at = p_now where id;
  elsif st.learned_at < p_now - interval '1 hour' then
    v_learned := 0;
    -- An hour's margin: a delivery stamped just before the last learning may have been saved after it.
    for v_user in
      select distinct o.user_id from public.orders o
       where o.status = 'delivered' and o.delivered_at >= st.learned_at - interval '1 hour' and o.delivered_at <= p_now
    loop
      v_learned := v_learned + core.notify_learn(v_user, p_now);
    end loop;
    -- b2bhome build (0154): the businesses with a Business delivery since, the same way.
    for v_user in
      select distinct o.user_id from public.orders o
       where o.status = 'delivered' and o.channel = 'b2b' and o.delivered_at >= st.learned_at - interval '1 hour' and o.delivered_at <= p_now
    loop
      v_learned := v_learned + core.b2b_learn(v_user, p_now);
    end loop;
    perform core.notify_refresh_status(p_now);
    perform core.b2b_refresh_status(p_now);
    update public.notify_state set learned_at = p_now where id;
  end if;
  v_planned := core.notify_plan(p_now);
  update public.notify_state set planned_at = p_now where id;
  loop
    -- console build (0165, P3): 10 at a time, and the unconfirmed ones again after 15 minutes.
    with b as (
      select x.id from public.notify_sends x
       where x.status = 'queued' and (x.posted_at is null or x.posted_at < now() - interval '15 minutes')
         -- rv-msgs (0200): the reminders' and admin messages only. A message kept by message_add (an order update,
         -- the 2-day window, a statement, a recall...) was handed to its own sender already; one not confirmed in
         -- 15 minutes was sent again here as a reminder, a second push to the customer.
         and x.kind in ('reminder', 'admin')
       order by x.planned_at limit 10
    ), u as (
      update public.notify_sends x set posted_at = now() from b where x.id = b.id
      returning x.id, x.user_id, x.title, x.body, x.opens
    )
    select jsonb_agg(jsonb_build_object('id', u.id, 'user_id', u.user_id, 'title', u.title, 'body', u.body, 'opens', u.opens)) into v_batch from u;
    exit when v_batch is null;
    perform core.notify_post(jsonb_build_object('type', 'NUDGE', 'sends', v_batch));
    v_posted := v_posted + jsonb_array_length(v_batch);
  end loop;
  return jsonb_build_object('learned', v_learned, 'planned', v_planned, 'posted', v_posted);
end;
$$;

-- As 0186; rv-msgs (0200): a page never ends between two messages kept at the same moment. Messages kept in one
-- transaction share their time (a recall about two orders, the 2-day windows of two orders, now() in both), and the
-- next page asks for messages before the last one's time, so the second of them was never shown (and "more" led to
-- an empty page). The page now takes every message of its last moment; the app and website are unchanged.
create or replace function public.my_messages(p_before timestamptz default null, p_limit integer default 40)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_from timestamptz := now() - make_interval(days => core.messages_keep_days());
  v_limit integer := least(greatest(coalesce(p_limit, 40), 1), 100);
  v_cut timestamptz;
  v_rows jsonb;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  -- The time of the page's last message (null: fewer than a page left, all of them go).
  select x.planned_at into v_cut
    from public.notify_sends x
   where x.user_id = v_uid and core.message_shown(x.kind, x.status) and x.planned_at >= v_from
     and (p_before is null or x.planned_at < p_before)
   order by x.planned_at desc, x.id desc
  offset v_limit - 1 limit 1;
  select coalesce(jsonb_agg(m order by (m->>'at')::timestamptz desc, m->>'id' desc), '[]'::jsonb) into v_rows
    from (select jsonb_build_object(
                   'id', x.id, 'kind', x.kind, 'title', x.title, 'body', x.body, 'at', x.planned_at, 'read', x.opened_at is not null,
                   'opens', x.opens || case when o.id is not null then jsonb_build_object('kind', 'order', 'order_id', o.id, 'order_number', o.order_number)
                                            else '{}'::jsonb end) as m
            from public.notify_sends x
            left join public.orders o on o.id = x.order_id
           where x.user_id = v_uid and core.message_shown(x.kind, x.status) and x.planned_at >= v_from
             and (p_before is null or x.planned_at < p_before)
             and (v_cut is null or x.planned_at >= v_cut)) q;
  return jsonb_build_object(
    'messages', v_rows,
    'more', v_cut is not null and exists (select 1 from public.notify_sends x
                                           where x.user_id = v_uid and core.message_shown(x.kind, x.status) and x.planned_at >= v_from
                                             and x.planned_at < v_cut),
    'unread', public.my_messages_unread(),
    'keep_days', core.messages_keep_days());
end;
$$;
