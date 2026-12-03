-- 0146 (review rv-notify, 3 Dec 2026): fixes in the notifier (0143) and the waitlist without a login
-- (0139) found in review.
--
-- 1. Admin messages may mention a price or an offer (they alone may), but went to every customer
--    with the app, also those who never said yes to offers (Account > Notifications "Offers", off
--    until the customer turns it on: 0133, DPDP Act; core.offers_due is the rule for any sender of
--    offers). Now an admin message that mentions a price or an offer reaches only customers whose
--    Offers choice allows one now (weekly or daily, as core.offers_due counts it); messages without
--    one are unchanged. The stored reach counts the same people.
-- 2. "Leave out customers who set Offers to Off" (Rules, off by default) read a customer with no saved
--    choice as "weekly", while Account shows them Off (the default since 0133): now Off.
-- 3. An admin message's audience needs its store, section or category: without one (or once the store
--    or category was deleted: on delete set null) the message went to every customer.
-- 4. An admin message is sent as written, so {items}, {festival} and {dish} are refused there (they
--    passed the check and reached phones as "{items}").
-- 5. Speed: learning every customer's 400 days of orders took about 8 ms a customer every hour
--    (80 s for 10,000 customers measured here). Now everyone is learnt once a night, and hourly only
--    customers with a new delivery; saving the window rules no longer learns everyone inside the
--    admin's request (it ran past the request time limit with a few thousand customers, so the rules
--    could not be saved): the next run of the notifier does it. An index for the phrase figures.
-- 6. Deleting an account also deletes that phone number's sign-ups on the waitlist without a login
--    (0139), which hold a number, not an account, so the erase never reached them.
--
-- New: core.notify_is_offer, core.notify_message_audience, core.notify_admin_problems,
-- core.notify_refresh_status; column notify_state.full_learned_at; index notify_sends_phrase_idx.
-- Replaced (latest 0143): core.notify_audience, core.notify_plan, public.run_notifier,
-- public.admin_notifier_save_rules, public.admin_notifier_send_message, public.notify_phrase_check.
-- Replaced (latest 0127): core.account_erase.

-- ---------------------------------------------------------------------------------------------
-- 1-3. Who an admin message reaches
-- ---------------------------------------------------------------------------------------------
-- A customer with no saved choice has Offers off (0133), so "Leave out customers who set Offers to
-- Off" leaves them out too.
create or replace function core.notify_audience(p_store uuid default null, p_section text default null, p_category uuid default null)
returns table (user_id uuid, store_id uuid) language sql stable security definer set search_path = public as $$
  with c as (
    select pr.id as user_id, core.notify_customer_store(pr.id) as store_id
      from public.profiles pr
     where pr.role = 'customer' and exists (select 1 from public.push_tokens t where t.user_id = pr.id)
       and (not (select s.skip_offers_off from public.notify_settings s where s.id)
            or coalesce((select np.offers from public.notification_prefs np where np.user_id = pr.id), 'off') <> 'off')
  )
  select c.user_id, c.store_id from c
   where c.store_id is not null
     and (p_store is null or c.store_id = p_store)
     and (p_section is null or exists (select 1 from public.orders o where o.user_id = c.user_id and o.channel = p_section
                                          and o.status = 'delivered' and o.created_at > now() - interval '180 days'))
     and (p_category is null or exists (
           select 1 from public.orders o join public.order_items oi on oi.order_id = o.id join public.products p on p.id = oi.product_id
            where o.user_id = c.user_id and o.status = 'delivered' and o.created_at > now() - interval '180 days'
              and p.category_id in (select core.category_subtree((select cat.slug from public.categories cat where cat.id = p_category)))));
$$;

-- Plans the messages due at p_now and queues them (notify_sends, status queued); returns how many.
-- Admin messages first (store hours kept, pacing not applied: an admin chose to send them), then one
-- message at most per customer: the topic that applies now and was used least recently for them.

-- A sentence that mentions a price or an offer (the same words core.notify_phrase_problems refuses
-- outside admin messages).
create or replace function core.notify_is_offer(p_body text)
returns boolean language sql immutable set search_path = pg_catalog as $$
  select position('₹' in l) > 0 or l ~ '(^|[^a-z])rs\.?\s*\d' or l ~ '\d+\s*%'
         or l ~ '(^|[^a-z])(offer|offers|discount|discounts|sale|cashback|coupon|coupons|free|cheap|cheaper|deal|deals|price|prices)($|[^a-z])'
    from (select lower(btrim(regexp_replace(coalesce(p_body, ''), '\s+', ' ', 'g'))) as l) x;
$$;

-- The customers one admin message reaches: its audience (which needs its store, section or category),
-- and for a message with a price or an offer only customers whose Offers choice allows one now
-- (core.offers_due, from the last such message they were sent).
create or replace function core.notify_message_audience(p_message uuid)
returns table (user_id uuid, store_id uuid) language sql stable security definer set search_path = public as $$
  select a.user_id, a.store_id
    from public.notify_admin_messages m
    cross join lateral core.notify_audience(case when m.audience = 'store' then m.store_id end,
                                            case when m.audience = 'section' then m.section end,
                                            case when m.audience = 'category' then m.category_id end) a
   where m.id = p_message
     and case m.audience when 'all' then true when 'store' then m.store_id is not null
                         when 'section' then m.section is not null when 'category' then m.category_id is not null else false end
     and case when not core.notify_is_offer(m.body) then true
              else core.offers_due(a.user_id, (select max(x.planned_at) from public.notify_sends x
                                                 join public.notify_admin_messages o on o.id = x.admin_message_id
                                                where x.user_id = a.user_id and x.admin_message_id <> m.id
                                                  and x.status in ('queued', 'sent') and core.notify_is_offer(o.body))) end;
$$;

-- The planner (latest 0143), with admin messages going to core.notify_message_audience.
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

  for c in select a.user_id, a.store_id from core.notify_audience() a loop
    continue when s.store_hours_only and not core.notify_store_open(c.store_id, p_now);
    select * into v_last from public.notify_sends x
     where x.user_id = c.user_id and x.status in ('queued', 'sent') order by x.planned_at desc limit 1;
    continue when v_last.id is not null and v_last.planned_at > p_now - make_interval(hours => s.min_gap_hours);

    -- The open window items, in stock at the store, the soonest due first.
    select coalesce(jsonb_agg(jsonb_build_object('key', h.item_key, 'group', h.group_key, 'product', x.pid,
                                                 'opened', h.window_opens_at) order by h.due_at), '[]'::jsonb)
      into v_items
      from public.notify_habits h
      cross join lateral (select core.notify_item_product(c.store_id, h.item_key, h.product_id) as pid) x
     where h.user_id = c.user_id and h.status in ('waiting', 'open') and h.window_opens_at <= p_now and p_now <= h.stops_at
       and x.pid is not null;
    v_store_groups := array(select g.group_key from notify_tmp_store_groups g where g.store_id = c.store_id);
    v_best := null;

    for t in select * from public.notify_topics tp where tp.status = 'on' order by tp.sort_order, tp.key loop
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
             group by d.dish_id, d.name
             order by count(*) desc, d.name limit 1;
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
            end,
            p_now);
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 4. Admin messages are sent as written
-- ---------------------------------------------------------------------------------------------
create or replace function core.notify_admin_problems(p_body text)
returns text[] language sql immutable set search_path = pg_catalog as $$
  select core.notify_phrase_problems(p_body, true)
         || case when coalesce(p_body, '') ~ '[{}]'
                 then array['An admin message is sent as written: write the words instead of {items}, {festival} or {dish}.']
                 else '{}'::text[] end;
$$;

-- The check as the Console shows it while typing (latest 0143): admin messages with the rule above.
create or replace function public.notify_phrase_check(p_body text, p_admin boolean default false)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v text[];
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  v := case when coalesce(p_admin, false) then core.notify_admin_problems(p_body) else core.notify_phrase_problems(p_body, false) end;
  return jsonb_build_object('ok', cardinality(v) = 0, 'problems', to_jsonb(v), 'names', to_jsonb(core.notify_phrase_groups(p_body)));
end;
$$;

create or replace function public.admin_notifier_send_message(p jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_body text := btrim(regexp_replace(coalesce(p->>'body', ''), '\s+', ' ', 'g'));
  v_opens jsonb := coalesce(p->'opens', '{"kind": "home"}'::jsonb);
  v_kind text := v_opens->>'kind';
  v_at timestamptz;
  v_id uuid;
  v_store uuid := nullif(p->>'store_id', '')::uuid;
  v_section text := nullif(p->>'section', '');
  v_category uuid := nullif(p->>'category_id', '')::uuid;
  v_audience text;
begin
  perform core.notify_admin_only();
  if cardinality(core.notify_admin_problems(v_body)) > 0 then
    raise exception 'PHRASE_FAILS_CHECK' using errcode = 'P0001';
  end if;
  -- rv-notify (0146): the audience needs its store, section or category (without one it read as
  -- every customer).
  v_audience := coalesce(nullif(p->>'audience', ''), 'all');
  if v_audience not in ('all', 'store', 'section', 'category')
     or (v_audience = 'store' and (v_store is null or not exists (select 1 from public.stores where id = v_store)))
     or (v_audience = 'section' and coalesce(v_section, '') not in ('ten_min', 'two_day'))
     or (v_audience = 'category' and (v_category is null or not exists (select 1 from public.categories where id = v_category))) then
    raise exception 'BAD_AUDIENCE' using errcode = 'P0001';
  end if;
  v_store := case when v_audience = 'store' then v_store end;
  v_section := case when v_audience = 'section' then v_section end;
  v_category := case when v_audience = 'category' then v_category end;
  if v_kind is null or v_kind not in ('search', 'category', 'product', 'festival', 'dish', 'monthly', 'home')
     or (v_kind = 'search' and length(btrim(coalesce(v_opens->>'q', ''))) < 2)
     or (v_kind in ('category', 'product') and coalesce(v_opens->>'slug', '') = '')
     or (v_kind = 'festival' and not exists (select 1 from public.festivals where id::text = v_opens->>'festival_id'))
     or (v_kind = 'dish' and not exists (select 1 from public.dishes where id::text = v_opens->>'dish_id')) then
    raise exception 'BAD_DESTINATION' using errcode = 'P0001';
  end if;
  begin
    v_at := coalesce(nullif(p->>'send_at', '')::timestamptz, now());
  exception when others then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end;
  if v_at < now() - interval '5 minutes' or v_at > now() + interval '60 days' then
    raise exception 'BAD_TIME' using errcode = 'P0001';
  end if;
  insert into public.notify_admin_messages (body, audience, store_id, section, category_id, opens, send_at, reach, created_by)
  values (v_body, v_audience, v_store, v_section, v_category,
          jsonb_strip_nulls(jsonb_build_object('kind', v_kind, 'q', nullif(btrim(v_opens->>'q'), ''), 'slug', v_opens->>'slug',
                                               'festival_id', v_opens->>'festival_id', 'dish_id', v_opens->>'dish_id', 'label', v_opens->>'label')),
          v_at, 0, auth.uid())
  returning id into v_id;
  -- The reach as the notifier will count it (a message with a price or an offer: only customers who said yes to offers).
  update public.notify_admin_messages set reach = (select count(*) from core.notify_message_audience(v_id)) where id = v_id;
  perform core.notify_log(case when v_at > now() + interval '1 minute' then 'message_scheduled' else 'message_sent' end, null, null, v_id, null,
                          jsonb_build_object('body', v_body, 'send_at', v_at));
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 5. Learning: everyone at night, hourly only who had a delivery
-- ---------------------------------------------------------------------------------------------
alter table public.notify_state add column if not exists full_learned_at timestamptz;

-- The windows that opened or stopped since the last learning (no orders read).
create or replace function core.notify_refresh_status(p_now timestamptz)
returns integer language plpgsql security definer set search_path = public as $$
declare
  n integer;
begin
  update public.notify_habits h
     set status = case when p_now > h.stops_at then 'stopped' when p_now >= h.window_opens_at then 'open' else 'waiting' end
   where h.status in ('waiting', 'open')
     and h.status <> case when p_now > h.stops_at then 'stopped' when p_now >= h.window_opens_at then 'open' else 'waiting' end;
  get diagnostics n = row_count;
  return n;
end;
$$;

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
    perform core.notify_refresh_status(p_now);
    update public.notify_state set learned_at = p_now where id;
  end if;
  v_planned := core.notify_plan(p_now);
  update public.notify_state set planned_at = p_now where id;
  loop
    with b as (
      select x.id from public.notify_sends x where x.status = 'queued' and x.posted_at is null order by x.planned_at limit 50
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


create or replace function public.admin_notifier_save_rules(p_rules jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v public.notify_settings%rowtype;
begin
  perform core.notify_admin_only();
  begin
    select * into v from jsonb_populate_record((select s from public.notify_settings s where s.id), p_rules);
    update public.notify_settings set
      is_on = v.is_on, min_buys = v.min_buys, window_days = v.window_days, habit_factor = v.habit_factor, pack_adjust = v.pack_adjust,
      per_occasion = v.per_occasion, min_gap_hours = v.min_gap_hours, no_same_hook = v.no_same_hook, group_items = v.group_items,
      store_hours_only = v.store_hours_only, morning_from = v.morning_from, morning_to = v.morning_to,
      weekend_from_dow = v.weekend_from_dow, weekend_from = v.weekend_from, weekend_to_dow = v.weekend_to_dow, weekend_to = v.weekend_to,
      month_days = v.month_days, festival_days = v.festival_days, monthly_recent_days = v.monthly_recent_days, skip_offers_off = v.skip_offers_off,
      updated_at = now(), updated_by = auth.uid()
     where id;
  exception when check_violation or not_null_violation or numeric_value_out_of_range or invalid_text_representation
            or invalid_datetime_format or datetime_field_overflow then
    raise exception 'BAD_RULES' using errcode = 'P0001';
  end;
  -- The window rules changed: everyone is learnt again by the next run of the notifier (within 10
  -- minutes). rv-notify (0146): learning everyone here, inside the admin's own request, ran past the
  -- request time limit with a few thousand customers, and the rules were then not saved at all.
  if p_rules ?| array['min_buys', 'window_days', 'habit_factor', 'pack_adjust'] then
    update public.notify_state set learned_at = null where id;
  end if;
  return public.admin_notifier();
end;
$$;

-- The phrase library's figures and "already sent" read the sends by phrase.
create index if not exists notify_sends_phrase_idx on public.notify_sends (phrase_id) where phrase_id is not null;

-- ---------------------------------------------------------------------------------------------
-- 6. Deleting an account (latest 0127): also the waitlist without a login for that number
-- ---------------------------------------------------------------------------------------------
create or replace function core.account_erase(p_user uuid, p_by uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_profile public.profiles%rowtype;
  v_kind text;
  v_erased jsonb := '{}'::jsonb;
  v_kept jsonb;
  v_n integer;
  v_auth boolean := true;
  v_set text;
  r record;
  -- Kept: money, orders, the B2B buyer's tax details, ratings, staff tables, and tables handled below.
  v_keep text[] := array['profiles', 'customer_dues', 'business_profiles', 'coupons', 'order_ratings', 'delivery_ratings',
                         'owners', 'store_members', 'support_agents', 'admin_auto_work', 'two_step_resets', 'photo_requests'];
begin
  select * into v_profile from public.profiles where id = p_user for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  v_kind := coalesce(core.account_kind(p_user), 'customer');

  if v_kind = 'customer' then
    -- The AI's readings of the person's handwritten lists hold their words, whoever asked for the
    -- reading (often the store): the text goes, the counts stay (0127). Before the lists themselves
    -- go, so the readings of deleted lists are found too.
    update public.ai_recommendations a
       set input_summary = null, output = null, final_output = null, text_deleted_at = coalesce(a.text_deleted_at, now())
     where a.subject_type = 'photo_request'
       and a.subject_id in (select pr.id::text from public.photo_requests pr where pr.user_id = p_user)
       and (a.input_summary is not null or a.output is not null or a.final_output is not null);
    get diagnostics v_n = row_count;
    if v_n > 0 then v_erased := v_erased || jsonb_build_object('photo_readings', v_n); end if;
    -- Photo orders that never became an order go; those that did keep their photos with the bill.
    delete from public.photo_requests pr where pr.user_id = p_user and not exists (select 1 from public.orders o where o.photo_request_id = pr.id);
    get diagnostics v_n = row_count;
    if v_n > 0 then v_erased := v_erased || jsonb_build_object('photo_requests', v_n); end if;
    -- Kept photo orders (they became orders): the customer's note and what was agreed on the
    -- store's confirmation call (0121) are the person's own words, so they go.
    update public.photo_requests set note = null, agreed_note = null
     where user_id = p_user and (note is not null or agreed_note is not null);
    get diagnostics v_n = row_count;
    if v_n > 0 then v_erased := v_erased || jsonb_build_object('photo_request_notes', v_n); end if;
    -- The words the store read from the kept lists (the lines themselves stay with the bill).
    update public.photo_request_lines l set written = null
      from public.photo_requests pr
     where pr.id = l.request_id and pr.user_id = p_user and l.written is not null;
    get diagnostics v_n = row_count;
    if v_n > 0 then v_erased := v_erased || jsonb_build_object('photo_request_lines', v_n); end if;
    -- The calls and messages on the person's photo orders (0121): the messages both ways and the
    -- call outcomes' notes hold the person's words, so the rows go (the loop below would remove them
    -- by user_id too; doing it here keeps it true if that column ever changes).
    delete from public.photo_request_events where user_id = p_user;
    get diagnostics v_n = row_count;
    if v_n > 0 then v_erased := v_erased || jsonb_build_object('photo_request_events', v_n); end if;
    -- Shopping history (views, searches, cart changes).
    delete from public.analytics_events where user_id = p_user;
    get diagnostics v_n = row_count;
    if v_n > 0 then v_erased := v_erased || jsonb_build_object('analytics_events', v_n); end if;
    -- Everything else that belongs only to the person (it would go with the profile): addresses, cart,
    -- preferences, pairings, stock alerts, plans, reviews, push tokens, waitlists, sign-ups, and tables
    -- added later that point to the person the same way.
    for r in
      select c.conrelid::regclass::text as tbl, a.attname::text as col
        from pg_constraint c
        join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
       where c.contype = 'f' and c.confdeltype = 'c' and array_length(c.conkey, 1) = 1
         and c.confrelid in ('public.profiles'::regclass, 'auth.users'::regclass)
         and a.attname = 'user_id'
         and c.conrelid::regclass::text <> all (v_keep)
       order by 1
    loop
      execute format('delete from %s where %I = $1', r.tbl, r.col) using p_user;
      get diagnostics v_n = row_count;
      if v_n > 0 then v_erased := v_erased || jsonb_build_object(r.tbl, v_n); end if;
    end loop;
    -- Past orders: the street address goes, the area and pincode stay. The delivery point stays only
    -- where a rider was paid by the distance to it. A B2B order's buyer details stay (the invoice).
    update public.orders o
       set address_snapshot = jsonb_strip_nulls(jsonb_build_object(
             'label', o.address_snapshot->'label', 'area', o.address_snapshot->'area', 'city', o.address_snapshot->'city',
             'state', o.address_snapshot->'state', 'pincode', o.address_snapshot->'pincode', 'erased', true)
             || case when o.rider_id is not null
                       or exists (select 1 from public.rider_tab_lines l where l.order_id = o.id)
                       or exists (select 1 from public.failed_deliveries f where f.order_id = o.id)
                     then jsonb_strip_nulls(jsonb_build_object('lat', o.address_snapshot->'lat', 'lng', o.address_snapshot->'lng'))
                     else '{}'::jsonb end),
           customer_note = null
     where o.user_id = p_user and o.business_snapshot is null and o.address_snapshot is not null
       and not (o.address_snapshot ? 'erased');
    get diagnostics v_n = row_count;
    if v_n > 0 then v_erased := v_erased || jsonb_build_object('order_addresses', v_n); end if;
    update public.orders set customer_note = null where user_id = p_user and customer_note is not null;
    update public.order_ratings set note = null where user_id = p_user and note is not null;
    -- Help requests stay (refund approvals hang on them); the customer's own words go.
    update public.support_messages set body = '(Removed when the account was deleted)', attachments = '{}'
     where author_id = p_user and body is distinct from '(Removed when the account was deleted)';
    get diagnostics v_n = row_count;
    if v_n > 0 then v_erased := v_erased || jsonb_build_object('support_messages', v_n); end if;
  else
    -- A delivery partner: offline at once, live position and phones gone; pay records stay.
    delete from public.rider_locations where rider_id = p_user;
    delete from public.push_tokens where user_id = p_user;
    update public.rider_offers set status = 'cancelled', closed_at = now() where rider_id = p_user and status = 'offered';
  end if;

  -- Anything the person wrote on another customer's photo order (a store message, a call note): the
  -- words go, the record of the call stays for that order.
  update public.photo_request_events set body = null where by_user = p_user and body is not null;
  get diagnostics v_n = row_count;
  if v_n > 0 then v_erased := v_erased || jsonb_build_object('photo_request_texts', v_n); end if;

  -- Where the person shared their own location for someone else's order (0120): their point and,
  -- when shared, their phone sit on the asker's request, so the request goes (an address made from
  -- it keeps its own copy, as any address does).
  delete from public.location_requests where answered_by = p_user;
  get diagnostics v_n = row_count;
  if v_n > 0 then v_erased := v_erased || jsonb_build_object('location_answers', v_n); end if;

  -- What was asked of the AI (the text); the counts stay for the AI scorecard.
  update public.ai_recommendations
     set input_summary = null, output = null, final_output = null, text_deleted_at = coalesce(text_deleted_at, now())
   where requested_by = p_user and (input_summary is not null or output is not null or final_output is not null);
  get diagnostics v_n = row_count;
  if v_n > 0 then v_erased := v_erased || jsonb_build_object('ai_texts', v_n); end if;

  -- rv-notify (0146): the waitlist without a login (0139) keeps a phone number, not an account, so
  -- the loop above never reaches it: the sign-ups for this person's number go with the account, and
  -- the record of tries for it (the log keeps only last digits, as for Remove a number).
  if v_profile.phone is not null and right(regexp_replace(v_profile.phone, '\D', '', 'g'), 10) ~ '^[6-9][0-9]{9}$' then
    delete from public.open_waitlist where phone = '91' || right(regexp_replace(v_profile.phone, '\D', '', 'g'), 10);
    get diagnostics v_n = row_count;
    delete from public.open_waitlist_tries where phone_hash = core.phone_one_way('91' || right(regexp_replace(v_profile.phone, '\D', '', 'g'), 10));
    if v_n > 0 then v_erased := v_erased || jsonb_build_object('open_waitlist', v_n); end if;
  end if;

  update public.profiles
     set full_name = case when v_kind = 'rider' then 'Deleted delivery partner' else 'Deleted customer' end,
         phone = null, email = null, avatar_url = null, referral_code = null
   where id = p_user;

  -- The login: no phone, no e-mail, no way back in. Columns and tables are checked first (the test
  -- database has a small copy of auth.users). Without the rights, the rest still counts and the
  -- Console shows that the login needs removing by hand.
  begin
    select string_agg(format('%I = %s', c.column_name, case c.column_name when 'raw_user_meta_data' then '''{}''::jsonb'
                                                                          when 'phone_change' then ''''''
                                                                          when 'email_change' then ''''''
                                                                          else 'null' end), ', ')
      into v_set
      from information_schema.columns c
     where c.table_schema = 'auth' and c.table_name = 'users'
       and c.column_name in ('phone', 'email', 'phone_change', 'email_change', 'raw_user_meta_data');
    if v_set is not null then
      execute format('update auth.users set %s where id = $1', v_set) using p_user;
    end if;
    if to_regclass('auth.identities') is not null then execute 'delete from auth.identities where user_id = $1' using p_user; end if;
    if to_regclass('auth.sessions') is not null then execute 'delete from auth.sessions where user_id = $1' using p_user; end if;
    if to_regclass('auth.refresh_tokens') is not null then execute 'delete from auth.refresh_tokens where user_id::text = $1::text' using p_user; end if;
    if to_regclass('auth.mfa_factors') is not null then execute 'delete from auth.mfa_factors where user_id = $1' using p_user; end if;
  exception when insufficient_privilege then
    v_auth := false;
  end;

  v_kept := jsonb_strip_nulls(jsonb_build_object(
    'orders', (select count(*) from public.orders where user_id = p_user or rider_id = p_user),
    'wallet_balance', v_profile.wallet_balance,
    'wallet_entries', (select count(*) from public.wallet_transactions where user_id = p_user),
    'dues', (select count(*) from public.customer_dues where user_id = p_user),
    'help_requests', (select count(*) from public.support_tickets where user_id = p_user),
    'business_details', (select count(*) from public.business_profiles where user_id = p_user)));
  return jsonb_build_object('kind', v_kind, 'erased', v_erased, 'kept', v_kept, 'login_removed', v_auth, 'by', p_by);
end;
$$;
revoke execute on function core.account_erase(uuid, uuid) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- Who may call what (as 0143: the helpers and the job only inside the database)
-- ---------------------------------------------------------------------------------------------
revoke execute on function core.notify_is_offer(text), core.notify_message_audience(uuid), core.notify_admin_problems(text),
  core.notify_refresh_status(timestamptz), core.notify_audience(uuid, text, uuid), core.notify_plan(timestamptz)
  from public, anon, authenticated;
revoke execute on function public.run_notifier(timestamptz) from public, anon, authenticated;
revoke execute on function public.notify_phrase_check(text, boolean), public.admin_notifier_save_rules(jsonb), public.admin_notifier_send_message(jsonb)
  from public, anon;
grant execute on function public.notify_phrase_check(text, boolean), public.admin_notifier_save_rules(jsonb), public.admin_notifier_send_message(jsonb)
  to authenticated, service_role;
