-- An admin can work as a support agent: in the console's "View as: Support agent" they are online
-- (heartbeat) and receive tickets automatically like any agent, by their settings on Support >
-- Agents; outside that view they send no heartbeat, so they are offline and get none.

CREATE OR REPLACE FUNCTION public.support_heartbeat()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_agent public.support_agents%rowtype;
begin
  if public.current_role() not in ('support', 'admin') then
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
$function$;

CREATE OR REPLACE FUNCTION public.support_auto_assign(p_ticket_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_ticket public.support_tickets%rowtype;
  v_agent uuid;
begin
  select * into v_ticket from public.support_tickets where id = p_ticket_id for update;
  if not found or v_ticket.assignee_id is not null or v_ticket.status in ('resolved', 'closed') then
    return null;
  end if;
  select a.user_id into v_agent
    from public.support_agents a join public.profiles p on p.id = a.user_id and p.role in ('support', 'admin')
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
$function$;
