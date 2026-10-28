-- 0034: order changes that come from a customer service ticket.
--
-- * Support agents prepare the change on the ticket (fewer or no units of the order's lines, e.g. a
--   missing item); nothing changes until an admin checks the ticket and approves it in Approvals.
--   Approved, the order lines are marked (reduced / removed, with the quantity before), totals
--   follow (fees stay as they were), the stock register follows (a delivered order's items go back
--   in a return line naming the ticket; a simulated order stays balanced), nobody is alerted.
-- * The change shows only on the company side. Before an order's first ticket change, a copy of the
--   order as placed is kept in order_customer_copies: the customer's app and website keep showing
--   that original order (and invoice), and the ticket shows a preview of what changed. The same
--   applies when an admin edits an order with "this change comes from a customer service ticket".
-- * Edits during an order's progress alert people only for real orders, never simulated ones.

-- ---------------------------------------------------------------------------
-- The order as the customer placed it, and the ticket changes made since
-- ---------------------------------------------------------------------------
create table public.order_customer_copies (
  order_id uuid primary key,          -- no foreign key: the copy outlives a void and comes back with it
  snapshot jsonb not null,            -- admin_order_snapshot before the first ticket change
  edits jsonb not null default '[]',  -- [{ticket_id, ticket_number, at, lines: [{item_id, name, unit_label, from, to}]}]
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.order_customer_copies enable row level security;
create policy "order_customer_copies read" on public.order_customer_copies for select
  using (public.is_support() or exists (select 1 from public.orders o where o.id = order_id and o.user_id = auth.uid()));

-- Keeps the original (once) and appends what this ticket changed in the order's lines.
create or replace function public.record_ticket_change(p_order_id uuid, p_ticket_id uuid, p_before jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_lines jsonb;
  v_number text := (select ticket_number from public.support_tickets where id = p_ticket_id);
begin
  select coalesce(jsonb_agg(jsonb_build_object('item_id', coalesce(a.id, b.id), 'name', coalesce(a.name, b.name), 'unit_label', coalesce(a.unit_label, b.unit_label),
                                               'from', coalesce(b.quantity, 0), 'to', coalesce(a.quantity, 0)) order by coalesce(a.name, b.name)), '[]'::jsonb)
    into v_lines
    from (select x.id, x.name, x.unit_label, x.quantity from jsonb_populate_recordset(null::public.order_items, p_before->'items') x) b
    full join (select i.id, i.name, i.unit_label, i.quantity from public.order_items i where i.order_id = p_order_id) a on a.id = b.id
   where coalesce(a.quantity, 0) <> coalesce(b.quantity, 0);
  if jsonb_array_length(v_lines) = 0 then
    return v_lines;
  end if;
  insert into public.order_customer_copies (order_id, snapshot) values (p_order_id, p_before) on conflict (order_id) do nothing;
  update public.order_customer_copies
     set edits = edits || jsonb_build_array(jsonb_build_object('ticket_id', p_ticket_id, 'ticket_number', v_number, 'at', now(), 'lines', v_lines)),
         updated_at = now()
   where order_id = p_order_id;
  return v_lines;
end;
$$;

-- Admin edits: ticket changes are recorded the same way; alerts only for real orders in progress.
alter function public.admin_update_order(uuid, jsonb, jsonb, jsonb, uuid, boolean, text) rename to admin_update_order_silent;
revoke execute on function public.admin_update_order_silent(uuid, jsonb, jsonb, jsonb, uuid, boolean, text) from public, anon, authenticated;
create function public.admin_update_order(
  p_order_id uuid, p_fields jsonb default '{}'::jsonb, p_items jsonb default null, p_events jsonb default null,
  p_ticket_id uuid default null, p_notify boolean default false, p_note text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_before jsonb;
  v_result jsonb;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_ticket_id is not null then
    v_before := public.admin_order_snapshot(p_order_id);
  end if;
  v_result := public.admin_update_order_silent(p_order_id, p_fields, p_items, p_events, p_ticket_id,
    coalesce(p_notify, false) and not exists (select 1 from public.simulated_orders where order_id = p_order_id), p_note);
  if p_ticket_id is not null then
    perform public.record_ticket_change(p_order_id, p_ticket_id, v_before);
  end if;
  return v_result;
end;
$$;

-- ---------------------------------------------------------------------------
-- Changes prepared by support, decided by an admin
-- ---------------------------------------------------------------------------
create table public.support_order_edits (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.support_tickets (id) on delete cascade,
  order_id uuid not null,             -- no foreign key, like the other admin records
  order_number text not null,
  lines jsonb not null,               -- [{item_id, name, unit_label, from, to}]
  note text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'withdrawn')),
  requested_by uuid not null references public.profiles (id),
  decided_by uuid references public.profiles (id),
  decided_note text,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create index support_order_edits_pending_idx on public.support_order_edits (status, created_at);
create index support_order_edits_ticket_idx on public.support_order_edits (ticket_id, created_at);
alter table public.support_order_edits enable row level security;
create policy "support_order_edits agents read" on public.support_order_edits for select using (public.is_support());

-- p_lines: [{item_id, quantity}] the new quantity of each changed line (lower than now; 0 removes it).
create or replace function public.support_propose_order_edit(p_ticket_id uuid, p_lines jsonb, p_note text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_ticket public.support_tickets%rowtype;
  v_order public.orders%rowtype;
  v_lines jsonb;
  v_bad integer;
  v_left integer;
  v_id uuid;
begin
  perform public.require_support();
  select * into v_ticket from public.support_tickets where id = p_ticket_id for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if v_ticket.status in ('resolved', 'closed') then
    raise exception 'TICKET_CLOSED' using errcode = 'P0001';
  end if;
  select * into v_order from public.orders where id = v_ticket.order_id;
  if not found then
    raise exception 'ORDER_REQUIRED' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.support_order_edits where ticket_id = p_ticket_id and status = 'pending') then
    raise exception 'EDIT_PENDING' using errcode = 'P0001';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  select count(*) filter (where i.id is null or (x->>'quantity')::int is null or (x->>'quantity')::int < 0 or (x->>'quantity')::int >= i.quantity),
         coalesce(jsonb_agg(jsonb_build_object('item_id', i.id, 'name', i.name, 'unit_label', i.unit_label, 'from', i.quantity, 'to', (x->>'quantity')::int)
                            order by i.name) filter (where i.id is not null), '[]'::jsonb)
    into v_bad, v_lines
    from jsonb_array_elements(p_lines) x
    left join public.order_items i on i.id = (x->>'item_id')::uuid and i.order_id = v_order.id;
  if v_bad > 0 then
    raise exception 'INVALID_CHANGE' using errcode = 'P0001';  -- only fewer units of this order's lines
  end if;
  select coalesce(sum(case when l.item_id is null then i.quantity else l.to_qty end), 0) into v_left
    from public.order_items i
    left join (select (e->>'item_id')::uuid as item_id, (e->>'to')::int as to_qty from jsonb_array_elements(v_lines) e) l on l.item_id = i.id
   where i.order_id = v_order.id;
  if v_left = 0 then
    raise exception 'ORDER_WOULD_BE_EMPTY' using errcode = 'P0001';  -- cancel or refund the order instead
  end if;
  insert into public.support_order_edits (ticket_id, order_id, order_number, lines, note, requested_by)
  values (p_ticket_id, v_order.id, v_order.order_number, v_lines, nullif(trim(p_note), ''), auth.uid())
  returning id into v_id;
  update public.support_tickets set status = 'waiting_approval' where id = p_ticket_id;
  perform public.support_log(p_ticket_id, 'order_edit_requested', jsonb_build_object('edit_id', v_id, 'lines', v_lines));
  insert into public.support_messages (ticket_id, author_id, author_kind, body, internal)
  values (p_ticket_id, auth.uid(), 'system', format('Order change prepared for approval (%s line(s)).', jsonb_array_length(v_lines)), true);
  return v_id;
end;
$$;

-- Back to "open" once nothing on the ticket waits for an admin.
create or replace function public.support_ticket_reopen_if_free(p_ticket_id uuid)
returns void language sql security definer set search_path = public as $$
  update public.support_tickets set status = 'open'
   where id = p_ticket_id and status = 'waiting_approval'
     and not exists (select 1 from public.support_approvals where ticket_id = p_ticket_id and status = 'pending')
     and not exists (select 1 from public.support_order_edits where ticket_id = p_ticket_id and status = 'pending');
$$;

create or replace function public.support_withdraw_order_edit(p_edit_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v public.support_order_edits%rowtype;
begin
  perform public.require_support();
  update public.support_order_edits set status = 'withdrawn', decided_by = auth.uid(), decided_at = now()
   where id = p_edit_id and status = 'pending' and (requested_by = auth.uid() or public.is_admin())
  returning * into v;
  if not found then
    raise exception 'INVALID_TRANSITION' using errcode = 'P0001';
  end if;
  perform public.support_ticket_reopen_if_free(v.ticket_id);
  perform public.support_log(v.ticket_id, 'order_edit_withdrawn', jsonb_build_object('edit_id', p_edit_id));
end;
$$;

-- Admin: approve (the change is made now) or reject. The person who prepared it cannot approve it.
create or replace function public.admin_decide_order_edit(p_edit_id uuid, p_approve boolean, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v public.support_order_edits%rowtype;
  v_order public.orders%rowtype;
  v_ticket_number text;
  v_simulated boolean;
  v_before jsonb;
  v_stock_before jsonb;
  v_after jsonb;
  l record;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into v from public.support_order_edits where id = p_edit_id for update;
  if not found or v.status <> 'pending' then
    raise exception 'INVALID_TRANSITION' using errcode = 'P0001';
  end if;
  if v.requested_by = auth.uid() then
    raise exception 'SELF_APPROVAL' using errcode = 'P0001';
  end if;

  if p_approve then
    select * into v_order from public.orders where id = v.order_id for update;
    if not found then
      raise exception 'ORDER_REQUIRED' using errcode = 'P0001';
    end if;
    -- The order must still be as the agent saw it.
    if exists (select 1 from jsonb_array_elements(v.lines) e left join public.order_items i on i.id = (e->>'item_id')::uuid
                where i.id is null or i.quantity <> (e->>'from')::int) then
      raise exception 'STALE_EDIT' using errcode = 'P0001';
    end if;
    perform set_config('ration.silent', 'on', true);
    v_ticket_number := (select ticket_number from public.support_tickets where id = v.ticket_id);
    v_simulated := exists (select 1 from public.simulated_orders where order_id = v.order_id);
    v_before := public.admin_order_snapshot(v.order_id);
    v_stock_before := public.order_stock_rows(v.order_id);

    for l in select (e->>'item_id')::uuid as item_id, (e->>'to')::int as qty from jsonb_array_elements(v.lines) e loop
      update public.order_items
         set original_quantity = coalesce(original_quantity, quantity),
             change = case when l.qty = 0 then 'removed' else 'reduced' end
       where id = l.item_id;
      perform public.set_line_amounts(l.item_id, l.qty);
    end loop;
    -- Totals follow the lines; the fees stay as they were.
    update public.orders o
       set subtotal = x.subtotal, total = greatest(0, x.subtotal - o.discount) + o.delivery_fee + o.handling_fee + o.tip
      from (select coalesce(sum(line_total), 0) as subtotal from public.order_items where order_id = v.order_id) x
     where o.id = v.order_id;
    update public.payments p set amount = o.total from public.orders o where o.id = v.order_id and p.order_id = o.id and p.status = 'created';

    -- Stock: reservations always follow; a delivered real order's items go back naming the ticket.
    perform public.apply_order_stock_change(v_stock_before, public.order_stock_rows(v.order_id), not v_simulated,
                                            v_order.order_number, 'Support ticket ' || v_ticket_number);
    if v_simulated then
      perform public.balance_simulated_stock(v.order_id, true, 'Support ticket ' || v_ticket_number);
    end if;

    perform public.record_ticket_change(v.order_id, v.ticket_id, v_before);
    v_after := public.admin_order_snapshot(v.order_id);
    perform public.admin_log('edit', v.order_id, v_order.order_number,
      jsonb_build_object('items', jsonb_build_object('from', v_before->'items', 'to', v_after->'items'),
                         'support_ticket', v_ticket_number, 'stock_register_updated', not v_simulated and v_order.status = 'delivered'),
      v_before, v_after, coalesce(nullif(trim(p_note), ''), 'Order change from the ticket approved'));
  end if;

  update public.support_order_edits
     set status = case when p_approve then 'approved' else 'rejected' end, decided_by = auth.uid(),
         decided_note = nullif(trim(p_note), ''), decided_at = now()
   where id = p_edit_id;
  perform public.support_ticket_reopen_if_free(v.ticket_id);
  perform public.support_log(v.ticket_id, 'order_edit_decided', jsonb_build_object('edit_id', p_edit_id, 'approved', p_approve, 'note', p_note));
  insert into public.support_messages (ticket_id, author_id, author_kind, body, internal)
  values (v.ticket_id, auth.uid(), 'system',
          case when p_approve then 'Order change approved and made.' else 'Order change rejected.' end || coalesce(' ' || nullif(trim(p_note), ''), ''), true);
end;
$$;

revoke execute on function public.record_ticket_change(uuid, uuid, jsonb) from public, anon, authenticated;
revoke execute on function public.support_ticket_reopen_if_free(uuid) from public, anon, authenticated;
