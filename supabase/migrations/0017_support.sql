-- Customer support with real people: customers raise tickets (usually on an order, with photos),
-- support agents (role 'support') answer in the Business Console, and a second person (an admin)
-- approves the refunds that policy says need approval. Adapted from the QuickBite company pack
-- (autonomous-company-operator): procedures and compensation per issue, approval rules, "never
-- refund twice", and an append-only record of every action. Policy lives in tables, not code.
--
--   support_settings     thresholds: approval above amount, repeat claimants, complaint window, SLAs
--   support_playbooks    per issue: the agent's checklist and the suggested remedy
--   support_tickets      one per problem; status new > open > waiting_customer / waiting_approval > resolved
--   support_messages     the conversation, plus internal notes customers never see
--   support_refunds      every remedy paid on a ticket (wallet credit, original method, manual transfer)
--   support_approvals    refunds waiting for a second person
--   support_actions      append-only log of everything done on a ticket

-- ---------------------------------------------------------------------------
-- Who is support
-- ---------------------------------------------------------------------------
create or replace function public.is_support()
returns boolean language sql stable as $$
  select public.current_role() in ('support', 'admin');
$$;

-- Agents read what they need to resolve a problem: the order, its lines and history, payments
-- and refunds, the customer's profile and wallet.
create policy "orders support read" on public.orders for select using (public.is_support());
create policy "order_items support read" on public.order_items for select using (public.is_support());
create policy "order_events support read" on public.order_events for select using (public.is_support());
create policy "payments support read" on public.payments for select using (public.is_support());
create policy "refunds support read" on public.refunds for select using (public.is_support());
create policy "profiles support read" on public.profiles for select using (public.is_support());
create policy "wallet support read" on public.wallet_transactions for select using (public.is_support());
create policy "business_profiles support read" on public.business_profiles for select using (public.is_support());
create policy "photo_requests support read" on public.photo_requests for select using (public.is_support());

-- Ticket numbers come from the same per-brand, per-financial-year series as orders: RTT26-0000001.
alter table core.document_series drop constraint document_series_doc_type_check;
alter table core.document_series add constraint document_series_doc_type_check check (doc_type in ('order', 'invoice', 'credit_note', 'ticket'));

create or replace function core.next_document_number(p_brand_id uuid, p_doc_type text, p_at timestamptz default now())
returns text
language plpgsql
security definer
set search_path = core, public
as $$
declare
  v_fy smallint := core.financial_year(p_at);
  v_prefix text;
  v_n bigint;
begin
  select order_prefix into v_prefix from core.brands where id = p_brand_id;
  if v_prefix is null then
    raise exception 'BRAND_NOT_FOUND' using errcode = 'P0001';
  end if;
  insert into core.document_series (brand_id, doc_type, financial_year, next_value)
  values (p_brand_id, p_doc_type, v_fy, case when p_doc_type = 'order' then 100001 else 1 end)
  on conflict do nothing;
  update core.document_series set next_value = next_value + 1
   where brand_id = p_brand_id and doc_type = p_doc_type and financial_year = v_fy
  returning next_value - 1 into v_n;
  return v_prefix
    || case p_doc_type when 'invoice' then 'I' when 'credit_note' then 'C' when 'ticket' then 'T' else '' end
    || lpad((v_fy % 100)::text, 2, '0') || '-' || lpad(v_n::text, 7, '0');
end;
$$;
revoke all on function core.next_document_number(uuid, text, timestamptz) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Policy as data
-- ---------------------------------------------------------------------------
create table public.support_settings (
  id boolean primary key default true check (id),
  approval_above bigint not null default 50000,          -- paise: refunds above ₹500 need approval
  approve_full_order boolean not null default true,      -- refunding a whole order needs approval
  repeat_claims integer not null default 3,              -- this many claims ...
  repeat_claims_days integer not null default 30,        -- ... in this many days needs approval
  complaint_window_hours integer not null default 24,    -- item complaints after delivery
  first_response_minutes integer not null default 15,
  resolution_hours integer not null default 24,
  refund_settlement_text text not null default '5 to 7 working days to the original payment method',
  updated_at timestamptz not null default now()
);
insert into public.support_settings default values;
alter table public.support_settings enable row level security;
create policy "support_settings read" on public.support_settings for select using (true);
create policy "support_settings admin write" on public.support_settings for update using (public.is_admin()) with check (public.is_admin());

create table public.support_playbooks (
  category text primary key,
  title text not null,
  customer_label text not null,                          -- what the customer picks in the app
  item_issue boolean not null default false,             -- about specific items; complaint window applies
  photo_required boolean not null default false,
  remedy jsonb not null default '{}',                    -- {"kind":"refund","percent":100} | {"kind":"credit","tiers":[...]} | {"kind":"none"}
  steps text not null,                                   -- the agent's checklist (markdown)
  sort_order integer not null default 0
);
alter table public.support_playbooks enable row level security;
create policy "support_playbooks read" on public.support_playbooks for select using (true);
create policy "support_playbooks admin write" on public.support_playbooks for all using (public.is_admin()) with check (public.is_admin());

insert into public.support_playbooks (category, title, customer_label, item_issue, photo_required, remedy, steps, sort_order) values
('missing_item', 'Missing item', 'An item is missing', true, false, '{"kind":"refund","percent":100}',
$md$1. Open the order and confirm the item the customer names is on it; note quantity and price.
2. Check the order history: was the order delivered complete (any note from the store or rider)?
3. Check the customer's recent claims (shown on the ticket). 3 or more in 30 days needs approval.
4. Check refunds already paid on this order: never refund the same item twice.
5. Refund the item price x missing quantity, to the customer's choice (wallet now, or original method).
6. Reply with the amount and when they get it, then resolve.$md$, 1),
('damaged_item', 'Damaged or leaking item', 'An item arrived damaged or leaking', true, true, '{"kind":"refund","percent":100}',
$md$1. Look at the customer's photo; ask for one if it is missing or unclear.
2. Confirm the item is on the order.
3. Refund the damaged quantity at the item price (customer's choice of wallet or original method).
4. Add an internal note for the store about packing, then resolve.$md$, 2),
('wrong_item', 'Wrong item', 'I received a different item', true, true, '{"kind":"refund","percent":100}',
$md$1. Compare the photo with the order line: brand, variant and pack size.
2. Refund the ordered item that did not arrive. The customer may keep the wrong item.
3. Add an internal note for the store, then resolve.$md$, 3),
('quality', 'Quality: stale, spoiled or expired', 'Quality problem: stale, spoiled or expired', true, true, '{"kind":"refund","percent":100}',
$md$1. Check the photo, and for packed goods the expiry date on the pack.
2. Expired, spoiled or stale: refund the affected quantity in full.
3. Note the product and batch for the store's stock check (internal note), then resolve.$md$, 4),
('late_delivery', 'Late delivery', 'My order came late', false, false,
'{"kind":"credit","basis":"minutes_late","tiers":[{"from":15,"amount":2000},{"from":30,"amount":4000},{"from":60,"amount":7500}],"two_day_missed_slot":5000}',
$md$1. Measure lateness from the order timeline (promised time vs delivered), never from the customer's estimate.
2. 10-minute orders: 15-30 min late Rs 20, 30-60 min Rs 40, over 60 min Rs 75 wallet credit.
3. 2-day orders delivered outside the booked slot: Rs 50 wallet credit.
4. Apologise, credit, resolve. Anything more is outside policy and needs approval.$md$, 5),
('payment', 'Payment problem', 'Payment problem: charged but no order, or charged twice', false, false, '{"kind":"none"}',
$md$1. Open the order's payments. A payment that arrived after cancellation or a duplicate payment is refunded automatically: find its refund and status.
2. If money was taken and no refund exists, escalate to an admin with the payment id.
3. Tell the customer the refund status and the settlement time, then resolve.$md$, 6),
('refund_status', 'Where is my refund?', 'Where is my refund?', false, false, '{"kind":"none"}',
$md$1. Find the refunds on the order: status pending, submitted, processed or failed.
2. Processed: share the date and the settlement time. Failed: escalate to an admin.
3. Never pay again because a refund is slow.$md$, 7),
('rider_behaviour', 'Delivery partner behaviour', 'Problem with the delivery partner', false, false, '{"kind":"none"}',
$md$1. Thank the customer, record exactly what happened (internal note, with the rider's name from the order).
2. Escalate to an admin for follow-up with the rider. No automatic compensation; goodwill is outside policy.$md$, 8),
('shop_issue', 'B2B shop issue', 'Problem with the shop (B2B)', true, false, '{"kind":"refund","percent":100}',
$md$1. Read the order's business details and the shop's changes on the timeline.
2. Item problems follow the item procedures above (missing, damaged, wrong, quality).
3. Call the shop (contact on the store) and record the outcome as an internal note.$md$, 9),
('other', 'Something else', 'Something else', false, false, '{"kind":"none"}',
$md$1. Understand the request and categorise the ticket if a better category fits.
2. Anything involving money beyond policy needs approval.$md$, 10);

-- ---------------------------------------------------------------------------
-- Tickets and messages
-- ---------------------------------------------------------------------------
create table public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  ticket_number text not null unique,
  user_id uuid not null references public.profiles (id),
  order_id uuid references public.orders (id),
  category text not null references public.support_playbooks (category),
  status text not null default 'new' check (status in ('new', 'open', 'waiting_customer', 'waiting_approval', 'resolved', 'closed')),
  priority text not null default 'normal' check (priority in ('normal', 'high', 'urgent')),
  source text not null default 'app' check (source in ('app', 'web', 'phone', 'whatsapp', 'email')),
  refund_preference text not null default 'wallet' check (refund_preference in ('wallet', 'original')),
  assignee_id uuid references public.profiles (id),
  linked_ticket_id uuid references public.support_tickets (id),
  first_response_due timestamptz not null,
  first_response_at timestamptz,
  resolved_at timestamptz,
  rating integer check (rating between 1 and 5),
  rating_note text,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index support_tickets_inbox_idx on public.support_tickets (status, first_response_due);
create index support_tickets_user_idx on public.support_tickets (user_id, created_at desc);
create index support_tickets_order_idx on public.support_tickets (order_id);
create trigger support_tickets_set_updated_at before update on public.support_tickets for each row execute function public.set_updated_at();
alter table public.support_tickets enable row level security;
create policy "support_tickets owner read" on public.support_tickets for select using (user_id = auth.uid());
create policy "support_tickets agents read" on public.support_tickets for select using (public.is_support());

-- Items the customer says are affected (for item issues).
create table public.support_ticket_items (
  ticket_id uuid not null references public.support_tickets (id) on delete cascade,
  order_item_id uuid not null references public.order_items (id),
  quantity integer not null check (quantity > 0),
  primary key (ticket_id, order_item_id)
);
alter table public.support_ticket_items enable row level security;
create policy "support_ticket_items read" on public.support_ticket_items for select
  using (public.is_support() or exists (select 1 from public.support_tickets t where t.id = ticket_id and t.user_id = auth.uid()));

create table public.support_messages (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.support_tickets (id) on delete cascade,
  author_id uuid references public.profiles (id),
  author_kind text not null check (author_kind in ('customer', 'agent', 'system')),
  body text not null check (length(trim(body)) between 1 and 4000),
  internal boolean not null default false,            -- notes for agents only
  attachments text[] not null default '{}',           -- paths in the order-photos bucket
  created_at timestamptz not null default clock_timestamp()
);
create index support_messages_ticket_idx on public.support_messages (ticket_id, created_at);
alter table public.support_messages enable row level security;
create policy "support_messages owner read" on public.support_messages for select
  using (not internal and exists (select 1 from public.support_tickets t where t.id = ticket_id and t.user_id = auth.uid()));
create policy "support_messages agents read" on public.support_messages for select using (public.is_support());
-- Live conversation in the apps and the console (realtime applies the read policies above).
alter publication supabase_realtime add table public.support_messages;

create table public.support_refunds (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.support_tickets (id),
  order_id uuid references public.orders (id),
  amount bigint not null check (amount > 0),
  destination text not null check (destination in ('wallet', 'original', 'manual')),
  items jsonb not null default '[]',                   -- [{"order_item_id", "quantity"}]
  refund_id uuid references public.refunds (id),       -- original method: the payment refund queued
  reference text,                                      -- manual: bank / UPI transfer reference
  approved_by uuid references public.profiles (id),
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now()
);
create index support_refunds_order_idx on public.support_refunds (order_id);
alter table public.support_refunds enable row level security;
create policy "support_refunds read" on public.support_refunds for select
  using (public.is_support() or exists (select 1 from public.support_tickets t where t.id = ticket_id and t.user_id = auth.uid()));

create table public.support_approvals (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.support_tickets (id),
  amount bigint not null check (amount > 0),
  destination text not null check (destination in ('wallet', 'original', 'manual')),
  items jsonb not null default '[]',
  reference text,
  rules text[] not null,                               -- why approval is needed
  facts jsonb not null,                                -- what the agent saw (amount, claims, order total ...)
  note text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  requested_by uuid not null references public.profiles (id),
  decided_by uuid references public.profiles (id),
  decided_amount bigint,
  decided_note text,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create index support_approvals_pending_idx on public.support_approvals (status, created_at);
alter table public.support_approvals enable row level security;
create policy "support_approvals agents read" on public.support_approvals for select using (public.is_support());

create table public.support_actions (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.support_tickets (id),
  actor_id uuid references public.profiles (id),
  kind text not null,
  details jsonb not null default '{}',
  created_at timestamptz not null default clock_timestamp()
);
create index support_actions_ticket_idx on public.support_actions (ticket_id, created_at);
alter table public.support_actions enable row level security;
create policy "support_actions agents read" on public.support_actions for select using (public.is_support());

create or replace function public.support_log(p_ticket_id uuid, p_kind text, p_details jsonb default '{}')
returns void language sql security definer set search_path = public as $$
  insert into public.support_actions (ticket_id, actor_id, kind, details) values (p_ticket_id, auth.uid(), p_kind, coalesce(p_details, '{}'));
$$;

-- ---------------------------------------------------------------------------
-- Raising tickets
-- ---------------------------------------------------------------------------
create or replace function public.open_ticket(
  p_user_id uuid, p_order_id uuid, p_category text, p_body text, p_items jsonb, p_attachments text[],
  p_refund_preference text, p_source text, p_created_by uuid
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
  v_book public.support_playbooks%rowtype;
  v_settings public.support_settings%rowtype := (select s from public.support_settings s);
  v_brand uuid;
  v_id uuid;
  v_item record;
begin
  select * into v_book from public.support_playbooks where category = p_category;
  if not found then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if p_order_id is not null then
    select * into v_order from public.orders where id = p_order_id;
    if not found or v_order.user_id <> p_user_id then
      raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
    end if;
  elsif v_book.item_issue then
    raise exception 'ORDER_REQUIRED' using errcode = 'P0001';
  end if;
  v_brand := coalesce(v_order.brand_id, public.default_brand_id());

  insert into public.support_tickets (ticket_number, user_id, order_id, category, source, refund_preference, first_response_due, created_by)
  values (core.next_document_number(v_brand, 'ticket'), p_user_id, p_order_id, p_category, p_source,
          coalesce(p_refund_preference, 'wallet'), now() + make_interval(mins => v_settings.first_response_minutes), p_created_by)
  returning id into v_id;

  for v_item in select (e->>'order_item_id')::uuid as order_item_id, (e->>'quantity')::int as quantity from jsonb_array_elements(coalesce(p_items, '[]')) e loop
    if not exists (select 1 from public.order_items i where i.id = v_item.order_item_id and i.order_id = p_order_id and v_item.quantity between 1 and i.quantity) then
      raise exception 'BAD_REQUEST' using errcode = 'P0001';
    end if;
    insert into public.support_ticket_items (ticket_id, order_item_id, quantity) values (v_id, v_item.order_item_id, v_item.quantity);
  end loop;

  insert into public.support_messages (ticket_id, author_id, author_kind, body, attachments)
  values (v_id, p_user_id, 'customer', p_body, coalesce(p_attachments, '{}'));
  perform public.support_log(v_id, 'opened', jsonb_build_object('source', p_source, 'category', p_category));
  return v_id;
end;
$$;

-- Customer: "Get help". Item complaints must come within the complaint window after delivery and
-- name the affected items; photos are paths the customer uploaded under their own folder.
create or replace function public.create_support_ticket(p_order_id uuid, p_category text, p_body text, p_items jsonb default '[]', p_attachments text[] default '{}', p_refund_preference text default 'wallet')
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_book public.support_playbooks%rowtype;
  v_order public.orders%rowtype;
  v_hours integer := (select complaint_window_hours from public.support_settings);
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  select * into v_book from public.support_playbooks where category = p_category;
  if not found then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if exists (select 1 from unnest(coalesce(p_attachments, '{}')) a where a not like auth.uid()::text || '/%') or cardinality(coalesce(p_attachments, '{}')) > 5 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if v_book.item_issue then
    select * into v_order from public.orders where id = p_order_id and user_id = auth.uid();
    if not found then
      raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
    end if;
    if v_order.status <> 'delivered' or v_order.delivered_at < now() - make_interval(hours => v_hours) then
      raise exception 'COMPLAINT_WINDOW_CLOSED:%', v_hours using errcode = 'P0001';
    end if;
    if jsonb_array_length(coalesce(p_items, '[]')) = 0 then
      raise exception 'ITEMS_REQUIRED' using errcode = 'P0001';
    end if;
    if v_book.photo_required and cardinality(coalesce(p_attachments, '{}')) = 0 then
      raise exception 'PHOTO_REQUIRED' using errcode = 'P0001';
    end if;
  end if;
  -- One open ticket per order and issue; a second message goes to the existing ticket.
  if p_order_id is not null and exists (select 1 from public.support_tickets where order_id = p_order_id and category = p_category and user_id = auth.uid() and status not in ('resolved', 'closed')) then
    raise exception 'TICKET_ALREADY_OPEN' using errcode = 'P0001';
  end if;
  return public.open_ticket(auth.uid(), p_order_id, p_category, trim(p_body), p_items, p_attachments, p_refund_preference, 'app', auth.uid());
end;
$$;

create or replace function public.support_customer_reply(p_ticket_id uuid, p_body text, p_attachments text[] default '{}')
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from public.support_tickets where id = p_ticket_id and user_id = auth.uid()) then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if exists (select 1 from unnest(coalesce(p_attachments, '{}')) a where a not like auth.uid()::text || '/%') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  insert into public.support_messages (ticket_id, author_id, author_kind, body, attachments)
  values (p_ticket_id, auth.uid(), 'customer', trim(p_body), coalesce(p_attachments, '{}'));
  -- A reply reopens a resolved ticket and puts a waiting one back in the queue.
  update public.support_tickets set status = 'open', resolved_at = null
   where id = p_ticket_id and status in ('waiting_customer', 'resolved');
end;
$$;

create or replace function public.support_rate(p_ticket_id uuid, p_rating integer, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.support_tickets set rating = p_rating, rating_note = nullif(trim(p_note), '')
   where id = p_ticket_id and user_id = auth.uid() and status in ('resolved', 'closed');
  if not found then
    raise exception 'INVALID_TRANSITION' using errcode = 'P0001';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Agents
-- ---------------------------------------------------------------------------
create or replace function public.require_support()
returns void language plpgsql stable as $$
begin
  if not public.is_support() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
end;
$$;

-- Log a ticket for someone who phoned, messaged on WhatsApp or emailed. The complaint window does
-- not stop agents; they judge it (refunds outside policy need approval).
create or replace function public.support_log_ticket(p_phone text, p_order_number text, p_category text, p_body text, p_source text, p_refund_preference text default 'wallet')
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_digits text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_user uuid;
  v_order uuid;
begin
  perform public.require_support();
  if length(v_digits) = 10 then
    v_digits := '91' || v_digits;
  end if;
  select id into v_user from public.profiles where phone = v_digits;
  if v_user is null then
    raise exception 'USER_NOT_FOUND' using errcode = 'P0001';
  end if;
  if nullif(trim(p_order_number), '') is not null then
    select id into v_order from public.orders where order_number = upper(trim(p_order_number)) and user_id = v_user;
    if v_order is null then
      raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
    end if;
  end if;
  return public.open_ticket(v_user, v_order, p_category, trim(p_body), '[]', '{}', p_refund_preference, p_source, auth.uid());
end;
$$;

-- Reply to the customer (public) or add an internal note. A public reply is the first response
-- and waits for the customer.
create or replace function public.support_reply(p_ticket_id uuid, p_body text, p_internal boolean default false, p_attachments text[] default '{}')
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.require_support();
  if not exists (select 1 from public.support_tickets where id = p_ticket_id) then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  insert into public.support_messages (ticket_id, author_id, author_kind, body, internal, attachments)
  values (p_ticket_id, auth.uid(), 'agent', trim(p_body), p_internal, coalesce(p_attachments, '{}'));
  update public.support_tickets
     set assignee_id = coalesce(assignee_id, auth.uid()),
         first_response_at = case when not p_internal then coalesce(first_response_at, now()) else first_response_at end,
         status = case when not p_internal and status in ('new', 'open') then 'waiting_customer' when status = 'new' then 'open' else status end
   where id = p_ticket_id;
end;
$$;

create or replace function public.support_update_ticket(p_ticket_id uuid, p_status text default null, p_category text default null, p_priority text default null, p_assignee uuid default null, p_unassign boolean default false)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ticket public.support_tickets%rowtype;
begin
  perform public.require_support();
  select * into v_ticket from public.support_tickets where id = p_ticket_id for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if p_status is not null and p_status not in ('open', 'waiting_customer', 'resolved', 'closed') then
    raise exception 'INVALID_TRANSITION' using errcode = 'P0001';
  end if;
  if p_status in ('resolved', 'closed') and exists (select 1 from public.support_approvals where ticket_id = p_ticket_id and status = 'pending') then
    raise exception 'APPROVAL_PENDING' using errcode = 'P0001';
  end if;
  if p_assignee is not null and not exists (select 1 from public.profiles where id = p_assignee and role in ('support', 'admin')) then
    raise exception 'NOT_AN_AGENT' using errcode = 'P0001';
  end if;
  update public.support_tickets
     set status = coalesce(p_status, status),
         resolved_at = case when p_status in ('resolved', 'closed') then coalesce(resolved_at, now()) when p_status is not null then null else resolved_at end,
         category = coalesce(p_category, category),
         priority = coalesce(p_priority, priority),
         assignee_id = case when p_unassign then null else coalesce(p_assignee, assignee_id) end
   where id = p_ticket_id;
  perform public.support_log(p_ticket_id, 'updated', jsonb_strip_nulls(jsonb_build_object('status', p_status, 'category', p_category, 'priority', p_priority, 'assignee', p_assignee, 'unassigned', nullif(p_unassign, false))));
end;
$$;

create or replace function public.support_link_duplicate(p_ticket_id uuid, p_original uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.require_support();
  update public.support_tickets set linked_ticket_id = p_original, status = 'closed', resolved_at = now() where id = p_ticket_id and id <> p_original;
  perform public.support_log(p_ticket_id, 'linked_duplicate', jsonb_build_object('original', p_original));
end;
$$;

-- ---------------------------------------------------------------------------
-- Refunds: approval rules, then payment. Never more than the order total across all tickets, and
-- never the same item quantity twice.
-- ---------------------------------------------------------------------------
create or replace function public.pay_support_refund(p_ticket_id uuid, p_amount bigint, p_destination text, p_items jsonb, p_reference text, p_approved_by uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ticket public.support_tickets%rowtype;
  v_order public.orders%rowtype;
  v_payment public.payments%rowtype;
  v_refund uuid;
  v_id uuid;
  v_item record;
begin
  select * into v_ticket from public.support_tickets where id = p_ticket_id for update;
  select * into v_order from public.orders where id = v_ticket.order_id for update;
  if v_ticket.order_id is not null then
    if coalesce((select sum(amount) from public.support_refunds where order_id = v_ticket.order_id), 0) + p_amount > v_order.total then
      raise exception 'REFUND_EXCEEDS_ORDER' using errcode = 'P0001';
    end if;
    for v_item in select (e->>'order_item_id')::uuid as order_item_id, (e->>'quantity')::int as quantity from jsonb_array_elements(coalesce(p_items, '[]')) e loop
      if v_item.quantity + coalesce((select sum((x->>'quantity')::int) from public.support_refunds r, jsonb_array_elements(r.items) x
                                       where r.order_id = v_ticket.order_id and (x->>'order_item_id')::uuid = v_item.order_item_id), 0)
         > (select quantity from public.order_items where id = v_item.order_item_id and order_id = v_ticket.order_id) then
        raise exception 'ITEM_ALREADY_REFUNDED' using errcode = 'P0001';
      end if;
    end loop;
  end if;

  if p_destination = 'wallet' then
    update public.profiles set wallet_balance = wallet_balance + p_amount where id = v_ticket.user_id;
    insert into public.wallet_transactions (user_id, amount, kind, order_id, note)
    values (v_ticket.user_id, p_amount, 'refund', v_ticket.order_id, 'Support ' || v_ticket.ticket_number);
  elsif p_destination = 'original' then
    select * into v_payment from public.payments
     where order_id = v_ticket.order_id and provider = 'razorpay' and status in ('captured', 'partially_refunded')
     order by created_at limit 1;
    if not found then
      raise exception 'ORIGINAL_NOT_AVAILABLE' using errcode = 'P0001';  -- paid on delivery or by wallet: use wallet or manual
    end if;
    v_refund := public.queue_refund(v_payment.id, p_amount, 'Support ' || v_ticket.ticket_number);
  elsif p_destination = 'manual' then
    if nullif(trim(p_reference), '') is null then
      raise exception 'REFERENCE_REQUIRED' using errcode = 'P0001';
    end if;
  else
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;

  insert into public.support_refunds (ticket_id, order_id, amount, destination, items, refund_id, reference, approved_by, created_by)
  values (p_ticket_id, v_ticket.order_id, p_amount, p_destination, coalesce(p_items, '[]'), v_refund, nullif(trim(p_reference), ''), p_approved_by, auth.uid())
  returning id into v_id;
  perform public.support_log(p_ticket_id, 'refunded', jsonb_build_object('amount', p_amount, 'destination', p_destination, 'refund_id', v_refund, 'approved_by', p_approved_by));
  return v_id;
end;
$$;

-- An agent proposes a refund. If any approval rule applies (and the agent is not an admin), it
-- waits in Approvals with the facts the agent saw; otherwise it is paid now.
create or replace function public.support_refund(p_ticket_id uuid, p_amount bigint, p_destination text, p_items jsonb default '[]', p_off_policy boolean default false, p_note text default null, p_reference text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ticket public.support_tickets%rowtype;
  v_order public.orders%rowtype;
  v_settings public.support_settings%rowtype := (select s from public.support_settings s);
  v_claims integer;
  v_rules text[] := '{}';
  v_facts jsonb;
  v_approval uuid;
begin
  perform public.require_support();
  select * into v_ticket from public.support_tickets where id = p_ticket_id;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  select * into v_order from public.orders where id = v_ticket.order_id;
  select count(distinct t.id) into v_claims
    from public.support_tickets t join public.support_refunds r on r.ticket_id = t.id
   where t.user_id = v_ticket.user_id and r.created_at > now() - make_interval(days => v_settings.repeat_claims_days);

  if p_amount > v_settings.approval_above then v_rules := array_append(v_rules, 'above_amount'); end if;
  if v_settings.approve_full_order and v_order.id is not null and p_amount >= v_order.total then v_rules := array_append(v_rules, 'full_order'); end if;
  if v_claims + 1 >= v_settings.repeat_claims then v_rules := array_append(v_rules, 'repeat_claimant'); end if;
  if p_off_policy then v_rules := array_append(v_rules, 'off_policy'); end if;

  v_facts := jsonb_build_object('amount', p_amount, 'order_total', v_order.total, 'claims_in_window', v_claims,
                                'window_days', v_settings.repeat_claims_days, 'destination', p_destination, 'off_policy', p_off_policy);

  if cardinality(v_rules) > 0 and not public.is_admin() then
    insert into public.support_approvals (ticket_id, amount, destination, items, reference, rules, facts, note, requested_by)
    values (p_ticket_id, p_amount, p_destination, coalesce(p_items, '[]'), p_reference, v_rules, v_facts, nullif(trim(p_note), ''), auth.uid())
    returning id into v_approval;
    update public.support_tickets set status = 'waiting_approval' where id = p_ticket_id;
    perform public.support_log(p_ticket_id, 'approval_requested', v_facts || jsonb_build_object('rules', v_rules, 'approval_id', v_approval));
    return jsonb_build_object('status', 'approval_required', 'approval_id', v_approval, 'rules', v_rules);
  end if;

  return jsonb_build_object('status', 'paid', 'support_refund_id',
    public.pay_support_refund(p_ticket_id, p_amount, p_destination, p_items, p_reference, case when cardinality(v_rules) > 0 then auth.uid() end));
end;
$$;

-- Admin decides: approve (optionally a lower amount) or reject. The person who asked cannot approve.
create or replace function public.support_decide_approval(p_approval_id uuid, p_approve boolean, p_amount bigint default null, p_note text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ap public.support_approvals%rowtype;
  v_amount bigint;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into v_ap from public.support_approvals where id = p_approval_id for update;
  if not found or v_ap.status <> 'pending' then
    raise exception 'INVALID_TRANSITION' using errcode = 'P0001';
  end if;
  if v_ap.requested_by = auth.uid() then
    raise exception 'SELF_APPROVAL' using errcode = 'P0001';
  end if;
  v_amount := coalesce(p_amount, v_ap.amount);
  if p_approve and (v_amount <= 0 or v_amount > v_ap.amount) then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  update public.support_approvals
     set status = case when p_approve then 'approved' else 'rejected' end, decided_by = auth.uid(),
         decided_amount = case when p_approve then v_amount end, decided_note = nullif(trim(p_note), ''), decided_at = now()
   where id = p_approval_id;
  if p_approve then
    perform public.pay_support_refund(v_ap.ticket_id, v_amount, v_ap.destination, v_ap.items, v_ap.reference, auth.uid());
  end if;
  update public.support_tickets set status = 'open' where id = v_ap.ticket_id and status = 'waiting_approval';
  perform public.support_log(v_ap.ticket_id, 'approval_decided', jsonb_build_object('approval_id', p_approval_id, 'approved', p_approve, 'amount', v_amount, 'note', p_note));
end;
$$;

-- Cancel the ticket's order (support may cancel at any stage before delivery).
create or replace function public.support_cancel_order(p_ticket_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order uuid := (select order_id from public.support_tickets where id = p_ticket_id);
  v_res jsonb;
begin
  perform public.require_support();
  if v_order is null then
    raise exception 'ORDER_REQUIRED' using errcode = 'P0001';
  end if;
  v_res := public.cancel_order(v_order, auth.uid(), coalesce(nullif(trim(p_reason), ''), 'Cancelled by support'), false);
  perform public.support_log(p_ticket_id, 'cancelled_order', v_res);
  return v_res;
end;
$$;

-- Customer's claims history for the ticket view.
create or replace function public.support_customer_summary(p_user_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case when public.is_support() then jsonb_build_object(
    'orders', (select count(*) from public.orders where user_id = p_user_id and status = 'delivered'),
    'tickets', (select count(*) from public.support_tickets where user_id = p_user_id),
    'refunded_tickets_30d', (select count(distinct r.ticket_id) from public.support_refunds r join public.support_tickets t on t.id = r.ticket_id
                              where t.user_id = p_user_id and r.created_at > now() - interval '30 days'),
    'refunded_total', (select coalesce(sum(r.amount), 0) from public.support_refunds r join public.support_tickets t on t.id = r.ticket_id where t.user_id = p_user_id)
  ) end;
$$;

-- ---------------------------------------------------------------------------
-- Notifications: agent replies reach the customer's phone (notify-order handles type SUPPORT).
-- ---------------------------------------------------------------------------
create or replace function public.support_messages_notify()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_url text;
  v_key text;
begin
  if new.internal or new.author_kind <> 'agent' then
    return null;
  end if;
  if to_regclass('vault.decrypted_secrets') is null or to_regnamespace('net') is null then
    return null;
  end if;
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'ration_functions_url';
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'ration_service_role_key';
  if v_url is null or v_key is null then
    return null;
  end if;
  perform net.http_post(
    url := v_url || '/notify-order',
    body := jsonb_build_object('type', 'SUPPORT', 'table', 'support_messages', 'record',
              (select jsonb_build_object('ticket_id', t.id, 'ticket_number', t.ticket_number, 'user_id', t.user_id) from public.support_tickets t where t.id = new.ticket_id)),
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_key),
    timeout_milliseconds := 5000
  );
  return null;
end;
$$;
create trigger support_messages_notify after insert on public.support_messages
  for each row execute function public.support_messages_notify();

-- Photos on tickets: customers attach from their own folder (already allowed); agents attach under
-- support/<ticket id>/. Agents can see every ticket's photos; customers see their tickets' photos.
create or replace function public.order_photo_access(p_name text, p_write boolean)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_parts text[] := string_to_array(p_name, '/');
begin
  if auth.uid() is null then
    return false;
  end if;
  if v_parts[1] = auth.uid()::text then
    return true;
  end if;
  if v_parts[1] = 'bills' and v_parts[2] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' and public.can_work_store(v_parts[2]::uuid) then
    return true;
  end if;
  if v_parts[1] = 'support' and public.is_support() then
    return true;
  end if;
  if p_write then
    return false;
  end if;
  return exists (select 1 from public.photo_requests r where p_name = any (r.image_paths) and public.can_work_store(r.store_id))
      or exists (select 1 from public.orders o where o.bill_photo_path = p_name and o.user_id = auth.uid())
      or (public.is_support() and exists (select 1 from public.support_messages m where p_name = any (m.attachments)))
      or exists (select 1 from public.support_messages m join public.support_tickets t on t.id = m.ticket_id
                  where p_name = any (m.attachments) and not m.internal and t.user_id = auth.uid());
end;
$$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
revoke execute on function public.support_log(uuid, text, jsonb) from public, anon, authenticated;
revoke execute on function public.open_ticket(uuid, uuid, text, text, jsonb, text[], text, text, uuid) from public, anon, authenticated;
revoke execute on function public.pay_support_refund(uuid, bigint, text, jsonb, text, uuid) from public, anon, authenticated;
revoke execute on function public.support_messages_notify() from public, anon, authenticated;
revoke execute on function public.create_support_ticket(uuid, text, text, jsonb, text[], text) from public, anon;
revoke execute on function public.support_customer_reply(uuid, text, text[]) from public, anon;
revoke execute on function public.support_rate(uuid, integer, text) from public, anon;
revoke execute on function public.support_log_ticket(text, text, text, text, text, text) from public, anon;
revoke execute on function public.support_reply(uuid, text, boolean, text[]) from public, anon;
revoke execute on function public.support_update_ticket(uuid, text, text, text, uuid, boolean) from public, anon;
revoke execute on function public.support_link_duplicate(uuid, uuid) from public, anon;
revoke execute on function public.support_refund(uuid, bigint, text, jsonb, boolean, text, text) from public, anon;
revoke execute on function public.support_decide_approval(uuid, boolean, bigint, text) from public, anon;
revoke execute on function public.support_cancel_order(uuid, text) from public, anon;
revoke execute on function public.support_customer_summary(uuid) from public, anon;
