-- 0057: support AI for agents, and real usage as training data, under the company rule (CLAUDE.md):
-- AI recommends and serves; people decide.
--
-- 1. Three AI features in the register, each starting Off (admins only for testing), for Console 1's
--    ticket page: support_triage (a category, an urgency and the queue for a new ticket: a
--    recommendation; Accept sets them through support_update_ticket as the agent), support_summary
--    (a short summary of a long thread for the agent: served) and support_translate (a customer's
--    message into English for the agent, and the agent's reply into the customer's language before
--    the agent sends it: served). Reply drafts for a situation the agent picks (missing item, late,
--    damaged, refund status, payment, B2B shop issue) run under support_reply_draft.
-- 2. What the AI role may read for them, as the asking agent (is_support): the ticket's messages
--    redacted (ai_redact) and with people's names replaced by labels ("Customer", "Agent A"...),
--    the order's state and the categories. No names, phone numbers or addresses. Read-only.
--    ai_ticket_context (the reply drafts' context) labels names the same way from now on.
-- 3. Real usage as training data, only where the owner switched it on (DPDP: off for every feature
--    until the privacy notice covers it): the request as the model saw it is kept with the
--    suggestion (input_summary.model_input, written by the AI service in its own record), and the
--    person's final version with their decision (ai_decide_final). The owner (or the database owner
--    on the server, npm run prod -- ai-export) exports decided suggestions as training candidates
--    (ai_training_candidates: re-redacted, names as labels). Never the AI role. Kept text is
--    deleted: of suggestions not used after 30 days (as in 0042), of used ones after 180 days.
--
-- As in 0050, no function here runs through PUBLIC; each is granted to the roles that need it.

-- ---------------------------------------------------------------------------------------------
-- 1. The register
-- ---------------------------------------------------------------------------------------------
insert into public.ai_features (key, name, purpose, success_measure, fallback, monthly_budget_usd, route, daily_allowance) values
  ('support_triage', 'Ticket triage',
   'Suggests a category, an urgency and the queue (customer or store support) for a new ticket from the customer''s first messages. The agent accepts, edits or rejects it; Accept sets the category and priority through the ticket''s own controls, logged under the agent.',
   'Share of triage suggestions accepted unchanged; urgent tickets answered sooner.', 'The agent sets the category and priority by hand.', 10, '{local,gemini}', 300),
  ('support_summary', 'Ticket thread summary',
   'A short summary of a long ticket conversation for the agent picking it up: what happened, what was done, what is open, the customer''s mood. Names, phone numbers and addresses are left out.',
   'Share of summaries marked helpful; time to first action on handed-over tickets.', 'The agent reads the conversation.', 10, '{local,gemini}', 300),
  ('support_translate', 'Ticket translation',
   'Translates a customer''s message into English for the agent, and the agent''s reply into the customer''s language (12 languages, also in Latin letters) before the agent sends it. The agent sees both and decides what is sent.',
   'Share of translations sent unchanged; replies in the customer''s language.', 'The agent replies in English or asks a colleague who speaks the language.', 10, '{local,gemini}', 600)
on conflict (key) do nothing;

update public.ai_features
   set purpose = 'Drafts a reply and a remedy from the playbook for the agent on a support ticket, also for a situation the agent picks (missing item, late, damaged, refund status, payment, B2B shop issue). The agent edits and sends it.',
       fallback = 'The agent writes the reply themselves, or starts from RATION''s fixed template for the situation.'
 where key = 'support_reply_draft';

-- Whether real usage of a feature is kept as training data (the owner decides; off for every feature).
alter table public.ai_features add column keep_for_training boolean not null default false;
comment on column public.ai_features.keep_for_training is 'Keep the request as the model saw it and the person''s final version, for training (owner only; DPDP)';

-- The person's final version of a suggestion (an edited reply as sent, the triage as set).
alter table public.ai_recommendations add column final_output jsonb;
comment on column public.ai_recommendations.final_output is 'The person''s final version (kept only when the feature keeps training data)';
comment on column public.ai_recommendations.input_summary is 'What was sent, without personal details; model_input (the request as the model saw it) only when the feature keeps training data';

-- ---------------------------------------------------------------------------------------------
-- 2. Names become labels, and what the AI role may read for the support features
-- ---------------------------------------------------------------------------------------------

-- Each name (and each of its words of three letters or more) replaced by its label, longest first,
-- ignoring case. Over-matching is safe: a label only ever hides a word.
create or replace function public.ai_label_names(p_text text, p_names text[], p_labels text[])
returns text language plpgsql immutable set search_path = public as $$
declare
  v text := p_text;
  r record;
begin
  if v is null or p_names is null then
    return v;
  end if;
  for r in
    select w, l from (
      select distinct on (lower(w)) w, l from (
        select trim(n) as w, p_labels[i] as l, 0 as part from unnest(p_names) with ordinality as x(n, i)
        union all
        select trim(part_w), p_labels[i], 1 from unnest(p_names) with ordinality as x(n, i), regexp_split_to_table(n, '\s+') as part_w
         where length(trim(part_w)) >= 3
      ) all_words where length(w) >= 2 order by lower(w), part
    ) d order by length(w) desc, w
  loop
    v := regexp_replace(v, '\m' || regexp_replace(r.w, '([.*+?^${}()|\[\]\\])', '\\\1', 'g') || '\M', r.l, 'gi');
  end loop;
  return v;
end;
$$;

-- The people of a ticket and their labels: the customer (or the store staff member who raised it),
-- then the agents in the order they first wrote or were assigned.
create or replace function public.ai_ticket_names(p_ticket_id uuid)
returns table (name text, label text) language sql stable security definer set search_path = public as $$
  with t as (select * from public.support_tickets where id = p_ticket_id),
  agents as (
    select a.author_id as id, min(a.at) as first_at from (
      select m.author_id, m.created_at as at from public.support_messages m, t where m.ticket_id = t.id and m.author_kind = 'agent' and m.author_id is not null
      union all select t.assignee_id, t.created_at from t where t.assignee_id is not null
    ) a where a.author_id is distinct from (select user_id from t) group by a.author_id
  )
  select p.full_name, case when t.kind = 'store' then 'Store staff' else 'Customer' end
    from t join public.profiles p on p.id = t.user_id where coalesce(trim(p.full_name), '') <> ''
  union all
  select p.full_name, 'Agent ' || chr(64 + (row_number() over (order by a.first_at, a.id))::int)
    from agents a join public.profiles p on p.id = a.id where coalesce(trim(p.full_name), '') <> '';
$$;

-- A ticket's text as the AI may see it: personal details out (ai_redact), names as labels.
create or replace function public.ai_ticket_text(p_text text, p_ticket_id uuid)
returns text language sql stable security definer set search_path = public as $$
  select public.ai_label_names(public.ai_redact(p_text), (select array_agg(name) from public.ai_ticket_names(p_ticket_id)), (select array_agg(label) from public.ai_ticket_names(p_ticket_id)));
$$;

-- The reply drafts' context (0040), now with names as labels in the messages.
create or replace function public.ai_ticket_context(p_ticket_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  t public.support_tickets%rowtype;
  v_order jsonb;
begin
  if not public.is_support() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into t from public.support_tickets where id = p_ticket_id;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if t.order_id is not null then
    select jsonb_build_object(
             'order_number', o.order_number, 'status', o.status, 'section', s.kind, 'payment_method', o.payment_method,
             'total_paise', o.total, 'placed_at', o.created_at, 'delivered_at', o.delivered_at,
             'lines', (select coalesce(jsonb_agg(jsonb_build_object('name', oi.name, 'unit', oi.unit_label, 'quantity', oi.quantity, 'unit_price_paise', oi.unit_price,
                                                                    'affected', exists (select 1 from public.support_ticket_items ti where ti.ticket_id = t.id and ti.order_item_id = oi.id))
                                                 order by oi.name), '[]'::jsonb)
                         from public.order_items oi where oi.order_id = o.id))
      into v_order
      from public.orders o join public.stores s on s.id = o.store_id
     where o.id = t.order_id;
  end if;
  return jsonb_build_object(
    'ticket_number', t.ticket_number, 'category', t.category, 'status', t.status, 'refund_preference', t.refund_preference,
    'opened_at', t.created_at,
    'playbook', (select jsonb_build_object('title', b.title, 'remedy', b.remedy, 'steps', b.steps) from public.support_playbooks b where b.category = t.category),
    'messages', (select coalesce(jsonb_agg(jsonb_build_object('from', m.author_kind, 'at', m.created_at, 'text', public.ai_ticket_text(m.body, t.id)) order by m.created_at), '[]'::jsonb)
                   from (select * from public.support_messages where ticket_id = t.id and not internal order by created_at desc limit 30) m),
    'order', v_order);
end;
$$;

-- Triage: the ticket's kind, source and current fields, the order's state, how often this customer
-- wrote lately (counts only), their first messages, and every category with its queue (kind).
create or replace function public.ai_ticket_triage_context(p_ticket_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  t public.support_tickets%rowtype;
begin
  if not public.is_support() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into t from public.support_tickets where id = p_ticket_id;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'ticket_number', t.ticket_number, 'kind', t.kind, 'source', t.source, 'category', t.category, 'priority', t.priority,
    'order', (select jsonb_build_object(
                'status', o.status, 'section', s.kind,
                'late_minutes', case
                  when o.promised_at is null then null
                  when o.delivered_at is not null then greatest(0, floor(extract(epoch from (o.delivered_at - o.promised_at)) / 60))::int
                  when o.status::text in ('cancelled', 'refunded') then null
                  else greatest(0, floor(extract(epoch from (now() - o.promised_at)) / 60))::int end)
                from public.orders o join public.stores s on s.id = o.store_id where o.id = t.order_id),
    'history', jsonb_build_object(
      'tickets_30d', (select count(*) from public.support_tickets x where x.user_id = t.user_id and x.id <> t.id and x.created_at > now() - interval '30 days'),
      'refunded_30d', (select count(distinct r.ticket_id) from public.support_refunds r join public.support_tickets x on x.id = r.ticket_id
                        where x.user_id = t.user_id and r.created_at > now() - interval '30 days')),
    'messages', (select coalesce(jsonb_agg(jsonb_build_object('from', m.author_kind, 'text', public.ai_ticket_text(m.body, t.id)) order by m.created_at), '[]'::jsonb)
                   from (select * from public.support_messages where ticket_id = t.id and author_kind = 'customer' and not internal order by created_at limit 5) m),
    'categories', (select jsonb_agg(jsonb_build_object('category', b.category, 'kind', b.kind, 'title', b.title) order by b.sort_order, b.category) from public.support_playbooks b));
end;
$$;

-- The thread for a summary: the ticket, the order's lines, requests and refunds (in rupees), and the
-- last 60 messages with who wrote them as labels (internal notes marked).
create or replace function public.ai_ticket_thread(p_ticket_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  t public.support_tickets%rowtype;
begin
  if not public.is_support() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into t from public.support_tickets where id = p_ticket_id;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'ticket_number', t.ticket_number, 'kind', t.kind, 'category', t.category, 'status', t.status, 'priority', t.priority,
    'order', (select jsonb_build_object('order_number', o.order_number, 'status', o.status,
                       'lines', (select coalesce(jsonb_agg(jsonb_build_object('name', oi.name, 'quantity', oi.quantity,
                                                                              'affected', exists (select 1 from public.support_ticket_items ti where ti.ticket_id = t.id and ti.order_item_id = oi.id))
                                                           order by oi.name), '[]'::jsonb)
                                   from public.order_items oi where oi.order_id = o.id))
                from public.orders o where o.id = t.order_id),
    'requests', (select coalesce(jsonb_agg(jsonb_build_object('kind', a.kind, 'status', a.status, 'amount_rupees', round(a.amount / 100.0, 2)) order by a.created_at), '[]'::jsonb)
                   from public.support_approvals a where a.ticket_id = t.id),
    'refunds', (select coalesce(jsonb_agg(jsonb_build_object('amount_rupees', round(r.amount / 100.0, 2), 'destination', r.destination) order by r.created_at), '[]'::jsonb)
                  from public.support_refunds r where r.ticket_id = t.id),
    'messages', (select coalesce(jsonb_agg(jsonb_build_object(
                   'from', m.author_kind,
                   'who', case m.author_kind when 'system' then 'System' when 'customer' then (case when t.kind = 'store' then 'Store staff' else 'Customer' end)
                          else coalesce((select n.label from public.ai_ticket_names(t.id) n join public.profiles p on p.full_name = n.name where p.id = m.author_id and n.label like 'Agent %' limit 1), 'Agent') end,
                   'internal', m.internal,
                   'text', public.ai_ticket_text(m.body, t.id)) order by m.created_at), '[]'::jsonb)
                   from (select * from public.support_messages where ticket_id = t.id order by created_at desc limit 60) m));
end;
$$;

-- One message to translate (not an internal note), as the AI may see it.
create or replace function public.ai_ticket_message(p_message_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  m public.support_messages%rowtype;
begin
  if not public.is_support() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into m from public.support_messages where id = p_message_id and not internal;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  return jsonb_build_object('ticket_id', m.ticket_id, 'ticket_number', (select ticket_number from public.support_tickets where id = m.ticket_id),
                            'from', m.author_kind, 'text', public.ai_ticket_text(m.body, m.ticket_id));
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 3. Real usage as training data
-- ---------------------------------------------------------------------------------------------

-- The request as the model saw it is kept only for features the owner switched on.
create or replace function public.ai_recommendations_training_input()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.input_summary ? 'model_input'
     and not coalesce((select keep_for_training from public.ai_features where key = new.feature), false) then
    new.input_summary := new.input_summary - 'model_input';
  end if;
  return new;
end;
$$;
create trigger ai_recommendations_training_input before insert on public.ai_recommendations
  for each row execute function public.ai_recommendations_training_input();

-- The owner switches keeping training data on or off per feature (DPDP: the privacy notice must cover it).
create or replace function public.owner_set_ai_training(p_key text, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_owner() or (auth.uid() is null and (select rolsuper from pg_roles where rolname = session_user))) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  update public.ai_features set keep_for_training = coalesce(p_on, false), updated_by = coalesce(auth.uid(), updated_by) where key = p_key;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
end;
$$;

-- A person's decision with their final version (an edited reply as sent, the triage as set). As
-- ai_decide (the person who asked, or an admin); the version is kept when the feature keeps training data.
create or replace function public.ai_decide_final(p_id uuid, p_status text, p_final jsonb, p_note text default null, p_applied jsonb default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_final is not null and (jsonb_typeof(p_final) <> 'object' or p_status = 'rejected' or length(p_final::text) > 20000) then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  perform public.ai_decide(p_id, p_status, p_note, p_applied);
  update public.ai_recommendations r set final_output = p_final
   where r.id = p_id and p_final is not null
     and coalesce((select keep_for_training from public.ai_features f where f.key = r.feature), false);
end;
$$;

-- Every string in a value redacted again and with the given names as labels.
create or replace function public.ai_scrub_jsonb(p jsonb, p_names text[], p_labels text[])
returns jsonb language plpgsql immutable set search_path = public as $$
begin
  case jsonb_typeof(p)
    when 'string' then return to_jsonb(public.ai_label_names(public.ai_redact(p #>> '{}'), p_names, p_labels));
    when 'array' then return (select coalesce(jsonb_agg(public.ai_scrub_jsonb(e, p_names, p_labels) order by i), '[]'::jsonb) from jsonb_array_elements(p) with ordinality as x(e, i));
    when 'object' then return (select coalesce(jsonb_object_agg(k, public.ai_scrub_jsonb(v, p_names, p_labels)), '{}'::jsonb) from jsonb_each(p) as x(k, v));
    else return p;
  end case;
end;
$$;

-- Decided suggestions with the request kept, as training candidates: the request as the model saw
-- it, its answer and the person's final version, all redacted again with names as labels (the
-- ticket's people, and whoever asked and decided). The owner, or the database owner on the server.
create or replace function public.ai_training_candidates(p_since timestamptz default null, p_feature text default null, p_limit integer default 20000)
returns setof jsonb language plpgsql stable security definer set search_path = public as $$
declare
  r record;
  v_names text[];
  v_labels text[];
begin
  if not (public.is_owner() or (auth.uid() is null and (select rolsuper from pg_roles where rolname = session_user))) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  for r in
    select * from public.ai_recommendations x
     where x.status in ('accepted', 'edited', 'rejected') and x.input_summary ? 'model_input'
       and (p_since is null or x.decided_at >= p_since) and (p_feature is null or x.feature = p_feature)
     order by x.decided_at, x.id
     limit greatest(1, least(coalesce(p_limit, 20000), 100000))
  loop
    select array_agg(n.name order by n.ord), array_agg(n.label order by n.ord) into v_names, v_labels from (
      select tn.name, tn.label, 1 as ord from public.ai_ticket_names(case when r.subject_type = 'ticket' and r.subject_id ~ '^[0-9a-f-]{36}$' then r.subject_id::uuid end) tn
      union all
      select p.full_name, 'Agent', 2 from public.profiles p where p.id in (r.requested_by, r.decided_by) and coalesce(trim(p.full_name), '') <> ''
    ) n;
    return next jsonb_build_object(
      'id', r.id, 'feature', r.feature, 'status', r.status, 'subject_type', r.subject_type,
      'created_at', r.created_at, 'decided_at', r.decided_at, 'service_version', r.service_version, 'model', r.model, 'provider', r.provider,
      'model_input', public.ai_scrub_jsonb(r.input_summary->'model_input', v_names, v_labels),
      'output', public.ai_scrub_jsonb(r.output, v_names, v_labels),
      'final', public.ai_scrub_jsonb(r.final_output, v_names, v_labels),
      'note', public.ai_scrub_jsonb(to_jsonb(r.decision_note), v_names, v_labels));
  end loop;
end;
$$;

-- What is kept: as 0042 (suggestions not used: text deleted after 30 days, the person's version
-- too), and the training text of used suggestions (the request as the model saw it and the final
-- version) after 180 days.
create or replace function public.ai_purge_readings()
returns integer language plpgsql security definer set search_path = public as $$
declare
  n integer;
  m integer;
begin
  update public.ai_recommendations
     set output = null,
         final_output = null,
         input_summary = case when input_summary is null then null
                              else (select coalesce(jsonb_object_agg(k, input_summary->k), '{}'::jsonb)
                                      from jsonb_object_keys(input_summary) k where k in ('photo', 'photo_bytes', 'characters', 'lines', 'messages', 'po_number', 'ticket_number')) end,
         text_deleted_at = now()
   where status in ('pending', 'rejected', 'failed') and text_deleted_at is null and created_at < now() - interval '30 days';
  get diagnostics n = row_count;
  update public.ai_recommendations
     set input_summary = input_summary - 'model_input', final_output = null
   where status in ('accepted', 'edited') and (input_summary ? 'model_input' or final_output is not null) and created_at < now() - interval '180 days';
  get diagnostics m = row_count;
  return n + m;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 4. Grants
-- ---------------------------------------------------------------------------------------------
revoke execute on function public.ai_label_names(text, text[], text[]), public.ai_ticket_names(uuid), public.ai_ticket_text(text, uuid),
  public.ai_ticket_triage_context(uuid), public.ai_ticket_thread(uuid), public.ai_ticket_message(uuid),
  public.ai_recommendations_training_input(), public.owner_set_ai_training(text, boolean), public.ai_decide_final(uuid, text, jsonb, text, jsonb),
  public.ai_scrub_jsonb(jsonb, text[], text[]), public.ai_training_candidates(timestamptz, text, integer), public.ai_purge_readings()
  from public, anon, authenticated, service_role;
revoke execute on function public.ai_ticket_context(uuid) from public, anon, authenticated;
-- The AI role reads the support features' context (read-only functions) and nothing of the training data.
-- ai_ticket_names: the names are held only in the AI service's memory, to hide them in an agent's
-- reply before it is translated and to put them back after (they never reach a model).
grant execute on function public.ai_ticket_triage_context(uuid), public.ai_ticket_thread(uuid), public.ai_ticket_message(uuid), public.ai_ticket_context(uuid),
  public.ai_ticket_names(uuid)
  to ai_service;
-- People: their decision with their final version; the owner: the training switch and the export.
grant execute on function public.ai_decide_final(uuid, text, jsonb, text, jsonb), public.owner_set_ai_training(text, boolean),
  public.ai_training_candidates(timestamptz, text, integer)
  to authenticated;
