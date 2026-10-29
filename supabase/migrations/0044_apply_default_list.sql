-- Fitting a location to its section's active default list, from its Inventory page (a shop's
-- owner and staff for their shop; admins anywhere). Two ways:
--   fit:     products on the list the location lacks are added; those it has take the list's price
--            and offered setting; RATION products not on the list stay but are no longer offered.
--   replace: the same, except RATION products not on the list are removed (their stock written
--            off). Products open orders hold stay, not offered, until those orders finish.
-- Stock of products on the list is kept either way. A shop's own items are never touched.

-- The section's active list as it applies today: active catalogue products, and a list price
-- above the product's MRP (the MRP may have dropped since) falls back to RATION's price.
create or replace function public.active_default_list(p_section text)
returns table (product_id uuid, price_override bigint, listed boolean)
language sql stable as $$
  select d.product_id, case when d.price_override <= p.mrp then d.price_override end, d.listed
    from public.default_list_items d
    join public.products p on p.id = d.product_id and p.is_active and p.owner_store_id is null
   where d.section = p_section and d.slot = 'active';
$$;
revoke execute on function public.active_default_list(text) from public, anon, authenticated;

-- What each way would change: the list size, and at this location how many products would be
-- added, take the list's price or offered setting, and are not on the list (offered now, held by
-- open orders, and with stock that a replace writes off).
create or replace function public.location_default_list(p_store_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_kind text := (select kind from public.stores where id = p_store_id);
begin
  if not public.can_edit_listing(p_store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return (
    with list as (select * from public.active_default_list(v_kind)),
    other as (
      select i.* from public.inventory i
        join public.products p on p.id = i.product_id and p.owner_store_id is null
       where i.store_id = p_store_id and not exists (select 1 from list l where l.product_id = i.product_id)
    )
    select jsonb_build_object(
      'section', v_kind,
      'products', (select count(*) from list),
      'missing', (select count(*) from list l where not exists (select 1 from public.inventory i where i.store_id = p_store_id and i.product_id = l.product_id)),
      'to_update', (select count(*) from list l join public.inventory i on i.store_id = p_store_id and i.product_id = l.product_id
                     where i.price_override is distinct from l.price_override or i.listed is distinct from l.listed),
      'not_on_list', (select count(*) from other),
      'not_on_list_offered', (select count(*) from other where listed),
      'not_on_list_held', (select count(*) from other where reserved > 0),
      'not_on_list_stock', (select count(*) from other where quantity > 0 and reserved = 0),
      'own_items', (select count(*) from public.inventory i join public.products p on p.id = i.product_id and p.owner_store_id = p_store_id where i.store_id = p_store_id))
  );
end;
$$;

create or replace function public.partner_apply_default_list(p_store_id uuid, p_mode text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_kind text := (select kind from public.stores where id = p_store_id);
  v_added integer;
  v_updated integer;
  v_stopped integer := 0;
  v_removed jsonb := '{"changed": 0, "skipped": 0}';
  v_other uuid[];
begin
  if not public.can_edit_listing(p_store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_mode not in ('fit', 'replace') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.active_default_list(v_kind)) then
    raise exception 'LIST_EMPTY' using errcode = 'P0001';
  end if;

  update public.inventory i set price_override = l.price_override, listed = l.listed, updated_at = now()
    from public.active_default_list(v_kind) l
   where i.store_id = p_store_id and i.product_id = l.product_id
     and (i.price_override is distinct from l.price_override or i.listed is distinct from l.listed);
  get diagnostics v_updated = row_count;

  insert into public.inventory (store_id, product_id, quantity, price_override, listed)
  select p_store_id, l.product_id, 0, l.price_override, l.listed from public.active_default_list(v_kind) l
  on conflict do nothing;
  get diagnostics v_added = row_count;

  select coalesce(array_agg(i.product_id), '{}') into v_other
    from public.inventory i
    join public.products p on p.id = i.product_id and p.owner_store_id is null
   where i.store_id = p_store_id and not exists (select 1 from public.active_default_list(v_kind) l where l.product_id = i.product_id);
  if p_mode = 'replace' and cardinality(v_other) > 0 then
    v_removed := public.partner_bulk_update(p_store_id, v_other, 'remove');
  end if;
  -- What is still here and not on the list (all of it for fit; what open orders hold for replace).
  update public.inventory set listed = false, updated_at = now()
   where store_id = p_store_id and product_id = any (v_other) and listed;
  get diagnostics v_stopped = row_count;

  return jsonb_build_object('added', v_added, 'updated', v_updated, 'stopped', v_stopped,
                            'removed', (v_removed->>'changed')::int, 'kept_for_orders', (v_removed->>'skipped')::int);
end;
$$;
