-- Store support and automatic ticket assignment.
--
-- Store tickets: RATION store staff report stock problems (goods received, wrong stock, damage,
-- transfers) from the console. Store staff never change stock themselves: the support agent
-- handling a ticket (customer or store) changes the stock of that ticket's location, and the
-- change is recorded against the ticket. Admins can always change stock.
--
-- Agents are customer support, store support or both (support_agents), each queue with its own
-- limit of open tickets and a preferred queue. An agent is online while their console is open
-- (a heartbeat every minute); new tickets go to the online agent with the fewest open tickets of
-- that kind, waiting tickets are handed out as agents come online or free up, and tickets an agent
-- has not answered go back to the queue once they have been away for 10 minutes.

-- ---------------------------------------------------------------------------
-- Ticket kinds and store topics
-- ---------------------------------------------------------------------------
alter table public.support_playbooks add column kind text not null default 'customer' check (kind in ('customer', 'store'));

insert into public.support_playbooks (category, kind, title, customer_label, item_issue, photo_required, steps, sort_order) values
  ('stock_received', 'store', 'Goods received', 'Goods arrived: please record them', false, true,
   E'1. Open the bill photo and check the supplier, bill number and quantities with the staff member.\n2. Record each product as Goods received from this ticket (quantity, unit cost, bill number).\n3. Reply with what you recorded, then resolve.', 110),
  ('stock_wrong', 'store', 'Stock shown is wrong', 'The stock shown for a product is wrong', false, false,
   E'1. Ask the staff member to count the product on the shelf.\n2. Record the count from this ticket; the difference is logged.\n3. If open orders hold more than the count, the console lists them: tell the store which orders cannot be filled.\n4. Resolve.', 120),
  ('stock_damaged', 'store', 'Damaged or expired stock', 'Damaged or expired stock to write off', false, true,
   E'1. Check the photo.\n2. Record Damage with the quantity and the reason.\n3. Resolve.', 130),
  ('stock_transfer', 'store', 'Move stock between locations', 'Move stock to another location', false, false,
   E'1. Confirm the product, quantity and the location it goes to.\n2. Record the transfer from this ticket.\n3. Resolve.', 140),
  ('store_other', 'store', 'Other store issue', 'Something else', false, false,
   E'1. Find out what the store needs.\n2. Fix it, or pass it to an admin.\n3. Resolve.', 150);

alter table public.support_tickets
  add column kind text not null default 'customer' check (kind in ('customer', 'store')),
  add column store_id uuid references public.stores (id);
create index support_tickets_queue_idx on public.support_tickets (kind, assignee_id, status);
update public.support_tickets t set store_id = o.store_id from public.orders o where o.id = t.order_id and t.store_id is null;

-- A ticket's topic must match its kind; a customer's ticket about an order belongs to that
-- order's location (so the agent can correct that location's stock).
create or replace function public.support_tickets_fill()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (select kind from public.support_playbooks where category = new.category) is distinct from new.kind then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if new.store_id is null and new.order_id is not null then
    new.store_id := (select store_id from public.orders where id = new.order_id);
  end if;
  return new;
end;
$$;
create trigger support_tickets_fill before insert or update of category, kind on public.support_tickets
  for each row execute function public.support_tickets_fill();

-- Store staff see their locations' store tickets and the conversation (not internal notes).
create policy "support_tickets store read" on public.support_tickets for select
  using (kind = 'store' and public.is_location_staff(store_id));
create policy "support_messages store read" on public.support_messages for select
  using (not internal and exists (select 1 from public.support_tickets t
                                   where t.id = ticket_id and t.kind = 'store' and public.is_location_staff(t.store_id)));

create or replace function public.create_store_ticket(p_store_id uuid, p_category text, p_body text, p_attachments text[] default '{}')
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_settings public.support_settings%rowtype := (select s from public.support_settings s);
  v_book public.support_playbooks%rowtype;
  v_id uuid;
begin
  if (select kind from public.stores where id = p_store_id) not in ('dark_store', 'godown') or not public.is_location_staff(p_store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into v_book from public.support_playbooks where category = p_category and kind = 'store';
  if not found or nullif(trim(p_body), '') is null then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if v_book.photo_required and coalesce(array_length(p_attachments, 1), 0) = 0 then
    raise exception 'PHOTO_REQUIRED' using errcode = 'P0001';
  end if;
  if exists (select 1 from unnest(coalesce(p_attachments, '{}')) a where a not like auth.uid()::text || '/%') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  insert into public.support_tickets (ticket_number, user_id, category, kind, store_id, source, first_response_due, created_by)
  values (core.next_document_number(public.default_brand_id(), 'ticket'), auth.uid(), p_category, 'store', p_store_id, 'web',
          now() + make_interval(mins => v_settings.first_response_minutes), auth.uid())
  returning id into v_id;
  insert into public.support_messages (ticket_id, author_id, author_kind, body, attachments)
  values (v_id, auth.uid(), 'customer', trim(p_body), coalesce(p_attachments, '{}'));
  perform public.support_log(v_id, 'opened', jsonb_build_object('source', 'store', 'category', p_category));
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Stock changes through a ticket
-- ---------------------------------------------------------------------------
-- p_force: lower stock below what open orders hold (they are listed in the refusal first).
drop function public.apply_stock_change(uuid, uuid, integer, text, text, text, bigint);
create function public.apply_stock_change(p_store_id uuid, p_product_id uuid, p_delta integer, p_kind text, p_ref text, p_note text, p_cost bigint default null, p_force boolean default false)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_inv public.inventory%rowtype;
begin
  insert into public.inventory (store_id, product_id, quantity) values (p_store_id, p_product_id, 0) on conflict do nothing;
  select * into v_inv from public.inventory where store_id = p_store_id and product_id = p_product_id for update;
  if v_inv.quantity + p_delta < v_inv.reserved and not p_force then
    raise exception 'STOCK_BELOW_RESERVED:%', v_inv.reserved using errcode = 'P0001';
  end if;
  if v_inv.quantity + p_delta < 0 then
    raise exception 'INVALID_QUANTITY' using errcode = 'P0001';
  end if;
  perform public.set_stock_context(p_kind, p_ref, p_note, p_cost);
  update public.inventory set quantity = quantity + p_delta, updated_at = now() where store_id = p_store_id and product_id = p_product_id;
  perform public.set_stock_context(null);
  return v_inv.quantity + p_delta;
end;
$$;
revoke execute on function public.apply_stock_change(uuid, uuid, integer, text, text, text, bigint, boolean) from public, anon, authenticated;

-- Open orders at a location holding a product: shown before stock goes below what they hold.
create or replace function public.orders_holding_stock(p_store_id uuid, p_product_id uuid)
returns table (order_id uuid, order_number text, status public.order_status, quantity integer)
language sql stable security definer set search_path = public as $$
  select o.id, o.order_number, o.status, i.quantity
    from public.orders o join public.order_items i on i.order_id = o.id
   where public.is_support() and o.store_id = p_store_id and i.product_id = p_product_id
     and o.status not in ('delivered', 'cancelled', 'refunded', 'pending_payment')
   order by o.created_at;
$$;

-- kind: intake, return (stock in); outtake, damage (stock out); count (set to the counted
-- quantity); transfer (to p_to_store, another dark store or godown).
create or replace function public.support_stock_change(
  p_ticket_id uuid,
  p_product_id uuid,
  p_kind text,
  p_quantity integer,
  p_note text default null,
  p_reference text default null,
  p_unit_cost bigint default null,
  p_to_store uuid default null,
  p_force boolean default false
)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_ticket public.support_tickets%rowtype;
  v_current integer;
  v_after integer;
  v_ref text;
  v_note text;
  v_product text;
begin
  perform public.require_support();
  select * into v_ticket from public.support_tickets where id = p_ticket_id for update;
  if not found then
    raise exception 'TICKET_NOT_FOUND' using errcode = 'P0001';
  end if;
  if v_ticket.status in ('resolved', 'closed') then
    raise exception 'TICKET_CLOSED' using errcode = 'P0001';
  end if;
  if v_ticket.assignee_id is distinct from auth.uid() and not public.is_admin() then
    raise exception 'NOT_ASSIGNED' using errcode = 'P0001';
  end if;
  if v_ticket.store_id is null or (select kind from public.stores where id = v_ticket.store_id) not in ('dark_store', 'godown') then
    raise exception 'NOT_A_RATION_LOCATION' using errcode = 'P0001';
  end if;
  if p_kind not in ('intake', 'return', 'outtake', 'damage', 'count', 'transfer') or p_quantity is null or p_quantity < 0
     or (p_kind <> 'count' and p_quantity = 0) or nullif(trim(p_note), '') is null then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  select name || ' ' || unit_label into v_product from public.products where id = p_product_id;
  if v_product is null then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  v_ref := v_ticket.ticket_number || coalesce(' · ' || nullif(trim(p_reference), ''), '');
  v_note := trim(p_note);

  if p_kind = 'transfer' then
    if p_to_store is null or p_to_store = v_ticket.store_id or (select kind from public.stores where id = p_to_store) not in ('dark_store', 'godown') then
      raise exception 'NOT_A_RATION_LOCATION' using errcode = 'P0001';
    end if;
    v_after := public.apply_stock_change(v_ticket.store_id, p_product_id, -p_quantity, 'transfer_out', v_ref, v_note, null, p_force);
    perform public.apply_stock_change(p_to_store, p_product_id, p_quantity, 'transfer_in', v_ref, v_note);
  elsif p_kind = 'count' then
    select quantity into v_current from public.inventory where store_id = v_ticket.store_id and product_id = p_product_id;
    v_after := public.apply_stock_change(v_ticket.store_id, p_product_id, p_quantity - coalesce(v_current, 0), 'count', v_ref, v_note, null, p_force);
  else
    v_after := public.apply_stock_change(v_ticket.store_id, p_product_id,
      case when p_kind in ('intake', 'return') then p_quantity else -p_quantity end,
      p_kind, v_ref, v_note, case when p_kind = 'intake' then p_unit_cost end, p_force);
  end if;

  perform public.support_log(p_ticket_id, 'stock_change', jsonb_strip_nulls(jsonb_build_object(
    'product_id', p_product_id, 'product', v_product, 'kind', p_kind, 'quantity', p_quantity, 'to_store', p_to_store,
    'stock_after', v_after, 'forced', nullif(p_force, false), 'reference', nullif(trim(p_reference), ''))));
  insert into public.support_messages (ticket_id, author_id, author_kind, body, internal)
  values (p_ticket_id, auth.uid(), 'system',
          format('Stock %s: %s × %s (%s). Stock now %s.', replace(p_kind, '_', ' '), p_quantity, v_product, v_note, v_after), true);
  return v_after;
end;
$$;

-- ---------------------------------------------------------------------------
-- Agents: kinds, limits, presence
-- ---------------------------------------------------------------------------
create table public.support_agents (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  handles_customer boolean not null default true,
  handles_store boolean not null default false,
  customer_limit integer not null default 8 check (customer_limit between 0 and 100),
  store_limit integer not null default 5 check (store_limit between 0 and 100),
  first_queue text not null default 'customer' check (first_queue in ('customer', 'store')),
  online boolean not null default false,
  last_seen_at timestamptz,
  last_assigned_at timestamptz
);
alter table public.support_agents enable row level security;
create policy "support_agents read" on public.support_agents for select using (user_id = auth.uid() or public.is_support());
create policy "support_agents admin write" on public.support_agents for all using (public.is_admin()) with check (public.is_admin());

-- Every existing support agent starts as customer support.
insert into public.support_agents (user_id) select id from public.profiles where role = 'support' on conflict do nothing;

create or replace function public.support_agent_online(p_user_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select online and last_seen_at > now() - interval '3 minutes' from public.support_agents where user_id = p_user_id), false);
$$;

create or replace function public.support_open_count(p_user_id uuid, p_kind text)
returns integer language sql stable security definer set search_path = public as $$
  select count(*)::integer from public.support_tickets
   where assignee_id = p_user_id and kind = p_kind and status not in ('resolved', 'closed');
$$;

-- Gives a waiting ticket to the online agent of that kind with the fewest open tickets below
-- their limit (ties: the one who got a ticket longest ago). Leaves it in the queue otherwise.
create or replace function public.support_auto_assign(p_ticket_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_ticket public.support_tickets%rowtype;
  v_agent uuid;
begin
  select * into v_ticket from public.support_tickets where id = p_ticket_id for update;
  if not found or v_ticket.assignee_id is not null or v_ticket.status in ('resolved', 'closed') then
    return null;
  end if;
  select a.user_id into v_agent
    from public.support_agents a join public.profiles p on p.id = a.user_id and p.role = 'support'
   where public.support_agent_online(a.user_id)
     and case v_ticket.kind when 'store' then a.handles_store and public.support_open_count(a.user_id, 'store') < a.store_limit
                            else a.handles_customer and public.support_open_count(a.user_id, 'customer') < a.customer_limit end
   order by public.support_open_count(a.user_id, v_ticket.kind), a.last_assigned_at nulls first
   limit 1;
  if v_agent is null then
    return null;
  end if;
  update public.support_tickets set assignee_id = v_agent where id = p_ticket_id;
  update public.support_agents set last_assigned_at = now() where user_id = v_agent;
  insert into public.support_actions (ticket_id, actor_id, kind, details) values (p_ticket_id, null, 'assigned', jsonb_build_object('assignee', v_agent, 'auto', true));
  return v_agent;
end;
$$;

create or replace function public.support_tickets_auto_assign()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.assignee_id is null then
    perform public.support_auto_assign(new.id);
  end if;
  return null;
end;
$$;
create trigger support_tickets_auto_assign after insert on public.support_tickets
  for each row execute function public.support_tickets_auto_assign();

-- Hands waiting tickets to one agent, preferred queue first, up to each queue's limit.
create or replace function public.support_fill_agent(p_user_id uuid)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_agent public.support_agents%rowtype;
  v_kind text;
  v_ticket uuid;
  v_given integer := 0;
begin
  select * into v_agent from public.support_agents where user_id = p_user_id;
  if not found or not public.support_agent_online(p_user_id) then
    return 0;
  end if;
  foreach v_kind in array case v_agent.first_queue when 'store' then array['store', 'customer'] else array['customer', 'store'] end loop
    continue when (v_kind = 'store' and not v_agent.handles_store) or (v_kind = 'customer' and not v_agent.handles_customer);
    while public.support_open_count(p_user_id, v_kind) < case v_kind when 'store' then v_agent.store_limit else v_agent.customer_limit end loop
      select id into v_ticket from public.support_tickets
       where kind = v_kind and assignee_id is null and status not in ('resolved', 'closed')
       order by case priority when 'urgent' then 0 when 'high' then 1 else 2 end, created_at
       limit 1 for update skip locked;
      exit when v_ticket is null;
      update public.support_tickets set assignee_id = p_user_id where id = v_ticket;
      insert into public.support_actions (ticket_id, actor_id, kind, details) values (v_ticket, null, 'assigned', jsonb_build_object('assignee', p_user_id, 'auto', true));
      v_given := v_given + 1;
    end loop;
  end loop;
  if v_given > 0 then
    update public.support_agents set last_assigned_at = now() where user_id = p_user_id;
  end if;
  return v_given;
end;
$$;

-- Tickets an agent has not answered go back to the queue (and to an online agent, if any) once
-- the agent has been away for 10 minutes.
create or replace function public.support_requeue_stale()
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_ticket uuid;
  v_moved integer := 0;
begin
  for v_ticket in
    select t.id from public.support_tickets t join public.support_agents a on a.user_id = t.assignee_id
     where t.status not in ('resolved', 'closed') and t.first_response_at is null
       and coalesce(a.last_seen_at, '-infinity') < now() - interval '10 minutes'
     for update of t skip locked
  loop
    update public.support_tickets set assignee_id = null where id = v_ticket;
    insert into public.support_actions (ticket_id, actor_id, kind, details) values (v_ticket, null, 'requeued', jsonb_build_object('reason', 'agent away'));
    perform public.support_auto_assign(v_ticket);
    v_moved := v_moved + 1;
  end loop;
  return v_moved;
end;
$$;

-- The console calls this every minute while a support agent has it open.
create or replace function public.support_heartbeat()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_agent public.support_agents%rowtype;
begin
  if public.current_role() <> 'support' then
    return null;
  end if;
  insert into public.support_agents (user_id, online, last_seen_at) values (auth.uid(), true, now())
  on conflict (user_id) do update set online = true, last_seen_at = now()
  returning * into v_agent;
  perform public.support_requeue_stale();
  perform public.support_fill_agent(auth.uid());
  return jsonb_build_object(
    'handles_customer', v_agent.handles_customer, 'handles_store', v_agent.handles_store,
    'customer_open', public.support_open_count(auth.uid(), 'customer'), 'customer_limit', v_agent.customer_limit,
    'store_open', public.support_open_count(auth.uid(), 'store'), 'store_limit', v_agent.store_limit);
end;
$$;

create or replace function public.support_go_offline()
returns void language sql security definer set search_path = public as $$
  update public.support_agents set online = false where user_id = auth.uid();
$$;

-- When an agent resolves or hands back a ticket, they may take the next one waiting.
create or replace function public.support_tickets_refill()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.assignee_id is not null and (new.status in ('resolved', 'closed') or new.assignee_id is distinct from old.assignee_id) then
    perform public.support_fill_agent(old.assignee_id);
  end if;
  return null;
end;
$$;
create trigger support_tickets_refill after update of status, assignee_id on public.support_tickets
  for each row when (old.status is distinct from new.status or old.assignee_id is distinct from new.assignee_id)
  execute function public.support_tickets_refill();

-- New support agents get their settings row (customer support by default).
create or replace function public.profiles_support_agent()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.role = 'support' then
    insert into public.support_agents (user_id) values (new.id) on conflict do nothing;
  end if;
  return null;
end;
$$;
create trigger profiles_support_agent after insert or update of role on public.profiles
  for each row execute function public.profiles_support_agent();

-- Store tickets: any staff member of that location may reply (and attach photos from their folder).
create or replace function public.support_customer_reply(p_ticket_id uuid, p_body text, p_attachments text[] default '{}')
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from public.support_tickets
                  where id = p_ticket_id and (user_id = auth.uid() or (kind = 'store' and public.is_location_staff(store_id)))) then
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

-- Admins in the Stock register may also go below what open orders hold, after confirming.
drop function public.staff_record_stock(uuid, uuid, text, integer, text, text, bigint);
create function public.staff_record_stock(p_store_id uuid, p_product_id uuid, p_kind text, p_quantity integer, p_note text default null, p_reference text default null, p_unit_cost bigint default null, p_force boolean default false)
returns integer language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_kind not in ('intake', 'outtake', 'return', 'damage') or p_quantity is null or p_quantity <= 0 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if (select kind from public.stores where id = p_store_id) not in ('dark_store', 'godown') then
    raise exception 'NOT_A_RATION_LOCATION' using errcode = 'P0001';
  end if;
  return public.apply_stock_change(p_store_id, p_product_id,
    case when p_kind in ('intake', 'return') then p_quantity else -p_quantity end,
    p_kind, p_reference, p_note, case when p_kind = 'intake' then p_unit_cost end, p_force);
end;
$$;

drop function public.staff_count_stock(uuid, uuid, integer, text);
create function public.staff_count_stock(p_store_id uuid, p_product_id uuid, p_counted integer, p_note text default null, p_force boolean default false)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_current integer;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_counted is null or p_counted < 0 then
    raise exception 'INVALID_QUANTITY' using errcode = 'P0001';
  end if;
  select quantity into v_current from public.inventory where store_id = p_store_id and product_id = p_product_id;
  return public.apply_stock_change(p_store_id, p_product_id, p_counted - coalesce(v_current, 0), 'count', null, coalesce(p_note, 'Stock count'), null, p_force);
end;
$$;
