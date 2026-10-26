-- Admins change stock without giving a reason or confirming: their changes apply at once, even
-- below what open orders hold. Support agents working a store grievance still write what happened
-- and confirm before going below open orders.

CREATE OR REPLACE FUNCTION public.support_stock_change(p_ticket_id uuid, p_product_id uuid, p_kind text, p_quantity integer, p_note text DEFAULT NULL::text, p_reference text DEFAULT NULL::text, p_unit_cost bigint DEFAULT NULL::bigint, p_to_store uuid DEFAULT NULL::uuid, p_force boolean DEFAULT false)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_ticket public.support_tickets%rowtype;
  v_current integer;
  v_after integer;
  v_ref text;
  v_note text;
  v_product text;
  v_force boolean;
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
     or (p_kind <> 'count' and p_quantity = 0) or (nullif(trim(p_note), '') is null and not public.is_admin()) then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  select name || ' ' || unit_label into v_product from public.products where id = p_product_id;
  if v_product is null then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  v_ref := v_ticket.ticket_number || coalesce(' · ' || nullif(trim(p_reference), ''), '');
  v_note := coalesce(nullif(trim(p_note), ''), 'Changed by an admin');
  v_force := p_force or public.is_admin();

  if p_kind = 'transfer' then
    if p_to_store is null or p_to_store = v_ticket.store_id or (select kind from public.stores where id = p_to_store) not in ('dark_store', 'godown') then
      raise exception 'NOT_A_RATION_LOCATION' using errcode = 'P0001';
    end if;
    v_after := public.apply_stock_change(v_ticket.store_id, p_product_id, -p_quantity, 'transfer_out', v_ref, v_note, null, v_force);
    perform public.apply_stock_change(p_to_store, p_product_id, p_quantity, 'transfer_in', v_ref, v_note);
  elsif p_kind = 'count' then
    select quantity into v_current from public.inventory where store_id = v_ticket.store_id and product_id = p_product_id;
    v_after := public.apply_stock_change(v_ticket.store_id, p_product_id, p_quantity - coalesce(v_current, 0), 'count', v_ref, v_note, null, v_force);
  else
    v_after := public.apply_stock_change(v_ticket.store_id, p_product_id,
      case when p_kind in ('intake', 'return') then p_quantity else -p_quantity end,
      p_kind, v_ref, v_note, case when p_kind = 'intake' then p_unit_cost end, v_force);
  end if;

  perform public.support_log(p_ticket_id, 'stock_change', jsonb_strip_nulls(jsonb_build_object(
    'product_id', p_product_id, 'product', v_product, 'kind', p_kind, 'quantity', p_quantity, 'to_store', p_to_store,
    'stock_after', v_after, 'forced', nullif(p_force, false), 'reference', nullif(trim(p_reference), ''))));
  insert into public.support_messages (ticket_id, author_id, author_kind, body, internal)
  values (p_ticket_id, auth.uid(), 'system',
          format('Stock %s: %s × %s (%s). Stock now %s.', replace(p_kind, '_', ' '), p_quantity, v_product, v_note, v_after), true);
  return v_after;
end;
$function$;

-- Admins only: applied at once.
CREATE OR REPLACE FUNCTION public.staff_record_stock(p_store_id uuid, p_product_id uuid, p_kind text, p_quantity integer, p_note text DEFAULT NULL::text, p_reference text DEFAULT NULL::text, p_unit_cost bigint DEFAULT NULL::bigint, p_force boolean DEFAULT false)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
    p_kind, p_reference, p_note, case when p_kind = 'intake' then p_unit_cost end, true);
end;
$function$;

-- Admins only: applied at once.
CREATE OR REPLACE FUNCTION public.staff_count_stock(p_store_id uuid, p_product_id uuid, p_counted integer, p_note text DEFAULT NULL::text, p_force boolean DEFAULT false)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
  return public.apply_stock_change(p_store_id, p_product_id, p_counted - coalesce(v_current, 0), 'count', null, coalesce(p_note, 'Stock count'), null, true);
end;
$function$;

-- Admins only: applied at once.
CREATE OR REPLACE FUNCTION public.staff_transfer_stock(p_from_store uuid, p_to_store uuid, p_product_id uuid, p_quantity integer, p_note text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_ref uuid := gen_random_uuid();
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_from_store = p_to_store or p_quantity is null or p_quantity <= 0 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if (select count(*) from public.stores where id in (p_from_store, p_to_store) and kind in ('dark_store', 'godown')) <> 2 then
    raise exception 'NOT_A_RATION_LOCATION' using errcode = 'P0001';
  end if;
  perform public.apply_stock_change(p_from_store, p_product_id, -p_quantity, 'transfer_out', v_ref::text, p_note, null, true);
  perform public.apply_stock_change(p_to_store, p_product_id, p_quantity, 'transfer_in', v_ref::text, p_note);
  return v_ref;
end;
$function$;
