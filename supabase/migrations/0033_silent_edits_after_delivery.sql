-- 0033: an admin's edit of a delivered or cancelled order is a correction: it never alerts anyone,
-- whatever the form asked.
alter function public.admin_update_order(uuid, jsonb, jsonb, jsonb, uuid, boolean, text) rename to admin_update_order_tickets;
revoke execute on function public.admin_update_order_tickets(uuid, jsonb, jsonb, jsonb, uuid, boolean, text) from public, anon, authenticated;
create function public.admin_update_order(
  p_order_id uuid, p_fields jsonb default '{}'::jsonb, p_items jsonb default null, p_events jsonb default null,
  p_ticket_id uuid default null, p_notify boolean default false, p_note text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return public.admin_update_order_tickets(p_order_id, p_fields, p_items, p_events, p_ticket_id,
    coalesce(p_notify, false) and (select status from public.orders where id = p_order_id) not in ('delivered', 'cancelled', 'refunded'),
    p_note);
end;
$$;
