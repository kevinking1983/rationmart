-- 0136: a help request's refund locks its ticket and order first (build "hunt-console", pause of 29 Nov 2026).
--
-- support_refund (latest: 0070) read the ticket, what was already paid or asked for on it and on its
-- order, and then decided whether the refund needs an admin (the ticket limit, the goodwill limit on
-- the order). Nothing was locked while it read, so two refunds sent at the same moment on one ticket
-- (two agents, or one double send) each saw the other's money as not there yet and were both paid at
-- once: ₹150 + ₹150 on a ₹200 ticket limit, with no admin asked. The ticket and then its order are
-- now locked at the start (the same order pay_support_refund locks them in), so the second refund
-- waits for the first and counts it. Goodwill across the order's other tickets waits on the order.
--
-- Replaced: support_refund(uuid, bigint, text, jsonb, boolean, text, text) (0070); grants unchanged.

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
  v_goodwill boolean := jsonb_array_length(coalesce(p_items, '[]')) = 0;
  v_ticket_so_far bigint;
  v_goodwill_so_far bigint := 0;
  v_rules text[] := '{}';
  v_facts jsonb;
  v_approval uuid;
begin
  perform public.require_support();
  -- Locked first (ticket, then order), so a refund at the same moment waits and is counted.
  select * into v_ticket from public.support_tickets where id = p_ticket_id for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if p_amount is null or p_amount <= 0 or p_destination is null or p_destination not in ('wallet', 'original', 'manual', 'coupon') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  select * into v_order from public.orders where id = v_ticket.order_id for update;
  -- Never the same item twice, checked before anything waits for an admin.
  if v_order.id is not null and exists (
       select 1 from jsonb_array_elements(coalesce(p_items, '[]')) e
        where (e->>'quantity')::int + coalesce((select sum((x->>'quantity')::int) from public.support_refunds r, jsonb_array_elements(r.items) x
                                                  where r.order_id = v_order.id and (x->>'order_item_id')::uuid = (e->>'order_item_id')::uuid), 0)
              > coalesce((select quantity from public.order_items where id = (e->>'order_item_id')::uuid and order_id = v_order.id), 0)) then
    raise exception 'ITEM_ALREADY_REFUNDED' using errcode = 'P0001';
  end if;
  select count(distinct t.id) into v_claims
    from public.support_tickets t join public.support_refunds r on r.ticket_id = t.id
   where t.user_id = v_ticket.user_id and r.created_at > now() - make_interval(days => v_settings.repeat_claims_days);

  -- Paid on this ticket, and asked for on it and still waiting.
  v_ticket_so_far := coalesce((select sum(amount) from public.support_refunds where ticket_id = p_ticket_id), 0)
                   + coalesce((select sum(amount) from public.support_approvals where ticket_id = p_ticket_id and status = 'pending' and kind in ('refund', 'missing_items')), 0);
  if v_goodwill then
    -- Goodwill on the whole order (every ticket about it); without an order, on this ticket.
    v_goodwill_so_far :=
      coalesce((select sum(r.amount) from public.support_refunds r
                 where r.items = '[]'::jsonb and (case when v_order.id is not null then r.order_id = v_order.id else r.ticket_id = p_ticket_id end)), 0)
    + coalesce((select sum(a.amount) from public.support_approvals a join public.support_tickets t on t.id = a.ticket_id
                 where a.kind = 'refund' and a.status = 'pending' and a.items = '[]'::jsonb
                   and (case when v_order.id is not null then t.order_id = v_order.id else a.ticket_id = p_ticket_id end)), 0);
  end if;

  if v_ticket_so_far + p_amount > v_settings.approval_above then v_rules := array_append(v_rules, 'above_amount'); end if;
  if v_goodwill and v_goodwill_so_far + p_amount > v_settings.goodwill_limit then v_rules := array_append(v_rules, 'goodwill_limit'); end if;
  if v_settings.approve_full_order and v_order.id is not null and p_amount >= v_order.total then v_rules := array_append(v_rules, 'full_order'); end if;
  if v_claims + 1 >= v_settings.repeat_claims then v_rules := array_append(v_rules, 'repeat_claimant'); end if;
  if p_off_policy then v_rules := array_append(v_rules, 'off_policy'); end if;

  v_facts := jsonb_build_object('amount', p_amount, 'order_total', v_order.total, 'claims_in_window', v_claims,
                                'window_days', v_settings.repeat_claims_days, 'destination', p_destination, 'off_policy', p_off_policy,
                                'goodwill', v_goodwill, 'ticket_so_far', v_ticket_so_far, 'goodwill_so_far', v_goodwill_so_far,
                                'ticket_limit', v_settings.approval_above, 'goodwill_limit', v_settings.goodwill_limit);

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

revoke execute on function public.support_refund(uuid, bigint, text, jsonb, boolean, text, text) from public, anon;
grant execute on function public.support_refund(uuid, bigint, text, jsonb, boolean, text, text) to authenticated;
