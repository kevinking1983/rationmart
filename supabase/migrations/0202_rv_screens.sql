-- 0202: review of this pause's screens (rv-screens3, 7 Dec 2026). Fixes only; nothing here is AI.
--
-- Account > Messages (0186, point 150) lost messages between pages. The app and the website ask for the next page with
-- the last shown message's time (p_before) and my_messages returned only messages strictly older than it. Messages
-- written in one go share that time exactly (planned_at is the transaction's now()): a recall's safety notice for each
-- of a customer's orders (admin_recall_send, 0195), the 2-day delivery windows of a released plan (0194). When a page
-- ended inside such a group, the rest of the group was never shown: "Show older" was offered and came back without
-- them. Now a page never ends inside a group of the same time: it takes the rest of that group too (a page may be a
-- little longer than asked), and the next page starts strictly before it, so every message shows exactly once. Same
-- signature, keys and grants; the screens need no change.
--
-- Replaced: public.my_messages(timestamptz, integer) (0186; its latest definition, unchanged otherwise).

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
  -- rv-screens3: the time of the page's last message; the page takes every message of that time (see above).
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
             and (v_cut is null or x.planned_at >= v_cut)
           order by x.planned_at desc, x.id desc) q;
  return jsonb_build_object(
    'messages', v_rows,
    'more', v_cut is not null and exists (select 1 from public.notify_sends x
                                           where x.user_id = v_uid and core.message_shown(x.kind, x.status) and x.planned_at >= v_from
                                             and x.planned_at < v_cut),
    'unread', public.my_messages_unread(),
    'keep_days', core.messages_keep_days());
end;
$$;
