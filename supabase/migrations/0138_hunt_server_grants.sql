-- 0138: the support queue's inner functions are the server's only (build "hunt-server", 29 Nov 2026).
--
-- Any logged-in customer could call support_fill_agent, support_requeue_stale, support_auto_assign,
-- support_open_count and support_agent_online (0021, 0025) directly: hand tickets out to an agent,
-- take tickets off an agent who looks away, or read how many open tickets any agent holds and who
-- is online. No app or Console calls them; only the database itself does, from functions that run as
-- their owner (support_heartbeat, the ticket triggers support_tickets_auto_assign and
-- support_tickets_refill, support_auto_assign and support_requeue_stale), which a revoke does not
-- touch. So they are taken from public, anon and logged-in people and kept for the server.
--
-- 2. The rider's "new order" push fits how the order came (notify-order, riderAlert.ts). Before, every
--    new rider on an order got "Open RationMart Delivery and accept it now", also when the rider had
--    taken it from the pool themselves or the store or an admin had given it by hand (no offer, so
--    nothing to accept). rider_alert_kind tells the notification service which it was: an offer to
--    accept (auto-assign's open offer for that rider), the rider's own action (an event of the
--    order's latest step is theirs), or given by someone else. rider_offers is closed to the service key, so this
--    reads it for the server.
--
-- Altered (grants only): support_fill_agent(uuid), support_requeue_stale(), support_auto_assign(uuid),
-- support_open_count(uuid, text), support_agent_online(uuid). New: rider_alert_kind(uuid, uuid).

revoke execute on function public.support_fill_agent(uuid) from public, anon, authenticated;
revoke execute on function public.support_requeue_stale() from public, anon, authenticated;
revoke execute on function public.support_auto_assign(uuid) from public, anon, authenticated;
revoke execute on function public.support_open_count(uuid, text) from public, anon, authenticated;
revoke execute on function public.support_agent_online(uuid) from public, anon, authenticated;

grant execute on function public.support_fill_agent(uuid) to service_role;
grant execute on function public.support_requeue_stale() to service_role;
grant execute on function public.support_auto_assign(uuid) to service_role;
grant execute on function public.support_open_count(uuid, text) to service_role;
grant execute on function public.support_agent_online(uuid) to service_role;

-- 2. How a rider came to have an order: 'offer', 'own' or 'assigned' (see the top).
create or replace function public.rider_alert_kind(p_order_id uuid, p_rider_id uuid)
returns text language sql stable security definer set search_path = public as $$
  select case
    when exists (select 1 from public.rider_offers f where f.order_id = p_order_id and f.rider_id = p_rider_id and f.status = 'offered') then 'offer'
    -- The latest step's events (one transaction shares its time) include one by the rider.
    when exists (select 1 from public.order_events e
                  where e.order_id = p_order_id and e.actor_id = p_rider_id
                    and e.created_at = (select max(x.created_at) from public.order_events x where x.order_id = p_order_id)) then 'own'
    else 'assigned'
  end;
$$;
revoke execute on function public.rider_alert_kind(uuid, uuid) from public, anon, authenticated;
grant execute on function public.rider_alert_kind(uuid, uuid) to service_role;
