-- 0040: the first AI features, under the company rule: AI recommends and serves; people decide
-- (CLAUDE.md, README "AI rule").
--
-- * ai_features: the register of AI features: purpose, owner, monthly budget, success measure,
--   fallback, mode (off / admins_only for testing / on) and last review. Every feature starts off.
-- * ai_recommendations: every AI output, with what it was for, the service and model, tokens and
--   cost, and the person's decision (accepted / edited / rejected). This is the only table the AI
--   service writes, through ai_record_recommendation, acting as the person who asked; it has no
--   write access to orders, stock, prices, payments or people. Accepting goes through the normal
--   human action (the agent sends the reply, the customer adds to their cart, the admin records the
--   goods received), logged under that person.

create table public.ai_features (
  key text primary key,
  name text not null,
  purpose text not null,
  owner text,                         -- the person answerable for it
  monthly_budget_usd numeric(10, 2) not null default 0,
  success_measure text not null,
  fallback text not null,             -- what people do when it is off or fails
  mode text not null default 'off' check (mode in ('off', 'admins_only', 'on')),
  model text not null default 'claude-opus-5-5',
  last_reviewed date,
  notes text,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id)
);
alter table public.ai_features enable row level security;
create policy "ai_features admin read" on public.ai_features for select using (public.is_admin());
create trigger ai_features_set_updated_at before update on public.ai_features for each row execute function public.set_updated_at();

insert into public.ai_features (key, name, purpose, success_measure, fallback, monthly_budget_usd) values
  ('support_reply_draft', 'Support reply drafts', 'Drafts a reply and a remedy from the playbook for the agent on a support ticket. The agent edits and sends it.',
   'Share of drafts sent with little or no editing; no rise in reopened tickets.', 'The agent writes the reply themselves.', 25),
  ('list_to_cart', 'Shopping list to cart', 'Reads a typed, pasted or photographed shopping list (Telugu, Hindi, English) and suggests matching items. The customer chooses what goes in the cart.',
   'Share of suggested lines the customer adds; fewer searches per order.', 'The customer searches item by item.', 25),
  ('bill_reader', 'Supplier bill reader', 'Reads a photo of a supplier''s bill and fills the goods-received form of a purchase order (quantities, prices, batch, expiry). The admin checks and records it.',
   'Share of lines recorded unchanged; time to receive a delivery.', 'The admin types the bill in.', 10),
  ('ask_data', 'Ask your data', 'Answers an admin''s question in plain words from the fixed reports (profit, stock health, unmet demand, control room), showing the report and figures used.',
   'Share of answers marked right; no figure that is not in a report.', 'The admin opens the reports.', 10)
on conflict (key) do nothing;

create table public.ai_recommendations (
  id uuid primary key default gen_random_uuid(),
  feature text not null references public.ai_features (key),
  subject_type text,                  -- ticket, purchase_order, cart, question
  subject_id text,
  requested_by uuid not null references public.profiles (id),
  input_summary jsonb,                -- what was sent, without personal details
  output jsonb,                       -- the suggestion as shown
  model text,
  service_version text,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'edited', 'rejected', 'failed')),
  error text,
  latency_ms integer,
  input_tokens integer,
  output_tokens integer,
  cost_usd numeric(12, 6),
  decided_by uuid references public.profiles (id),
  decided_at timestamptz,
  decision_note text,
  created_at timestamptz not null default now()
);
create index ai_recommendations_feature_idx on public.ai_recommendations (feature, created_at desc);
create index ai_recommendations_requester_idx on public.ai_recommendations (requested_by, created_at desc);
alter table public.ai_recommendations enable row level security;
create policy "ai_recommendations read" on public.ai_recommendations for select using (public.is_admin() or requested_by = auth.uid());

-- Each feature's mode, for the apps and the AI service (off features are hidden).
create or replace function public.ai_feature_modes()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(key, mode), '{}'::jsonb) from public.ai_features;
$$;
grant execute on function public.ai_feature_modes() to anon, authenticated;

-- The AI service records a suggestion, as the person who asked. Only when the feature is open to them.
create or replace function public.ai_record_recommendation(
  p_feature text, p_subject_type text, p_subject_id text, p_input_summary jsonb, p_output jsonb,
  p_model text, p_service_version text, p_status text default 'pending', p_error text default null,
  p_latency_ms integer default null, p_input_tokens integer default null, p_output_tokens integer default null, p_cost_usd numeric default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_mode text := (select mode from public.ai_features where key = p_feature);
  v_id uuid;
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  if v_mode is null or v_mode = 'off' or (v_mode = 'admins_only' and not public.is_admin()) then
    raise exception 'AI_OFF' using errcode = 'P0001';
  end if;
  insert into public.ai_recommendations (feature, subject_type, subject_id, requested_by, input_summary, output, model, service_version, status, error,
                                         latency_ms, input_tokens, output_tokens, cost_usd)
  values (p_feature, p_subject_type, p_subject_id, auth.uid(), p_input_summary, p_output, p_model, p_service_version,
          case when p_status = 'failed' then 'failed' else 'pending' end, left(p_error, 2000),
          p_latency_ms, p_input_tokens, p_output_tokens, p_cost_usd)
  returning id into v_id;
  return v_id;
end;
$$;

-- A person's decision on a suggestion (the one who asked, or an admin).
create or replace function public.ai_decide(p_id uuid, p_status text, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_status not in ('accepted', 'edited', 'rejected') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  update public.ai_recommendations set status = p_status, decided_by = auth.uid(), decided_at = now(), decision_note = nullif(trim(p_note), '')
   where id = p_id and status = 'pending' and (requested_by = auth.uid() or public.is_admin());
  if not found then
    raise exception 'INVALID_TRANSITION' using errcode = 'P0001';
  end if;
end;
$$;

-- Admins: change a feature's register entry (mode is the off switch).
create or replace function public.admin_update_ai_feature(p_key text, p_patch jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  update public.ai_features set
    mode = coalesce(p_patch->>'mode', mode),
    owner = case when p_patch ? 'owner' then nullif(trim(p_patch->>'owner'), '') else owner end,
    monthly_budget_usd = coalesce((p_patch->>'monthly_budget_usd')::numeric, monthly_budget_usd),
    success_measure = coalesce(nullif(trim(p_patch->>'success_measure'), ''), success_measure),
    fallback = coalesce(nullif(trim(p_patch->>'fallback'), ''), fallback),
    last_reviewed = case when p_patch ? 'last_reviewed' then nullif(p_patch->>'last_reviewed', '')::date else last_reviewed end,
    notes = case when p_patch ? 'notes' then nullif(trim(p_patch->>'notes'), '') else notes end,
    updated_by = auth.uid()
   where key = p_key;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
end;
$$;

-- Admins: how each feature is doing over the last p_days (for the register page).
create or replace function public.admin_ai_feature_stats(p_days integer default 30)
returns table (feature text, suggestions bigint, accepted bigint, edited bigint, rejected bigint, failed bigint, pending bigint, cost_usd numeric, avg_latency_ms numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return query
    select r.feature, count(*), count(*) filter (where r.status = 'accepted'), count(*) filter (where r.status = 'edited'),
           count(*) filter (where r.status = 'rejected'), count(*) filter (where r.status = 'failed'), count(*) filter (where r.status = 'pending'),
           coalesce(sum(r.cost_usd), 0), round(avg(r.latency_ms))
      from public.ai_recommendations r
     where r.created_at > now() - make_interval(days => greatest(1, least(coalesce(p_days, 30), 365)))
     group by r.feature;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- The AI service's own database role
-- ---------------------------------------------------------------------------------------------
-- The ai-assist edge function holds no service key. It calls the database with the asking
-- person's token plus the header "x-ration-service: ai"; the pre-request hook below then switches
-- the request to the role ai_service, which can run only the read functions it needs and
-- ai_record_recommendation. It cannot touch orders, stock, prices, payments or people, even when
-- the person asking is an admin. The function refuses to work if the switch did not happen
-- (ai_begin raises AI_ROLE_MISSING).

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'ai_service') then
    create role ai_service nologin noinherit;
  end if;
  -- PostgREST connects as authenticator and must be allowed to switch to the role.
  if exists (select 1 from pg_roles where rolname = 'authenticator') then
    execute 'grant ai_service to authenticator';
  end if;
end $$;
grant usage on schema public to ai_service;

-- Postgres lets everyone (PUBLIC) run every new function. The apps' roles have their own grants
-- (anon, authenticated, service_role), so take PUBLIC's away: ai_service then gets only what is
-- granted to it below.
revoke execute on all functions in schema public from public;
alter default privileges in schema public revoke execute on functions from public;

create or replace function public.ration_pre_request()
returns void language plpgsql as $$
declare
  v_service text;
begin
  begin
    v_service := nullif(current_setting('request.headers', true), '')::json ->> 'x-ration-service';
  exception when others then
    v_service := null;
  end;
  if v_service = 'ai' then
    -- Only ever narrows what the request can do, so anyone may ask for it.
    execute 'set local role ai_service';
  end if;
end;
$$;
grant execute on function public.ration_pre_request() to anon, authenticated, service_role;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticator') then
    execute 'alter role authenticator set pgrst.db_pre_request = ''public.ration_pre_request''';
    notify pgrst, 'reload config';
  end if;
exception when insufficient_privilege then
  -- ai_begin then refuses every AI call (AI_ROLE_MISSING) until this is set by the project owner.
  raise notice 'could not set the pre-request hook: %', sqlerrm;
end $$;

-- Which role a request runs as (CI checks that the AI header really switches to ai_service).
create or replace function public.ai_service_role()
returns text language sql stable as $$ select current_user::text $$;
grant execute on function public.ai_service_role() to anon, authenticated, ai_service;

-- Strips phone numbers, e-mail addresses and long digit runs before text goes to an AI model.
create or replace function public.ai_redact(p_text text)
returns text language sql immutable set search_path = public as $$
  select regexp_replace(
           regexp_replace(
             regexp_replace(coalesce(p_text, ''), '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}', '[email]', 'g'),
             '\+?\d[\d\s-]{8,}\d', '[number]', 'g'),
           '\m\d{6}\M', '[pin]', 'g');
$$;

-- Called first by the AI service: the feature must be open to the person, within its monthly
-- budget and the person's daily allowance. Returns the model to use.
create or replace function public.ai_begin_checks(p_feature text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  f public.ai_features%rowtype;
  v_spent numeric;
  v_today integer;
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  select * into f from public.ai_features where key = p_feature;
  if not found or f.mode = 'off' or (f.mode = 'admins_only' and not public.is_admin()) then
    raise exception 'AI_OFF' using errcode = 'P0001';
  end if;
  v_spent := (select coalesce(sum(cost_usd), 0) from public.ai_recommendations
               where feature = p_feature and created_at >= date_trunc('month', now()));
  if f.monthly_budget_usd <= 0 or v_spent >= f.monthly_budget_usd then
    raise exception 'AI_BUDGET_REACHED' using errcode = 'P0001';
  end if;
  v_today := (select count(*) from public.ai_recommendations
               where requested_by = auth.uid() and feature = p_feature and created_at >= now() - interval '1 day');
  if v_today >= (case when public.is_support() then 200 else 30 end) then
    raise exception 'AI_LIMIT_REACHED' using errcode = 'P0001';
  end if;
  return jsonb_build_object('model', f.model, 'mode', f.mode);
end;
$$;

create or replace function public.ai_begin(p_feature text)
returns jsonb language plpgsql as $$
begin
  if current_user <> 'ai_service' then
    raise exception 'AI_ROLE_MISSING' using errcode = 'P0001';
  end if;
  return public.ai_begin_checks(p_feature);
end;
$$;

-- What a reply draft may see: the ticket, its messages (no internal notes), the order's lines and
-- the playbook. No names, phone numbers or addresses.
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
    'messages', (select coalesce(jsonb_agg(jsonb_build_object('from', m.author_kind, 'at', m.created_at, 'text', public.ai_redact(m.body)) order by m.created_at), '[]'::jsonb)
                   from (select * from public.support_messages where ticket_id = t.id and not internal order by created_at desc limit 30) m),
    'order', v_order);
end;
$$;

-- Catalogue candidates for the lines of a shopping list, at the customer's location.
create or replace function public.ai_catalog_candidates(p_store_id uuid, p_terms text[])
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v jsonb := '[]'::jsonb;
  i integer;
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  for i in 1 .. least(coalesce(array_length(p_terms, 1), 0), 60) loop
    v := v || jsonb_build_array(jsonb_build_object('term', p_terms[i], 'candidates',
           (select coalesce(jsonb_agg(jsonb_build_object('product_id', s.id, 'name', s.name, 'brand', s.brand_name, 'unit', s.unit_label,
                                                         'price', s.price, 'available', s.available > 0, 'image', s.images[1])), '[]'::jsonb)
              from public.search_products(p_store_id, left(coalesce(p_terms[i], ''), 80), 4) s
             where s.orderable)));
  end loop;
  return v;
end;
$$;

-- What the bill reader may see: the purchase order's lines.
create or replace function public.ai_po_context(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return (
    select jsonb_build_object('po_number', po.po_number, 'supplier', s.name, 'status', po.status,
             'lines', (select coalesce(jsonb_agg(jsonb_build_object('line_id', l.id, 'item_code', p.item_code, 'name', p.name, 'unit', p.unit_label,
                                                                    'ordered', l.quantity_ordered, 'received_so_far', l.quantity_received,
                                                                    'expected_unit_price_paise', l.unit_price) order by p.name), '[]'::jsonb)
                         from public.purchase_order_lines l join public.products p on p.id = l.product_id
                        where l.purchase_order_id = po.id))
      from public.purchase_orders po join public.suppliers s on s.id = po.supplier_id
     where po.id = p_id);
end;
$$;

-- The only functions the AI service may run. Nothing else is granted to ai_service.
revoke execute on function public.ai_record_recommendation(text, text, text, jsonb, jsonb, text, text, text, text, integer, integer, integer, numeric) from anon, authenticated;
revoke execute on function public.ai_begin(text), public.ai_begin_checks(text), public.ai_ticket_context(uuid),
  public.ai_catalog_candidates(uuid, text[]), public.ai_po_context(uuid), public.ai_redact(text) from anon, authenticated;
grant execute on function public.ai_record_recommendation(text, text, text, jsonb, jsonb, text, text, text, text, integer, integer, integer, numeric),
  public.ai_begin(text), public.ai_begin_checks(text), public.ai_ticket_context(uuid), public.ai_catalog_candidates(uuid, text[]),
  public.ai_po_context(uuid), public.ai_feature_modes(),
  public.admin_margin_report(date, date, uuid), public.admin_stock_health(integer, uuid), public.admin_unmet_demand(integer, uuid),
  public.admin_control_room()
  to ai_service;
