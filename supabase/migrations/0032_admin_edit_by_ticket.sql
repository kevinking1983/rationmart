-- 0032: the stock register and the admin's edits and voids of real orders.
--
-- * Editing a real order changes the stock register only when the change comes from a customer
--   service ticket on that order (a missing item: one fewer on the order, a return line back into
--   stock). The lines carry the order number and name the ticket, and the ticket logs the change.
--   Without a ticket, the register stays the same.
-- * Voiding a real order never changes the stock register: its items were really delivered (open
--   orders still release what they hold). Simulated orders keep their own rules (0031).

-- Settings: the void tick box goes.
create or replace function public.admin_setting_defaults()
returns jsonb language sql immutable as $$
  select jsonb_build_object(
    'create_notify', true,               -- creating an order sends the usual alerts (customer, rider, shop)
    'create_skip_confirmation', false,   -- B2B: the order skips the shop's stock check
    'edit_notify', false,                -- an edit that changes status or rider alerts the customer and rider
    'sim_notify', true,                  -- simulated orders send real push notifications
    'sim_hiccups', true,                 -- realistic delays and surprises
    'sim_speed', 'adjustable',           -- 10-minute orders: instant | adjustable | realistic
    'sim_speed_scheduled', 'adjustable', -- 2-day and B2B orders: instant | adjustable
    'sim_factor', 10                     -- adjustable speed: times faster than real life
  );
$$;
update public.admin_settings set settings = settings - 'void_update_stock' - 'edit_update_stock' - 'sim_skip_stock';

create or replace function public.admin_settings_set(p_settings jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_clean jsonb;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select coalesce(jsonb_object_agg(k, p_settings->k), '{}'::jsonb) into v_clean
    from jsonb_object_keys(coalesce(p_settings, '{}'::jsonb)) k
   where public.admin_setting_defaults() ? k
     and jsonb_typeof(p_settings->k) = jsonb_typeof(public.admin_setting_defaults()->k);
  if v_clean ? 'sim_speed' and v_clean->>'sim_speed' not in ('instant', 'adjustable', 'realistic') then
    raise exception 'INVALID_SETTING' using errcode = 'P0001';
  end if;
  if v_clean ? 'sim_speed_scheduled' and v_clean->>'sim_speed_scheduled' not in ('instant', 'adjustable') then
    raise exception 'INVALID_SETTING' using errcode = 'P0001';
  end if;
  if v_clean ? 'sim_factor' and ((v_clean->>'sim_factor')::numeric < 1 or (v_clean->>'sim_factor')::numeric > 500) then
    raise exception 'INVALID_SETTING' using errcode = 'P0001';
  end if;
  update public.admin_settings set settings = (settings - 'void_update_stock' - 'edit_update_stock' - 'sim_skip_stock') || v_clean,
         updated_at = now(), updated_by = auth.uid() where id;
  return public.admin_settings_get();
end;
$$;

-- Edit. p_ticket_id: the customer service ticket on this order the change comes from.
drop function public.admin_update_order(uuid, jsonb, jsonb, jsonb, boolean, boolean, text);
create function public.admin_update_order(
  p_order_id uuid, p_fields jsonb default '{}'::jsonb, p_items jsonb default null, p_events jsonb default null,
  p_ticket_id uuid default null, p_notify boolean default false, p_note text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_simulated boolean := exists (select 1 from public.simulated_orders where order_id = p_order_id);
  v_ticket public.support_tickets%rowtype;
  v_before jsonb;
  v_after jsonb;
  v_number text;
  v_result jsonb;
  v_moved jsonb;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_ticket_id is not null then
    select * into v_ticket from public.support_tickets where id = p_ticket_id;
    if not found or v_ticket.order_id is distinct from p_order_id then
      raise exception 'TICKET_NOT_FOR_ORDER' using errcode = 'P0001';
    end if;
  end if;
  -- What the order has used up before and after; reservations are left to the edit itself.
  v_before := (select coalesce(jsonb_agg(e || '{"reserved": 0}'), '[]'::jsonb) from jsonb_array_elements(public.order_stock_rows(p_order_id)) e);

  v_result := public.admin_update_order_base(p_order_id, p_fields, p_items, p_events, false, p_notify, p_note);

  if v_simulated then
    perform public.balance_simulated_stock(p_order_id, true, 'Admin change to the order');
  elsif p_ticket_id is not null then
    v_after := (select coalesce(jsonb_agg(e || '{"reserved": 0}'), '[]'::jsonb) from jsonb_array_elements(public.order_stock_rows(p_order_id)) e);
    v_number := v_result->>'order_number';
    perform public.apply_order_stock_change(v_before, v_after, true, v_number, 'Support ticket ' || v_ticket.ticket_number);
    select coalesce(jsonb_agg(jsonb_build_object('product_id', product_id, 'kind', kind, 'quantity', quantity)), '[]'::jsonb) into v_moved
      from public.stock_movements where reference = v_number and created_at >= now() and kind in ('sale', 'return');
    if jsonb_array_length(v_moved) > 0 then
      perform public.support_log(p_ticket_id, 'stock_change', jsonb_build_object('order_number', v_number, 'lines', v_moved));
      insert into public.support_messages (ticket_id, author_id, author_kind, body, internal)
      values (p_ticket_id, auth.uid(), 'system', format('Order %s changed by RATION; the stock register was updated (%s line(s)).', v_number, jsonb_array_length(v_moved)), true);
    end if;
  end if;
  if p_ticket_id is not null then
    update public.admin_order_log set changes = coalesce(changes, '{}'::jsonb)
           || jsonb_build_object('support_ticket', v_ticket.ticket_number, 'stock_register_updated', not v_simulated)
     where id = (select max(id) from public.admin_order_log where order_id = p_order_id and action = 'edit');
  end if;
  return v_result;
end;
$$;

-- Void: a real order's stock register stays the same.
create or replace function public.void_order_as_admin(p_order_id uuid, p_actor uuid, p_reason text, p_update_stock boolean)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_simulated boolean := exists (select 1 from public.simulated_orders where order_id = p_order_id);
  v_id uuid;
begin
  if v_simulated then
    perform public.clear_simulated_stock(p_order_id);
  end if;
  v_id := public.void_order_as_admin_base(p_order_id, p_actor, p_reason, false);
  update public.voided_orders set simulated = v_simulated where id = v_id;
  return v_id;
end;
$$;
revoke execute on function public.void_order_as_admin(uuid, uuid, text, boolean) from public, anon, authenticated;

drop function public.admin_void_order(uuid, text, boolean);
create function public.admin_void_order(p_order_id uuid, p_reason text default null)
returns uuid language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return public.void_order_as_admin(p_order_id, auth.uid(), p_reason, false);
end;
$$;
