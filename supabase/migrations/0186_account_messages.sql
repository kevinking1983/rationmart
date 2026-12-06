-- 0186: build "messages" (pause of 6 Dec 2026; docs/TODO.md "Point 150: Account > Messages", next-level review
-- point 150). Every message we send a customer is kept in the app and on the website, as a backup to push and SMS.
-- Built on what exists, no new system: notify_sends (0143) already keeps each reminder and admin message per
-- customer (title, text, sent, opened); it now keeps the other messages too. No AI; nothing here decides anything.
--
-- 1. One record (notify_sends) for every message: what kind it is (notify_sends.kind: reminder and admin, as before;
--    order, standing, product, open, and the kinds later builds add), what it opens (an order or a product), and how
--    it went (the push as before; the SMS sent with it: notify_sends.sms).
-- 2. ONE server function adds a message for a customer: public.message_add(user, kind, title, text, order, product,
--    push, store). The service role only (Edge Functions), and any database function. notify-order calls it for the
--    order updates, the B2B 7 pm standing-order message (0151/0173) and its other customer messages; with p_push it
--    also sends the push itself (notify-order, type MESSAGE) and the result comes back (notify_sends_delivered).
--    "We're now open" (0175) goes to sign-ups without a login: when its push or SMS is logged (open_waitlist_sends),
--    the customer account with that number, if there is one, gets it in Messages (trigger open_waitlist_sends_message).
-- 3. Account > Messages (the app and the website): the customer's own messages, newest first, an unread dot (not yet
--    opened), a tap opens what it is about (public.my_messages, public.my_messages_unread; the tap is notify_opened,
--    0143). Own only: those functions take the caller's login, and the table's row security allows only one's own
--    rows (no table grant: the screens read through the functions). The phone keeps nothing: the screens read from
--    the server each time.
-- 4. The Console (Console 1 = Console 2): "Didn't reach the phone" (a push that reached no phone and no SMS sent, or
--    an SMS that failed) on Admin > Notifications (public.admin_account_messages) and as a line in Needs you today
--    (group Customers, the last 24 hours). The reminders' own figures keep counting only reminders and admin messages.
-- 5. Kept 90 days (Settings > Customers > Messages in Account: account_messages_settings, log label account_messages),
--    then removed by the nightly job (purge_housekeeping); removed at once with the account (core.account_erase
--    already removes every row of a table that points to the person, notify_sends among them).
--
-- New: account_messages_settings; notify_sends columns kind, order_id, product_id, sms, its row security policy
-- notify_sends_own and trigger notify_sends_kind; core.messages_keep_days, core.message_shown,
-- core.message_not_reached, core.notify_sends_kind, core.open_waitlist_sends_message (trigger
-- open_waitlist_sends_message on open_waitlist_sends), core.purge_account_messages, public.message_add,
-- public.my_messages, public.my_messages_unread, public.admin_account_messages,
-- public.admin_set_account_messages_settings.
-- Replaced (latest definitions in brackets): core.notify_plan (0180: the pacing looks at reminders and admin
-- messages only, as before), public.admin_notifier_overview (0143) and public.admin_notifier_serving (0143: their
-- figures count reminders and admin messages only, as before), public.notify_sends_delivered (0143: also the SMS),
-- public.purge_housekeeping (0139: also old messages), core.needs_you_today (0178: one line).
-- Altered: notify_sends (four columns, a policy, a trigger), open_waitlist_sends (a trigger).

-- ---------------------------------------------------------------------------------------------
-- 1. How long messages are kept (Console > Settings > Customers > Messages in Account)
-- ---------------------------------------------------------------------------------------------
create table public.account_messages_settings (
  id boolean primary key default true check (id),
  -- Days a message stays in Account > Messages; the nightly job removes older ones.
  keep_days integer not null default 90 check (keep_days between 30 and 365),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.account_messages_settings (id) values (true) on conflict do nothing;
alter table public.account_messages_settings enable row level security;  -- no policies: the functions below
revoke all on table public.account_messages_settings from public, anon, authenticated;
grant select on table public.account_messages_settings to service_role;
create trigger log_setting_change after update on public.account_messages_settings
  for each row execute function core.log_setting_change('account_messages');
comment on table public.account_messages_settings is 'messages build (0186, point 150): how many days a message stays in Account > Messages. A fixed rule the owner sets, not AI.';

create or replace function core.messages_keep_days()
returns integer language sql stable security definer set search_path = public as $$
  select coalesce((select s.keep_days from public.account_messages_settings s where s.id), 90);
$$;

-- ---------------------------------------------------------------------------------------------
-- 2. notify_sends: every message, with its kind, what it opens and how the SMS went
-- ---------------------------------------------------------------------------------------------
alter table public.notify_sends
  -- reminder (the notifier's) and admin (an admin message), as before; order (an order update), standing (a
  -- business's standing order), product (back in stock, "It's in"), open ("We're now open"), and the kinds
  -- later builds add (plain lower-case words: the screens show an unknown kind as a plain message).
  add column kind text not null default 'reminder' check (kind ~ '^[a-z][a-z_]{1,29}$'),
  -- What a tap opens (besides `opens`, which the reminders keep as before).
  add column order_id uuid references public.orders (id) on delete set null,
  add column product_id uuid references public.products (id) on delete set null,
  -- The SMS sent with the message: sent, failed, skipped (not ready: no DLT template ID, sender ID or key). Null:
  -- no SMS for this message.
  add column sms text check (sms in ('sent', 'failed', 'skipped'));
update public.notify_sends set kind = 'admin' where admin_message_id is not null and kind <> 'admin';
create index notify_sends_trouble_idx on public.notify_sends (planned_at) where status in ('failed', 'dropped') or sms = 'failed';
create index notify_sends_order_idx on public.notify_sends (order_id) where order_id is not null;
comment on column public.notify_sends.kind is 'messages build (0186): reminder, admin, order, standing, product, open, or a later build''s kind.';

-- An admin message is of kind admin, whichever function queues it (the planner inserts it without a kind).
create or replace function core.notify_sends_kind()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.admin_message_id is not null then
    new.kind := 'admin';
  end if;
  return new;
end;
$$;
create trigger notify_sends_kind before insert on public.notify_sends
  for each row execute function core.notify_sends_kind();

-- Own only. The screens read through my_messages (no table grant); the policy keeps it so if one is ever granted.
create policy notify_sends_own on public.notify_sends for select to authenticated using (user_id = (select auth.uid()));

-- Shown in Account > Messages: a reminder or admin message once it went (sent, or tried and failed; queued ones may
-- still wait for the store to open, dropped ones never went); every other message as soon as it is kept.
create or replace function core.message_shown(p_kind text, p_status text)
returns boolean language sql immutable set search_path = pg_catalog as $$
  select coalesce(p_kind, 'reminder') not in ('reminder', 'admin') or p_status in ('sent', 'failed');
$$;

-- Didn't reach the phone: the push reached no phone (the phone had the app, or the push was tried) and no SMS was
-- sent; a message never reported back (dropped after two hours) the same; or its SMS failed and no push reached a
-- phone. Not counted: a customer without the app and with no SMS for that message ("no phone": it is kept in
-- Messages), order updates the customer switched off ("switched off"), reminders the store's hours held too long.
create or replace function core.message_not_reached(p_kind text, p_status text, p_error text, p_sms text)
returns boolean language sql immutable set search_path = pg_catalog as $$
  select coalesce(p_sms, '') <> 'sent' and coalesce(p_status, '') <> 'sent'
         and ((p_status = 'failed' and coalesce(p_error, '') not in ('no phone', 'switched off'))
              or (p_status = 'dropped' and coalesce(p_kind, 'reminder') not in ('reminder', 'admin'))
              or p_sms = 'failed');
$$;

-- ---------------------------------------------------------------------------------------------
-- 3. The one function that adds a message for a customer (Edge Functions and database functions)
-- ---------------------------------------------------------------------------------------------
-- p_kind: a plain word (order, standing, product, open, statement, ...; not reminder or admin, which the notifier
-- keeps). p_order_id / p_product_id: what a tap opens (an order of this customer, a product); neither: the message
-- only shows. p_push: also send it as a push now (notify-order, type MESSAGE; the result comes back by
-- notify_sends_delivered). Without p_push the caller sends it and reports back with notify_sends_delivered
-- ([{id, devices, error, sms}]); a message never reported counts as not reached after two hours. p_store_id: the
-- store it belongs to (default: the order's, else the customer's usual store), for the Console's store filter.
-- Returns the message's id.
create or replace function public.message_add(p_user_id uuid, p_kind text, p_title text, p_body text,
                                              p_order_id uuid default null, p_product_id uuid default null,
                                              p_push boolean default false, p_store_id uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := gen_random_uuid();
  v_kind text := lower(btrim(coalesce(p_kind, '')));
  v_title text := btrim(regexp_replace(coalesce(p_title, ''), '\s+', ' ', 'g'));
  v_body text := btrim(regexp_replace(coalesce(p_body, ''), '\s+', ' ', 'g'));
  v_order public.orders%rowtype;
  v_slug text;
  v_store uuid := p_store_id;
  v_opens jsonb := jsonb_build_object('kind', 'home');
begin
  if v_kind !~ '^[a-z][a-z_]{1,29}$' or v_kind in ('reminder', 'admin') then
    raise exception 'BAD_KIND' using errcode = 'P0001';
  end if;
  if char_length(v_title) not between 1 and 120 or char_length(v_body) not between 1 and 600 then
    raise exception 'BAD_MESSAGE' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.profiles where id = p_user_id) then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if p_order_id is not null then
    select * into v_order from public.orders where id = p_order_id and user_id = p_user_id;
    if v_order.id is null then
      raise exception 'BAD_ORDER' using errcode = 'P0001';
    end if;
    v_opens := jsonb_build_object('kind', 'order', 'order_id', v_order.id);
    v_store := coalesce(v_store, v_order.store_id);
  elsif p_product_id is not null then
    select slug into v_slug from public.products where id = p_product_id;
    if not found then
      raise exception 'BAD_PRODUCT' using errcode = 'P0001';
    end if;
    v_opens := jsonb_strip_nulls(jsonb_build_object('kind', 'product', 'product_id', p_product_id, 'slug', v_slug));
  end if;
  v_store := coalesce(v_store, core.notify_customer_store(p_user_id));
  -- posted_at: handed to its sender already, so the notifier's job never sends it as a reminder.
  insert into public.notify_sends (id, user_id, store_id, kind, hook, occasion, title, body, opens, order_id, product_id,
                                   status, planned_at, posted_at)
  values (v_id, p_user_id, v_store, v_kind, 'msg:' || v_kind, v_kind || ':' || v_id, v_title, v_body, v_opens,
          v_order.id, case when v_order.id is null then p_product_id end, 'queued', now(), now());
  if coalesce(p_push, false) then
    perform core.notify_post(jsonb_build_object('type', 'MESSAGE', 'sends', jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
      'id', v_id, 'user_id', p_user_id, 'kind', v_kind, 'title', v_title, 'body', v_body,
      'order_id', v_order.id, 'product_id', case when v_order.id is null then p_product_id end)))));
  end if;
  return v_id;
end;
$$;

-- notify-order (service key): what reached the phones, and the SMS sent with it. [{id, devices, error, sms}]
-- As 0143, with the SMS: a result with "sms" (sent, failed, skipped) records it. One report per message.
create or replace function public.notify_sends_delivered(p_results jsonb)
returns integer language plpgsql security definer set search_path = public as $$
declare
  n integer;
begin
  update public.notify_sends x
     set status = case when coalesce((r->>'devices')::integer, 0) > 0 then 'sent' else 'failed' end,
         sent_at = now(), devices = coalesce((r->>'devices')::integer, 0), error = left(nullif(r->>'error', ''), 300),
         sms = case when r->>'sms' in ('sent', 'failed', 'skipped') then r->>'sms' else x.sms end
    from jsonb_array_elements(coalesce(p_results, '[]'::jsonb)) r
   where x.id = (r->>'id')::uuid and x.status = 'queued';
  get diagnostics n = row_count;
  return n;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 4. "We're now open" (0175) in the Messages of the account with that number
-- ---------------------------------------------------------------------------------------------
-- The sign-ups have no login; when their app notification or SMS is logged, a customer account with the same number
-- gets the message in Account > Messages, once per store (or list) whatever the number of sign-ups: the app's
-- result sets the push part, the SMS's the SMS part.
create or replace function core.open_waitlist_sends_message()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  w record;
  v_user uuid;
  v_occ text;
  v_msg uuid;
  v_ok boolean := new.result = 'sent';
  v_push_error text := case when new.result like 'not sent:%' then 'no phone' else left(new.result, 300) end;
  v_sms text := case when new.result = 'sent' then 'sent' when new.result like 'skipped:%' then 'skipped' else 'failed' end;
begin
  for w in select ow.phone, ow.for_business from public.open_waitlist ow where ow.id = any (new.signup_ids) loop
    select p.id into v_user from public.profiles p where p.phone = w.phone and p.role = 'customer' limit 1;
    continue when v_user is null;
    v_occ := 'open:' || coalesce(new.store_id::text, new.list);
    select x.id into v_msg from public.notify_sends x where x.user_id = v_user and x.kind = 'open' and x.occasion = v_occ limit 1;
    if v_msg is null then
      insert into public.notify_sends (user_id, store_id, kind, hook, occasion, title, body, opens, status, planned_at, posted_at,
                                       sent_at, devices, error, sms)
      values (v_user, new.store_id, 'open', 'msg:open', v_occ,
              case when w.for_business then 'Business delivery is open' else 'We''re now open' end,
              case when w.for_business then 'Good news: RationMart now delivers to businesses where you asked. Open the app to order for your business.'
                   else 'Good news: RationMart now delivers where you asked. Open the app to start shopping.' end,
              jsonb_build_object('kind', 'home'),
              case when new.channel = 'app' and v_ok then 'sent' else 'failed' end, new.at, new.at, new.at,
              case when new.channel = 'app' and v_ok then 1 else 0 end,
              case when new.channel = 'app' then (case when v_ok then null else v_push_error end) else 'no phone' end,
              case when new.channel = 'sms' then v_sms end);
    elsif new.channel = 'app' then
      update public.notify_sends set status = case when v_ok then 'sent' else 'failed' end, devices = case when v_ok then 1 else 0 end,
                                     error = case when v_ok then null else v_push_error end, sent_at = new.at
       where id = v_msg and status <> 'sent';
    else
      update public.notify_sends set sms = v_sms where id = v_msg and sms is distinct from 'sent';
    end if;
  end loop;
  return null;
end;
$$;
create trigger open_waitlist_sends_message after insert on public.open_waitlist_sends
  for each row execute function core.open_waitlist_sends_message();

-- ---------------------------------------------------------------------------------------------
-- 5. Account > Messages (the customer's own; the app and the website)
-- ---------------------------------------------------------------------------------------------
-- The caller's messages, newest first: p_before (a message's `at`) for the next page. Each: id, kind, title, body,
-- at, read (opened), and what a tap opens: {kind: order (order_id, order_number) | product (product_id, slug) |
-- search | monthly | festival | dish | category | home, ...}. Also how many are unread.
create or replace function public.my_messages(p_before timestamptz default null, p_limit integer default 40)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_from timestamptz := now() - make_interval(days => core.messages_keep_days());
  v_limit integer := least(greatest(coalesce(p_limit, 40), 1), 100);
  v_rows jsonb;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  select coalesce(jsonb_agg(m order by (m->>'at')::timestamptz desc, m->>'id' desc), '[]'::jsonb) into v_rows
    from (select jsonb_build_object(
                   'id', x.id, 'kind', x.kind, 'title', x.title, 'body', x.body, 'at', x.planned_at, 'read', x.opened_at is not null,
                   'opens', x.opens || case when o.id is not null then jsonb_build_object('kind', 'order', 'order_id', o.id, 'order_number', o.order_number)
                                            else '{}'::jsonb end) as m
            from public.notify_sends x
            left join public.orders o on o.id = x.order_id
           where x.user_id = v_uid and core.message_shown(x.kind, x.status) and x.planned_at >= v_from
             and (p_before is null or x.planned_at < p_before)
           order by x.planned_at desc, x.id desc
           limit v_limit + 1) q;
  return jsonb_build_object(
    'messages', coalesce((select jsonb_agg(e order by i) from jsonb_array_elements(v_rows) with ordinality a(e, i) where i <= v_limit), '[]'::jsonb),
    'more', jsonb_array_length(v_rows) > v_limit,
    'unread', public.my_messages_unread(),
    'keep_days', core.messages_keep_days());
end;
$$;

-- How many of the caller's messages are not opened yet (the dot on Account > Messages).
create or replace function public.my_messages_unread()
returns integer language sql stable security definer set search_path = public as $$
  select count(*)::integer from public.notify_sends x
   where x.user_id = auth.uid() and x.opened_at is null and core.message_shown(x.kind, x.status)
     and x.planned_at >= now() - make_interval(days => core.messages_keep_days());
$$;

-- ---------------------------------------------------------------------------------------------
-- 6. The Console: didn't reach the phone (Admin > Notifications), and the setting
-- ---------------------------------------------------------------------------------------------
-- India days p_from to p_to (both included; default the last 7), a store (null: all). By kind: kept, push reached a
-- phone, SMS sent, didn't reach the phone; the newest 100 that didn't reach the phone (no phone number shown).
create or replace function public.admin_account_messages(p_from date default null, p_to date default null, p_store uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_from timestamptz := (coalesce(p_from, (now() at time zone 'Asia/Kolkata')::date - 6)::timestamp) at time zone 'Asia/Kolkata';
  v_to timestamptz := ((coalesce(p_to, (now() at time zone 'Asia/Kolkata')::date) + 1)::timestamp) at time zone 'Asia/Kolkata';
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  drop table if exists pg_temp.messages_tmp;
  create temp table messages_tmp on commit drop as
    select x.id, x.user_id, x.store_id, x.kind, x.title, x.status, x.error, x.sms, x.planned_at, x.order_id,
           core.message_not_reached(x.kind, x.status, x.error, x.sms) as not_reached
      from public.notify_sends x
     where x.planned_at >= v_from and x.planned_at < v_to and (p_store is null or x.store_id = p_store)
       and core.message_shown(x.kind, x.status);
  return jsonb_build_object(
    'settings', (select jsonb_build_object('keep_days', s.keep_days, 'updated_at', s.updated_at,
                                           'updated_by_name', (select full_name from public.profiles where id = s.updated_by))
                   from public.account_messages_settings s where s.id),
    'kept', (select count(*) from public.notify_sends x where core.message_shown(x.kind, x.status)),
    'totals', (select jsonb_build_object('messages', count(*), 'pushed', count(*) filter (where status = 'sent'),
                                         'sms', count(*) filter (where sms = 'sent'), 'not_reached', count(*) filter (where not_reached))
                 from messages_tmp),
    'by_kind', coalesce((select jsonb_agg(jsonb_build_object('kind', kind, 'messages', n, 'pushed', pushed, 'sms', sms, 'not_reached', nr) order by n desc, kind)
                           from (select kind, count(*) as n, count(*) filter (where status = 'sent') as pushed,
                                        count(*) filter (where sms = 'sent') as sms, count(*) filter (where not_reached) as nr
                                   from messages_tmp group by kind) k), '[]'::jsonb),
    'not_reached', coalesce((select jsonb_agg(jsonb_build_object(
                     'id', t.id, 'at', t.planned_at, 'kind', t.kind, 'title', t.title, 'status', t.status, 'error', t.error, 'sms', t.sms,
                     'customer_id', t.user_id, 'customer_name', p.full_name, 'store_name', st.name, 'order_id', t.order_id,
                     'order_number', o.order_number) order by t.planned_at desc)
                   from (select * from messages_tmp where not_reached order by planned_at desc limit 100) t
                   left join public.profiles p on p.id = t.user_id
                   left join public.stores st on st.id = t.store_id
                   left join public.orders o on o.id = t.order_id), '[]'::jsonb));
end;
$$;

-- Settings > Customers > Messages in Account (admins): how many days a message is kept. Logged (account_messages).
create or replace function public.admin_set_account_messages_settings(p_keep_days integer)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_keep_days is null or p_keep_days not between 30 and 365 then
    raise exception 'BAD_DAYS' using errcode = 'P0001';
  end if;
  update public.account_messages_settings set keep_days = p_keep_days, updated_by = auth.uid(), updated_at = now()
   where id and keep_days is distinct from p_keep_days;
  return (select jsonb_build_object('keep_days', s.keep_days, 'updated_at', s.updated_at) from public.account_messages_settings s where s.id);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 7. Removal: older than the setting, by the nightly job (and at once with the account: core.account_erase)
-- ---------------------------------------------------------------------------------------------
create or replace function core.purge_account_messages()
returns integer language plpgsql security definer set search_path = public as $$
declare
  n integer;
begin
  delete from public.notify_sends where planned_at < now() - make_interval(days => core.messages_keep_days());
  get diagnostics n = row_count;
  return n;
end;
$$;

-- As 0139, with old messages.
create or replace function public.purge_housekeeping()
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.purge_housekeeping_base();
  perform public.ai_purge_readings();
  perform public.purge_area_waitlist();
  perform core.purge_location_requests();
  perform public.purge_open_waitlist();
  -- messages build (0186): messages older than Settings > Messages in Account's days.
  perform core.purge_account_messages();
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 8. Needs you today (latest 0178), with the line "messages that didn't reach the phone" (group Customers)
-- ---------------------------------------------------------------------------------------------
create or replace function core.needs_you_today(p_store_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_now timestamptz := now();
  v_today date := core.ist_today();
  v_lines jsonb := '[]'::jsonb;
  n integer;
  v_oldest timestamptz;
  v_amount bigint;
  v_store uuid;
begin
  -- ===================================================================== Money
  -- Refunds the gateway could not make (six errors, or cancelled by it): Support > Failed refunds lists them first.
  select count(*), min(r.updated_at), sum(r.amount) into n, v_oldest, v_amount
    from public.refunds r join public.payments p on p.id = r.payment_id join public.orders o on o.id = p.order_id
   where r.status = 'failed' and (p_store_id is null or o.store_id = p_store_id);
  if n > 0 then
    v_lines := v_lines || jsonb_build_object('group', 'money', 'key', 'refunds_failed', 'count', n, 'oldest_at', v_oldest, 'amount', v_amount,
                                             'href', '/support/refunds');
  end if;
  -- Customers' dues (failed or refused deliveries) still open: Orders > At the door, dues.
  select count(*), min(d.created_at), sum(d.owed) into n, v_oldest, v_amount
    from public.customer_dues d join public.orders o on o.id = d.order_id
   where d.status = 'open' and d.owed > 0 and (p_store_id is null or o.store_id = p_store_id);
  if n > 0 then
    v_lines := v_lines || jsonb_build_object('group', 'money', 'key', 'dues_open', 'count', n, 'oldest_at', v_oldest, 'amount', v_amount,
                                             'href', '/orders/door#dues');
  end if;
  -- B2B prices held by the move check (more than the setting's 30 %): Inventory > B2B prices, Waiting for you.
  select count(*), min(h.created_at) into n, v_oldest
    from public.b2b_price_holds h
   where h.status = 'pending' and (p_store_id is null or h.store_id = p_store_id);
  if n > 0 then
    v_lines := v_lines || jsonb_build_object('group', 'money', 'key', 'b2b_prices_held', 'count', n, 'oldest_at', v_oldest,
                                             'href', '/inventory/b2b-prices');
  end if;
  -- Cash handovers not confirmed in time: the rider's (in the app) and the admin's (cash a store handed over).
  select count(*), min((w.details->>'at')::timestamptz), sum((w.details->>'amount')::bigint) into n, v_oldest, v_amount
    from core.cash_alerts_wanted(v_now) w
   where w.what in ('rider_unconfirmed', 'admin_unconfirmed') and (p_store_id is null or w.store_id = p_store_id);
  if n > 0 then
    v_lines := v_lines || jsonb_build_object('group', 'money', 'key', 'cash_unconfirmed', 'count', n, 'oldest_at', v_oldest, 'amount', v_amount,
                                             'href', '/ops/cash?view=unconfirmed');
  end if;
  -- Cash above the rider limit, or above a store's alert amount; waiting since its alert opened.
  select count(*), min(a.opened_at) into n, v_oldest
    from core.cash_alerts_wanted(v_now) w
    left join public.console_alerts a on a.kind = 'cash' and a.closed_at is null and a.details->>'what' = w.what and a.details->>'key' = w.key
   where w.what in ('rider_limit', 'store_amount') and (p_store_id is null or w.store_id = p_store_id);
  if n > 0 then
    v_lines := v_lines || jsonb_build_object('group', 'money', 'key', 'cash_over', 'count', n, 'oldest_at', v_oldest,
                                             'href', '/ops/cash?view=over');
  end if;

  -- ===================================================================== Orders and delivery
  select count(*), min(a.created_at) into n, v_oldest
    from public.support_approvals a join public.support_tickets t on t.id = a.ticket_id left join public.orders o on o.id = t.order_id
   where a.status = 'pending' and a.kind in ('refund', 'missing_items') and (p_store_id is null or o.store_id = p_store_id);
  if n > 0 then
    v_lines := v_lines || jsonb_build_object('group', 'orders', 'key', 'approvals', 'count', n, 'oldest_at', v_oldest,
                                             'href', '/support/approvals?view=refunds');
  end if;
  select count(*), min(a.created_at) into n, v_oldest
    from public.support_approvals a join public.support_tickets t on t.id = a.ticket_id left join public.orders o on o.id = t.order_id
   where a.status = 'pending' and a.kind = 'failed_delivery' and (p_store_id is null or o.store_id = p_store_id);
  if n > 0 then
    v_lines := v_lines || jsonb_build_object('group', 'orders', 'key', 'failed_deliveries', 'count', n, 'oldest_at', v_oldest,
                                             'href', '/support/approvals?view=failed_delivery');
  end if;
  -- B2B orders the shop has not confirmed: the answer is due within 30 minutes, or late (cancelled by the
  -- 5-minute job once past it).
  select count(*), min(o.created_at) into n, v_oldest
    from public.orders o
   where o.status = 'awaiting_confirmation' and o.channel = 'b2b' and o.respond_by < v_now + interval '30 minutes'
     and (p_store_id is null or o.store_id = p_store_id);
  if n > 0 then
    v_lines := v_lines || jsonb_build_object('group', 'orders', 'key', 'b2b_late', 'count', n, 'oldest_at', v_oldest,
                                             'href', '/orders/history?view=b2b_waiting');
  end if;

  -- ===================================================================== Stock
  -- Low stock: the open alerts. "Open" goes to the store with the most (or the store asked for).
  select count(*), min(a.opened_at) into n, v_oldest
    from public.console_alerts a
   where a.kind = 'low_stock' and a.closed_at is null and (p_store_id is null or a.store_id = p_store_id);
  if n > 0 then
    select a.store_id into v_store from public.console_alerts a
     where a.kind = 'low_stock' and a.closed_at is null and a.store_id is not null and (p_store_id is null or a.store_id = p_store_id)
     group by a.store_id order by count(*) desc, min(a.opened_at) limit 1;
    v_lines := v_lines || jsonb_build_object('group', 'stock', 'key', 'low_stock', 'count', n, 'oldest_at', v_oldest,
                                             'href', '/inventory/levels' || coalesce('?store=' || v_store, ''));
  end if;
  -- Supplier orders due (expected today or before) and not received; waiting since the expected day began.
  select count(*), core.ist_day_start(min(po.expected_at)) into n, v_oldest
    from public.purchase_orders po
   where po.status in ('sent', 'partly_received') and po.expected_at <= v_today and (p_store_id is null or po.store_id = p_store_id);
  if n > 0 then
    v_lines := v_lines || jsonb_build_object('group', 'stock', 'key', 'purchase_orders', 'count', n, 'oldest_at', v_oldest,
                                             'href', '/buying/orders?view=due' || coalesce('&store=' || p_store_id, ''));
  end if;
  -- Transfer sheets sent and not received yet (from or to the store).
  select count(*), min(t.sent_at) into n, v_oldest
    from public.stock_transfers t
   where t.status = 'on_the_way' and (p_store_id is null or p_store_id in (t.from_store_id, t.to_store_id));
  if n > 0 then
    v_lines := v_lines || jsonb_build_object('group', 'stock', 'key', 'transfers_on_the_way', 'count', n, 'oldest_at', v_oldest,
                                             'href', '/stock/transfers?view=on_the_way' || coalesce('&store=' || p_store_id, ''));
  end if;
  -- Transfer lines received short, not settled yet.
  select count(*), min(g.received_at) into n, v_oldest
    from core.transfer_open_gaps() g
   where p_store_id is null or p_store_id in (g.from_store_id, g.to_store_id);
  if n > 0 then
    v_lines := v_lines || jsonb_build_object('group', 'stock', 'key', 'transfer_gaps', 'count', n, 'oldest_at', v_oldest,
                                             'href', '/stock/transfers?view=gaps' || coalesce('&store=' || p_store_id, ''));
  end if;
  -- Items found out of stock while packing (the register said they were there): Stock checks, to recount.
  select count(*), min(f.created_at) into n, v_oldest
    from public.pick_failures f
   where f.kind = 'out_of_stock' and f.resolved_at is null and (p_store_id is null or f.store_id = p_store_id);
  if n > 0 then
    select f.store_id into v_store from public.pick_failures f
     where f.kind = 'out_of_stock' and f.resolved_at is null and (p_store_id is null or f.store_id = p_store_id)
     group by f.store_id order by count(*) desc, min(f.created_at) limit 1;
    v_lines := v_lines || jsonb_build_object('group', 'stock', 'key', 'packing_mismatch', 'count', n, 'oldest_at', v_oldest,
                                             'href', '/stock/checks?view=out_of_stock&store=' || v_store);
  end if;

  -- ===================================================================== Customers
  select count(*), min(t.created_at) into n, v_oldest
    from public.support_tickets t left join public.orders o on o.id = t.order_id
   where t.status not in ('resolved', 'closed') and t.first_response_at is null and t.first_response_due < v_now
     and (p_store_id is null or coalesce(t.store_id, o.store_id) = p_store_id);
  if n > 0 then
    v_lines := v_lines || jsonb_build_object('group', 'customers', 'key', 'tickets_overdue', 'count', n, 'oldest_at', v_oldest,
                                             'href', '/support?view=overdue');
  end if;
  -- messages build (0186, point 150): messages of the last 24 hours that reached no phone and went by no SMS
  -- (core.message_not_reached): Admin > Notifications > Messages in Account lists them.
  select count(*), min(x.planned_at) into n, v_oldest
    from public.notify_sends x
   where x.planned_at >= v_now - interval '24 hours' and (x.status in ('failed', 'dropped') or x.sms = 'failed')
     and core.message_not_reached(x.kind, x.status, x.error, x.sms) and (p_store_id is null or x.store_id = p_store_id);
  if n > 0 then
    v_lines := v_lines || jsonb_build_object('group', 'customers', 'key', 'messages_not_reached', 'count', n, 'oldest_at', v_oldest,
                                             'href', '/notifications?view=not_reached');
  end if;

  -- ===================================================================== Stores
  -- Paused now by the busy rule, worked out as the Store log's busy section shows it (core.store_busy; the last
  -- written state can be stale until something asks again). Since when: the last written change, when it is this.
  select count(*), min(case when w.state = b.state then w.since end) into n, v_oldest
    from public.stores s cross join lateral core.store_busy(s.id) b
    left join public.store_busy_now w on w.store_id = s.id
   where s.kind = 'dark_store' and b.state in ('paused_busy', 'paused_no_riders') and (p_store_id is null or s.id = p_store_id);
  if n > 0 then
    v_lines := v_lines || jsonb_build_object('group', 'stores', 'key', 'paused_stores', 'count', n, 'oldest_at', v_oldest,
                                             'href', '/stores/log?view=paused' || coalesce('&store=' || p_store_id, '') || '#busy');
  end if;

  -- ===================================================================== Checks (they belong to no store)
  if p_store_id is null then
    -- Pricing and margins: the city-wide values still marked "to review" (no row yet counts as to review, as
    -- the page shows it).
    select count(*), min(v.updated_at) into n, v_oldest
      from public.pricing_keys k left join public.pricing_values v on v.key = k.key and v.store_id is null
     where coalesce(v.to_review, true);
    if n > 0 then
      v_lines := v_lines || jsonb_build_object('group', 'checks', 'key', 'pricing_to_review', 'count', n, 'oldest_at', v_oldest,
                                               'href', '/pricing?view=to_review');
    end if;
    -- Account deletions past their date (the hourly job is two hours late, or something is still open) or a
    -- delivery partner's, which an admin deletes.
    select count(*), min(coalesce(d.erase_after, d.requested_at)) into n, v_oldest
      from public.account_deletions d
     where d.status = 'waiting' and (d.erase_after is null or d.erase_after < v_now - interval '2 hours');
    if n > 0 then
      v_lines := v_lines || jsonb_build_object('group', 'checks', 'key', 'deletions_stuck', 'count', n, 'oldest_at', v_oldest,
                                               'href', '/people/deletions?view=late');
    end if;
    -- Catalogue pages Cloudflare has not forgotten after the speed settings' minutes (only once a token was
    -- seen, as the purge alert: without one the pages expire after 5 minutes by themselves).
    select count(*), min(c.queued_at) into n, v_oldest
      from public.catalog_purges c cross join public.speed_settings s cross join public.catalog_purge_state st
     where c.status = 'waiting' and c.queued_at < v_now - make_interval(mins => s.purge_alert_minutes) and st.token_seen_at is not null;
    if n > 0 then
      v_lines := v_lines || jsonb_build_object('group', 'checks', 'key', 'purges_stuck', 'count', n, 'oldest_at', v_oldest,
                                               'href', '/reports/speed#purge');
    end if;
  end if;

  return v_lines;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 9. The reminders keep to themselves: their pacing and figures count reminders and admin messages only
-- ---------------------------------------------------------------------------------------------
-- The planner (latest 0180): the least time between two messages and "never the same topic twice in a row" look
-- at the last reminder or admin message, as before (an order update does not hold a reminder back).
create or replace function core.notify_plan(p_now timestamptz default now())
returns integer language plpgsql security definer set search_path = public as $$
declare
  s public.notify_settings%rowtype;
  v_local timestamp := p_now at time zone 'Asia/Kolkata';
  v_day date := (p_now at time zone 'Asia/Kolkata')::date;
  v_time time := (p_now at time zone 'Asia/Kolkata')::time;
  v_dow integer := extract(dow from p_now at time zone 'Asia/Kolkata')::integer;
  v_wk_start timestamp;
  v_wk_end timestamp;
  v_weekend boolean;
  v_fest record;
  v_cooking boolean := false;
  m public.notify_admin_messages%rowtype;
  c record;
  t public.notify_topics%rowtype;
  ph record;
  v_last public.notify_sends%rowtype;
  v_items jsonb;
  v_cand jsonb;
  v_groups text[];
  v_store_groups text[];
  v_occ text;
  v_extra jsonb;
  v_used timestamptz;
  v_best jsonb;
  v_best_used timestamptz;
  v_best_order integer;
  v_names text[];
  v_q text;
  v_n integer := 0;
  v_k integer;
  v_dish uuid;
  v_dish_name text;
  -- veg build (0180): each household customer's Vegetarian home choice.
  v_veg text;
  v_free uuid[] := core.veg_no_food();
begin
  select * into s from public.notify_settings where id;
  -- Queued and never delivered for two hours: its moment has passed.
  update public.notify_sends set status = 'dropped', error = coalesce(error, 'not delivered in time')
   where status = 'queued' and planned_at < p_now - interval '2 hours';
  if not s.is_on then
    return 0;
  end if;

  -- Admin messages: each customer once, when their store is open; finished after a day.
  for m in select * from public.notify_admin_messages where status in ('scheduled', 'sending') and send_at <= p_now order by send_at loop
    if p_now > m.send_at + interval '24 hours' then
      update public.notify_admin_messages set status = 'sent', finished_at = p_now where id = m.id;
      continue;
    end if;
    insert into public.notify_sends (user_id, store_id, admin_message_id, hook, occasion, title, body, opens, planned_at)
    select a.user_id, a.store_id, m.id, 'admin', 'admin:' || m.id, 'RationMart', m.body, m.opens, p_now
      from core.notify_message_audience(m.id) a
     where (not s.store_hours_only or core.notify_store_open(a.store_id, p_now))
       and not exists (select 1 from public.notify_sends x where x.admin_message_id = m.id and x.user_id = a.user_id);
    get diagnostics v_k = row_count;
    v_n := v_n + v_k;
    update public.notify_admin_messages
       set status = case when exists (select 1 from core.notify_message_audience(m.id) a
                                        where not exists (select 1 from public.notify_sends x where x.admin_message_id = m.id and x.user_id = a.user_id))
                         then 'sending' else 'sent' end,
           finished_at = case when exists (select 1 from core.notify_message_audience(m.id) a
                                             where not exists (select 1 from public.notify_sends x where x.admin_message_id = m.id and x.user_id = a.user_id))
                              then null else p_now end
     where id = m.id;
  end loop;

  -- The occasions now.
  v_wk_start := (v_day - ((v_dow - s.weekend_from_dow + 7) % 7)) + s.weekend_from;
  if v_wk_start > v_local then
    v_wk_start := v_wk_start - interval '7 days';
  end if;
  v_wk_end := (v_wk_start::date + ((s.weekend_to_dow - s.weekend_from_dow + 7) % 7)) + s.weekend_to;
  if v_wk_end <= v_wk_start then
    v_wk_end := v_wk_end + interval '7 days';
  end if;
  v_weekend := v_local >= v_wk_start and v_local < v_wk_end;
  select f.id, f.name, fd.day into v_fest
    from public.festivals f join public.festival_dates fd on fd.festival_id = f.id
   where f.active and fd.day between v_day and v_day + s.festival_days
   order by fd.day limit 1;
  select coalesce(bool_or(tp.time_from is null or (v_time >= tp.time_from and v_time < tp.time_to)), false) into v_cooking
    from public.notify_topics tp where tp.occasion = 'cooking' and tp.status = 'on';

  -- What each store has in stock, by item group (a phrase naming foods only where they are in).
  drop table if exists pg_temp.notify_tmp_store_groups;
  create temp table notify_tmp_store_groups on commit drop as
    select i.store_id, cg.group_key
      from public.inventory i
      join public.products p on p.id = i.product_id and p.is_active and p.orderable and not p.is_basin
      join core.notify_category_groups() cg on cg.category_id = p.category_id
     where i.listed and public.available(i) > 0
     group by i.store_id, cg.group_key;
  -- The recipe book's main ingredients as items (cooking ideas), only when a cooking topic applies now.
  drop table if exists pg_temp.notify_tmp_dishes;
  create temp table notify_tmp_dishes (dish_id uuid, name text, item_key text) on commit drop;
  if v_cooking then
    insert into notify_tmp_dishes
    select distinct d.id, d.name, case when g.id is not null then 'g:' || g.id::text else 'p:' || p.id::text end
      from core.dish_spec_matches(array(
             select row(di.id::text, di.words, di.category_slug, di.not_words, di.per_person, di.unit, di.keeps_days, false)::core.dish_spec
               from public.dish_ingredients di join public.dishes d2 on d2.id = di.dish_id
              where d2.active and not di.optional and not di.basic)) mt
      join public.dish_ingredients di on di.id::text = mt.key
      join public.dishes d on d.id = di.dish_id
      join public.products p on p.id = mt.product_id
      left join public.product_groups g on g.id = p.group_id and g.status = 'ok';
  end if;

  -- b2bhome build (0154): households from their household buying (as before), then business buyers from their
  -- own Business items, each with the topics written for them.
  for c in select a.user_id, a.store_id, 'household' as audience from core.notify_audience() a
           union all
           select b.user_id, b.store_id, 'business' from core.notify_b2b_audience() b where b.store_id is not null loop
    continue when s.store_hours_only and not core.notify_store_open(c.store_id, p_now);
    select * into v_last from public.notify_sends x
     where x.user_id = c.user_id and x.status in ('queued', 'sent')
       and x.kind in ('reminder', 'admin')  -- messages build (0186): the other messages do not pace the reminders
     order by x.planned_at desc limit 1;
    continue when v_last.id is not null and v_last.planned_at > p_now - make_interval(hours => s.min_gap_hours);
    v_veg := case when c.audience = 'household' then core.veg_mode(c.user_id) else 'off' end;

    -- The open window items, in stock at the store, the soonest due first (a business: its own learnt
    -- Business items, never its type's estimate).
    if c.audience = 'business' then
      select coalesce(jsonb_agg(jsonb_build_object('key', h.item_key, 'group', h.group_key, 'product', x.pid,
                                                   'opened', h.window_opens_at) order by h.due_at), '[]'::jsonb)
        into v_items
        from public.b2b_item_patterns h
        cross join lateral (select core.notify_item_product(c.store_id, h.item_key, h.product_id) as pid) x
       where h.user_id = c.user_id and h.source = 'own' and h.status in ('waiting', 'open') and h.window_opens_at <= p_now and p_now <= h.stops_at
         and x.pid is not null;
    else
      -- veg build (0180): a vegetarian home's veg items first (named and opened first), or only veg items.
      select coalesce(jsonb_agg(jsonb_build_object('key', h.item_key, 'group', h.group_key, 'product', x.pid,
                                                   'opened', h.window_opens_at)
                                order by (v_veg = 'bottom' and core.veg_not(vp.is_veg, vp.category_id, v_free)), h.due_at), '[]'::jsonb)
        into v_items
        from public.notify_habits h
        cross join lateral (select core.notify_item_product(c.store_id, h.item_key, h.product_id) as pid) x
        left join public.products vp on vp.id = x.pid
       where h.user_id = c.user_id and h.status in ('waiting', 'open') and h.window_opens_at <= p_now and p_now <= h.stops_at
         and x.pid is not null
         and (v_veg <> 'hide' or not core.veg_not(vp.is_veg, vp.category_id, v_free));
    end if;
    v_store_groups := array(select g.group_key from notify_tmp_store_groups g where g.store_id = c.store_id);
    v_best := null;

    for t in select * from public.notify_topics tp where tp.status = 'on' and tp.audience = c.audience order by tp.sort_order, tp.key loop
      v_occ := null;
      v_cand := null;
      v_extra := '{}'::jsonb;
      case t.occasion
        when 'month' then
          if extract(day from v_day) <= s.month_days then
            v_occ := 'month:' || to_char(v_day, 'YYYY-MM');
            v_cand := '[]'::jsonb;
          end if;
        when 'morning' then
          if v_time >= s.morning_from and v_time < s.morning_to then
            v_occ := 'morning:' || v_day;
          end if;
        when 'weekend' then
          if v_weekend then
            v_occ := 'weekend:' || v_wk_start::date;
          end if;
        when 'dates' then
          if core.notify_in_dates(v_day, t.date_from, t.date_to) and (t.time_from is null or (v_time >= t.time_from and v_time < t.time_to)) then
            v_occ := t.key || ':' || to_char(v_day, 'IYYY-IW');
          end if;
        when 'festival' then
          if v_fest.id is not null then
            v_occ := 'festival:' || v_fest.id || ':' || v_fest.day;
            v_extra := jsonb_build_object('festival_id', v_fest.id, 'festival', v_fest.name);
          end if;
        when 'store_news' then
          -- New stock at the store since the window opened (today at most) for a window item.
          v_occ := 'store_news:' || v_day;
          select coalesce(jsonb_agg(x), '[]'::jsonb) into v_cand
            from jsonb_array_elements(v_items) x
           where exists (select 1 from public.stock_movements sm join public.products mp on mp.id = sm.product_id
                          where sm.store_id = c.store_id and sm.kind in ('intake', 'transfer_in') and sm.quantity > 0
                            and sm.created_at >= greatest((x->>'opened')::timestamptz, p_now - interval '24 hours') and sm.created_at <= p_now
                            and case when left(x->>'key', 2) = 'g:' then mp.group_id = substr(x->>'key', 3)::uuid
                                     else mp.id = substr(x->>'key', 3)::uuid end);
        when 'cooking' then
          if t.time_from is null or (v_time >= t.time_from and v_time < t.time_to) then
            select d.dish_id, d.name, jsonb_agg(x) as items into v_dish, v_dish_name, v_cand
              from notify_tmp_dishes d
              join jsonb_array_elements(v_items) x on x->>'key' = d.item_key
              join public.dishes dd on dd.id = d.dish_id
             where v_veg <> 'hide' or dd.is_veg
             group by d.dish_id, d.name, dd.is_veg
             order by (v_veg = 'bottom' and not dd.is_veg), count(*) desc, d.name limit 1;
            if v_cand is not null then
              v_occ := 'cooking:' || to_char(v_day, 'IYYY-IW');
              v_extra := jsonb_build_object('dish_id', v_dish, 'dish', v_dish_name);
            end if;
          end if;
      end case;
      continue when v_occ is null;
      if v_cand is null then
        v_cand := v_items;
      end if;
      -- Only the item groups the topic may mention.
      if cardinality(t.mentions) > 0 then
        select coalesce(jsonb_agg(x), '[]'::jsonb) into v_cand from jsonb_array_elements(v_cand) x where x->>'group' = any (t.mentions);
      end if;
      if not s.group_items and jsonb_array_length(v_cand) > 1 then
        v_cand := jsonb_build_array(v_cand->0);
      end if;
      -- A reason about this customer's items, except the month (for everyone).
      continue when t.occasion <> 'month' and jsonb_array_length(v_cand) = 0;
      continue when s.no_same_hook and v_last.hook = t.key;
      continue when (select count(*) from public.notify_sends x
                      where x.user_id = c.user_id and x.occasion = v_occ and x.status in ('queued', 'sent')) >= s.per_occasion;
      v_groups := array(select distinct x->>'group' from jsonb_array_elements(v_cand) x where x->>'group' is not null);
      -- An approved sentence that is true here: its words can be filled, and the foods it names are in
      -- (for store news: in today's new stock); the one this customer had least, never the last one.
      select p.* into ph
        from public.notify_phrases p
       where p.topic_id = t.id and p.status = 'approved'
         and (position('{festival}' in p.body) = 0 or v_extra ? 'festival')
         and (position('{dish}' in p.body) = 0 or v_extra ? 'dish')
         and (position('{items}' in p.body) = 0 or cardinality(v_groups) > 0)
         and (cardinality(p.names) = 0
              or (t.occasion = 'store_news' and p.names <@ v_groups)
              or (t.occasion <> 'store_news' and p.names <@ v_store_groups and (t.occasion = 'month' or p.names && v_groups)))
       order by (select count(*) from public.notify_sends x where x.user_id = c.user_id and x.phrase_id = p.id),
                (p.id is not distinct from v_last.phrase_id), p.created_at, p.body
       limit 1;
      continue when not found;
      select max(x.planned_at) into v_used from public.notify_sends x where x.user_id = c.user_id and x.hook = t.key;
      if v_best is null or coalesce(v_used, '-infinity') < coalesce(v_best_used, '-infinity')
         or (coalesce(v_used, '-infinity') = coalesce(v_best_used, '-infinity') and t.sort_order < v_best_order) then
        v_best := jsonb_build_object('topic', t.id, 'hook', t.key, 'opens', t.opens, 'occasion', v_occ, 'items', v_cand, 'groups', to_jsonb(v_groups),
                                     'extra', v_extra, 'phrase', ph.id, 'body', ph.body, 'names', to_jsonb(ph.names));
        v_best_used := v_used;
        v_best_order := t.sort_order;
      end if;
    end loop;
    continue when v_best is null;

    -- The words for {items}: the groups of the items, the soonest due first (three at most).
    v_names := array(select g.phrase
                       from (select x->>'group' as gk, min(o) as o from jsonb_array_elements(v_best->'items') with ordinality e(x, o)
                              where x->>'group' is not null group by x->>'group') q
                       join public.notify_item_groups g on g.key = q.gk
                      order by q.o limit 3);
    -- The word a tap searches for: the first food the sentence names, else the first item's group.
    select g.search_word into v_q
      from public.notify_item_groups g
     where g.key = coalesce((select n from jsonb_array_elements_text(v_best->'names') n limit 1),
                            (select x->>'group' from jsonb_array_elements(v_best->'items') x where x->>'group' is not null limit 1));
    insert into public.notify_sends (user_id, store_id, topic_id, phrase_id, hook, occasion, item_keys, product_ids, title, body, opens, planned_at)
    values (c.user_id, c.store_id, (v_best->>'topic')::uuid, (v_best->>'phrase')::uuid, v_best->>'hook', v_best->>'occasion',
            array(select x->>'key' from jsonb_array_elements(v_best->'items') x),
            array(select (x->>'product')::uuid from jsonb_array_elements(v_best->'items') x limit 8),
            'RationMart',
            core.notify_fill(v_best->>'body', core.notify_join(v_names), v_best->'extra'->>'festival', v_best->'extra'->>'dish'),
            case v_best->>'opens'
              when 'monthly' then jsonb_build_object('kind', 'monthly')
              when 'festival' then jsonb_build_object('kind', 'festival', 'festival_id', v_best->'extra'->>'festival_id')
              when 'dish' then jsonb_build_object('kind', 'dish', 'dish_id', v_best->'extra'->>'dish_id')
              else jsonb_strip_nulls(jsonb_build_object('kind', 'search', 'q', v_q,
                     'ready', to_jsonb(array(select x->>'product' from jsonb_array_elements(v_best->'items') x limit 8))))
            end
            -- A business's message opens the Business section at its shop.
            || case when c.audience = 'business' then jsonb_build_object('section', 'b2b') else '{}'::jsonb end,
            p_now);
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

-- As 0143, counting reminders and admin messages only (order updates and the other messages are not its figures).
create or replace function public.admin_notifier_overview(p_from date, p_to date, p_store uuid default null, p_topic uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_from timestamptz := (coalesce(p_from, (now() at time zone 'Asia/Kolkata')::date - 6)::timestamp) at time zone 'Asia/Kolkata';
  v_to timestamptz := ((coalesce(p_to, (now() at time zone 'Asia/Kolkata')::date) + 1)::timestamp) at time zone 'Asia/Kolkata';
  v_ids uuid[];
begin
  perform core.notify_admin_only();
  v_ids := array(select x.id from public.notify_sends x
                  where x.kind in ('reminder', 'admin')  -- messages build (0186): the reminders' figures only
                    and x.planned_at >= v_from and x.planned_at < v_to and (p_store is null or x.store_id = p_store)
                    and (p_topic is null or x.topic_id = p_topic));
  return jsonb_build_object(
    'totals', core.notify_counts(v_ids) || jsonb_build_object(
       'in_window', (select count(distinct h.user_id) from public.notify_habits h
                      where h.status in ('waiting', 'open') and h.window_opens_at <= now() and now() <= h.stops_at
                        and (p_store is null or core.notify_customer_store(h.user_id) = p_store)),
       'phones', (select count(distinct t.user_id) from public.push_tokens t join public.profiles pr on pr.id = t.user_id and pr.role = 'customer'
                   where p_store is null or core.notify_customer_store(t.user_id) = p_store),
       'admin_messages', (select count(distinct x.admin_message_id) from public.notify_sends x where x.id = any (v_ids) and x.admin_message_id is not null)),
    'by_topic', coalesce((select jsonb_agg(jsonb_build_object('topic_id', t.id, 'name', t.name, 'key', t.key, 'occasion', t.occasion)
                                   || core.notify_counts(array(select x.id from public.notify_sends x where x.id = any (v_ids) and x.topic_id = t.id))
                                   order by t.sort_order, t.name)
                            from public.notify_topics t where p_topic is null or t.id = p_topic), '[]'::jsonb),
    'admin', core.notify_counts(array(select x.id from public.notify_sends x where x.id = any (v_ids) and x.admin_message_id is not null)),
    'back_in_stock', (select count(*) from public.stock_alerts a where a.back_at >= v_from and a.back_at < v_to and (p_store is null or a.store_id = p_store)),
    'by_store', coalesce((select jsonb_agg(jsonb_build_object('store_id', st.id, 'name', st.name, 'kind', st.kind, 'opens_at', st.opens_at, 'closes_at', st.closes_at,
                                   'in_window', (select count(distinct h.user_id) from public.notify_habits h
                                                  where h.status in ('waiting', 'open') and h.window_opens_at <= now() and now() <= h.stops_at
                                                    and core.notify_customer_store(h.user_id) = st.id),
                                   -- Admin messages that waited for the store to open (a quarter of an hour or more).
                                   'held', (select count(*) from public.notify_sends x join public.notify_admin_messages m on m.id = x.admin_message_id
                                             where x.id = any (v_ids) and x.store_id = st.id and x.planned_at > m.send_at + interval '15 minutes'))
                                   || core.notify_counts(array(select x.id from public.notify_sends x where x.id = any (v_ids) and x.store_id = st.id))
                                   order by st.name)
                            from public.stores st
                           where coalesce(st.kind, '') <> 'retailer' and (p_store is null or st.id = p_store)
                             and exists (select 1 from public.notify_sends x where x.id = any (v_ids) and x.store_id = st.id)), '[]'::jsonb),
    'days', coalesce((select jsonb_agg(jsonb_build_object('day', d.day, 'sent', d.sent, 'opened', d.opened) order by d.day)
                        from (select (x.planned_at at time zone 'Asia/Kolkata')::date as day,
                                     count(*) filter (where x.status = 'sent') as sent, count(*) filter (where x.opened_at is not null) as opened
                                from public.notify_sends x where x.id = any (v_ids) group by 1) d), '[]'::jsonb));
end;
$$;

-- As 0143: Serving now's sent, opened and queued are the reminders' and admin messages'.
create or replace function public.admin_notifier_serving(p_store uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  s public.notify_settings%rowtype;
  v_now timestamptz := now();
  v_day date := (now() at time zone 'Asia/Kolkata')::date;
  v_today timestamptz := ((now() at time zone 'Asia/Kolkata')::date)::timestamp at time zone 'Asia/Kolkata';
  v_next jsonb := '[]'::jsonb;
  t public.notify_topics%rowtype;
  v_at timestamptz;
  v_local timestamp;
  v_wk timestamp;
  w record;
begin
  perform core.notify_admin_only();
  select * into s from public.notify_settings where id;
  drop table if exists pg_temp.notify_tmp_windows;
  create temp table notify_tmp_windows on commit drop as
    select h.user_id, core.notify_customer_store(h.user_id) as store_id, array_agg(distinct h.group_key) filter (where h.group_key is not null) as groups,
           count(*) as items
      from public.notify_habits h
     where h.status in ('waiting', 'open') and h.window_opens_at <= v_now and v_now <= h.stops_at
     group by h.user_id;
  delete from notify_tmp_windows where store_id is null or (p_store is not null and store_id <> p_store);
  -- When each topic next applies (today or within a day); store news waits for new stock.
  for t in select * from public.notify_topics tp where tp.status = 'on' order by tp.sort_order loop
    v_local := v_now at time zone 'Asia/Kolkata';
    v_at := case t.occasion
      when 'morning' then case when v_local::time < s.morning_to then greatest(v_now, (v_day + s.morning_from) at time zone 'Asia/Kolkata')
                               else ((v_day + 1) + s.morning_from) at time zone 'Asia/Kolkata' end
      when 'month' then case when extract(day from v_day) <= s.month_days then v_now end
      when 'festival' then case when exists (select 1 from public.festivals f join public.festival_dates fd on fd.festival_id = f.id
                                              where f.active and fd.day between v_day and v_day + s.festival_days) then v_now end
      when 'dates' then case when core.notify_in_dates(v_day, t.date_from, t.date_to)
                             then greatest(v_now, coalesce((v_day + t.time_from) at time zone 'Asia/Kolkata', v_now)) end
      when 'cooking' then case when t.time_from is null then v_now
                               when v_local::time < t.time_to then greatest(v_now, (v_day + t.time_from) at time zone 'Asia/Kolkata')
                               else ((v_day + 1) + t.time_from) at time zone 'Asia/Kolkata' end
      else null end;
    if t.occasion = 'weekend' then
      v_wk := (v_day - ((extract(dow from v_day)::integer - s.weekend_from_dow + 7) % 7)) + s.weekend_from;
      v_at := case when v_wk at time zone 'Asia/Kolkata' <= v_now
                     and v_now < ((v_wk::date + ((s.weekend_to_dow - s.weekend_from_dow + 7) % 7)) + s.weekend_to) at time zone 'Asia/Kolkata' then v_now
                   when (v_wk + interval '7 days') at time zone 'Asia/Kolkata' <= v_now + interval '1 day' then (v_wk + interval '7 days') at time zone 'Asia/Kolkata'
                   when v_wk at time zone 'Asia/Kolkata' > v_now and v_wk at time zone 'Asia/Kolkata' <= v_now + interval '1 day' then v_wk at time zone 'Asia/Kolkata'
              end;
    end if;
    continue when t.occasion <> 'store_news' and (v_at is null or v_at > v_now + interval '1 day');
    for w in
      select st.id, st.name, count(*) as customers,
             (select array_agg(distinct gk) from notify_tmp_windows w2 cross join unnest(w2.groups) gk
               where w2.store_id = st.id and (cardinality(t.mentions) = 0 or gk = any (t.mentions))) as groups
        from notify_tmp_windows nw join public.stores st on st.id = nw.store_id
       where t.occasion = 'month' or cardinality(t.mentions) = 0 or nw.groups && t.mentions
       group by st.id, st.name
       order by st.name
    loop
      v_next := v_next || jsonb_build_object('at', v_at, 'topic', t.name, 'topic_key', t.key, 'store_id', w.id, 'store', w.name,
                  'customers', w.customers,
                  'groups', coalesce((select jsonb_agg(g.label order by g.sort_order) from public.notify_item_groups g where g.key = any (w.groups)), '[]'::jsonb),
                  'phrase', (select p.body from public.notify_phrases p where p.topic_id = t.id and p.status = 'approved' order by p.created_at, p.id limit 1),
                  'status', case when not s.is_on then 'paused'
                                 when t.occasion = 'store_news' then 'waiting_stock'
                                 when s.store_hours_only and not core.notify_store_open(w.id, coalesce(v_at, v_now)) then 'held'
                                 else 'scheduled' end);
    end loop;
  end loop;
  return jsonb_build_object(
    'on', s.is_on,
    'windows_customers', (select count(*) from notify_tmp_windows),
    'windows_items', (select coalesce(sum(items), 0) from notify_tmp_windows),
    'sent_today', (select count(*) from public.notify_sends x where x.kind in ('reminder', 'admin') and x.status = 'sent' and x.planned_at >= v_today and (p_store is null or x.store_id = p_store)),
    'opened_today', (select count(*) from public.notify_sends x where x.kind in ('reminder', 'admin') and x.opened_at is not null and x.planned_at >= v_today and (p_store is null or x.store_id = p_store)),
    'queued', (select count(*) from public.notify_sends x where x.kind in ('reminder', 'admin') and x.status = 'queued' and (p_store is null or x.store_id = p_store)),
    'held', (select count(*) from notify_tmp_windows nw where s.store_hours_only and not core.notify_store_open(nw.store_id, v_now)),
    'next', v_next);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 10. Who may call what (as in 0062: nothing without a login; each function checks the caller itself)
-- ---------------------------------------------------------------------------------------------
revoke execute on function core.messages_keep_days(), core.message_shown(text, text), core.message_not_reached(text, text, text, text),
  core.purge_account_messages() from public, anon, authenticated;
revoke execute on function public.message_add(uuid, text, text, text, uuid, uuid, boolean, uuid) from public, anon, authenticated;
grant execute on function public.message_add(uuid, text, text, text, uuid, uuid, boolean, uuid) to service_role;
revoke execute on function public.my_messages(timestamptz, integer), public.my_messages_unread(),
  public.admin_account_messages(date, date, uuid), public.admin_set_account_messages_settings(integer) from public, anon;
grant execute on function public.my_messages(timestamptz, integer), public.my_messages_unread(),
  public.admin_account_messages(date, date, uuid), public.admin_set_account_messages_settings(integer) to authenticated;
