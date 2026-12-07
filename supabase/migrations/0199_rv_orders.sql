-- 0199: review fixes (reviewer rv-orders3, pause of 6 Dec 2026) for orders, stock and delivery in this pause's code.
-- Nothing here is AI and no switch changes; each fix keeps the replaced function as it was apart from the marked lines.
--
-- 1. A 2-day slot change or redelivery takes the same slot lock as a booking (place_order's key), so a booking and a
--    move into the same slot at the same moment are checked one after the other and cannot overfill it. 0194 used its
--    own key, so the two never waited for each other. Replaced: core.two_day_slot_take (0194).
-- 2. Releasing a 2-day plan gives riders only the stops still in the plan's slot. A plan made early (Console "Make the
--    plan now", before the cut-off) keeps a stop for an order its customer then moved to another slot (0194); the
--    release at 22:00 gave that order the old slot's rider. Replaced: core.two_day_release (0194).
-- 3. Nobody home on a 2-day order (0194): while the customer's redelivery offer waits (up to 24 hours, the order still
--    out for delivery with that rider), the customer and their share link no longer see the rider's live position;
--    the rider has moved on to other drops. Admins and the store's staff still see it. Replaced: the policy
--    "rider_locations read" (0020), public.share_track and public.track_route_points (0140). New:
--    core.redelivery_waiting(uuid), public.order_rider_kept_back(uuid) (for the policy; the caller's own orders only).
-- 4. Stock > Recall also lists the orders packed but not delivered yet at a store that has (or held) units of the
--    recalled stock: their units leave the batch only at delivery, so they were in no list, yet the bag may carry the
--    recalled item. Replaced: core.recall_view (0195), with 'not_delivered' and its count.

-- ---------------------------------------------------------------------------------------------
-- 1. The slot lock (as 0194; the lock key as place_order's, marked)
-- ---------------------------------------------------------------------------------------------
create or replace function core.two_day_slot_take(p_order_id uuid, p_slot_start timestamptz)
returns timestamptz language plpgsql security definer set search_path = public as $$
declare
  o public.orders%rowtype;
  c record;
begin
  select * into o from public.orders where id = p_order_id;
  if p_slot_start is null then
    raise exception 'SLOT_UNAVAILABLE' using errcode = 'P0001';
  end if;
  -- rv-orders3 (0199): the same key as place_order (and every booking path), so a move waits for a booking in that
  -- slot and the other way round.
  perform pg_advisory_xact_lock(hashtext(o.store_id::text || p_slot_start::text));
  select * into c from core.slot_capacity(o.store_id, (p_slot_start at time zone 'Asia/Kolkata')::date, 1) x where x.slot_start = p_slot_start;
  if c.slot_start is null or not c.offered then
    raise exception 'SLOT_UNAVAILABLE' using errcode = 'P0001';
  end if;
  if c.capacity - c.used < (case when c.from_roster then core.order_drops(o.id) else 1 end) then
    raise exception 'SLOT_FULL' using errcode = 'P0001';
  end if;
  return c.slot_end;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 2. The release (as 0194; only stops whose order is still in the plan's slot, marked)
-- ---------------------------------------------------------------------------------------------
create or replace function core.two_day_release(p_plan_id uuid, p_actor uuid)
returns integer language plpgsql security definer set search_path = public as $$
declare
  s record;
  v_n integer := 0;
begin
  if (select travel from public.two_day_plans where id = p_plan_id) = 'straight_line' then
    raise exception 'ROAD_MAP_OFF' using errcode = 'P0001';
  end if;
  update public.two_day_plans set status = 'released', released_at = coalesce(released_at, now()), released_by = coalesce(released_by, p_actor)
   where id = p_plan_id and status in ('draft', 'released');
  if not found then
    raise exception 'PLAN_NOT_FOUND' using errcode = 'P0001';
  end if;
  for s in
    select st.order_id, r.rider_id, o.status
      from public.two_day_stops st join public.two_day_routes r on r.id = st.route_id
      join public.orders o on o.id = st.order_id
      -- rv-orders3 (0199): an order moved to another slot since the plan was made is not this plan's to give.
      join public.two_day_plans pl on pl.id = st.plan_id and o.store_id = pl.store_id and o.slot_start = pl.slot_start
     where st.plan_id = p_plan_id and o.status = any (core.two_day_open_statuses()) and o.status not in ('picked_up', 'out_for_delivery')
       and o.rider_id is distinct from r.rider_id
     order by r.rider_id, st.seq
  loop
    update public.orders set rider_id = s.rider_id where id = s.order_id;
    perform public.append_order_event(s.order_id, s.status,
      case when p_actor is null then 'Rider assigned from the 2-day plan (released automatically)' else 'Rider assigned from the 2-day plan' end, p_actor);
    v_n := v_n + 1;
  end loop;
  -- twoday (0194, point 218): each customer's window, from the plan's stop times.
  perform core.two_day_tell_windows(p_plan_id);
  return v_n;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 3. The rider's position while a redelivery offer waits
-- ---------------------------------------------------------------------------------------------
-- A 2-day order whose rider gave up at the door and whose redelivery offer is not chosen (open, or lapsed and waiting
-- for support's failed delivery): the rider is no longer on the way to this customer.
create or replace function core.redelivery_waiting(p_order_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.two_day_redeliveries d where d.order_id = p_order_id and d.chosen_at is null);
$$;

-- For the row rule below: true only for the caller's own order with such an offer (tells nothing of other orders).
create or replace function public.order_rider_kept_back(p_order_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.orders o where o.id = p_order_id and o.user_id = auth.uid())
         and core.redelivery_waiting(p_order_id);
$$;

-- As 0020; the customer's part skips an order whose redelivery offer waits (rv-orders3, 0199).
drop policy "rider_locations read" on public.rider_locations;
create policy "rider_locations read" on public.rider_locations for select
  using (rider_id = auth.uid() or public.is_admin()
      or exists (select 1 from public.orders o
                  where o.rider_id = rider_locations.rider_id and o.status in ('picked_up', 'out_for_delivery')
                    and ((o.user_id = auth.uid() and not public.order_rider_kept_back(o.id)) or public.can_work_store(o.store_id))));

-- As 0140; no rider position or stops while a redelivery offer waits (rv-orders3, 0199, marked).
create or replace function public.share_track(p_token text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  o public.orders%rowtype := core.order_by_share(p_token);
  v_active boolean := o.status not in ('delivered', 'cancelled', 'refunded');
  -- rv-orders3 (0199): not while the rider has left this door and the customer's redelivery choice waits.
  v_moving boolean := o.status in ('picked_up', 'out_for_delivery') and o.rider_id is not null and not core.redelivery_waiting(o.id);
  v_lat double precision := core.order_lat(o);
  v_lng double precision := core.order_lng(o);
begin
  return jsonb_build_object(
    'status', o.status,
    'promised_at', o.promised_at,
    'slot_start', o.slot_start,
    'slot_end', o.slot_end,
    'delivered_at', o.delivered_at,
    'rider_assigned', v_active and o.rider_id is not null,
    'picked_up', o.status in ('picked_up', 'out_for_delivery', 'delivered'),
    'store', case when v_active then (select jsonb_build_object('name', st.name, 'lat', st.lat, 'lng', st.lng) from public.stores st where st.id = o.store_id) end,
    'destination', case when v_active and v_lat is not null and v_lng is not null then jsonb_build_object('lat', v_lat, 'lng', v_lng) end,
    'rider', case when v_moving then (select jsonb_build_object('lat', rl.lat, 'lng', rl.lng, 'heading', rl.heading, 'updated_at', rl.updated_at)
                                        from public.rider_locations rl where rl.rider_id = o.rider_id) end,
    'stops_before', case when v_moving then (select count(*) from core.drops_ahead(o.id))::integer end,
    'closes_at', core.share_closes_at(o));
end;
$$;

-- As 0140 (marked).
create or replace function public.track_route_points(p_order_id uuid default null, p_token text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  o public.orders%rowtype;
  rl public.rider_locations%rowtype;
begin
  if p_token is not null then
    o := core.order_by_share(p_token);
  else
    select * into o from public.orders where id = p_order_id;
    if not found then
      raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
    end if;
  end if;
  if o.rider_id is null or o.status not in ('picked_up', 'out_for_delivery') or core.order_lat(o) is null or core.order_lng(o) is null then
    return null;
  end if;
  -- rv-orders3 (0199): the rider left this door; the customer's redelivery choice waits.
  if core.redelivery_waiting(o.id) then
    return null;
  end if;
  select * into rl from public.rider_locations where rider_id = o.rider_id;
  if not found then
    return null;
  end if;
  return jsonb_build_object(
    'rider', jsonb_build_object('lat', rl.lat, 'lng', rl.lng, 'updated_at', rl.updated_at),
    'destination', jsonb_build_object('lat', core.order_lat(o), 'lng', core.order_lng(o)),
    'stops', coalesce((select jsonb_agg(jsonb_build_object('lat', d.lat, 'lng', d.lng) order by d.seq)
                         from core.drops_ahead(o.id) d where d.lat is not null and d.lng is not null), '[]'::jsonb),
    'stops_before', (select count(*) from core.drops_ahead(o.id))::integer,
    -- Minutes at each door before this one (Settings > Delivery rules, the 2-day planner's own value).
    'stop_min', (select r.stop_min from public.delivery_rules r where r.id));
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 4. Stock > Recall: orders packed, not delivered yet (as 0195, marked)
-- ---------------------------------------------------------------------------------------------
create or replace function core.recall_view(p_product_id uuid, p_influx_id text, p_from date, p_to date, p_recall uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_ids uuid[];
  v_roots uuid[];
begin
  select coalesce(array_agg(s.batch_id), '{}'), coalesce(array_agg(distinct s.root_id), '{}') into v_ids, v_roots
    from core.recall_set(p_product_id, p_influx_id, p_from, p_to) s;
  return jsonb_build_object(
    'product', (select jsonb_build_object('id', p.id, 'name', p.name, 'unit_label', p.unit_label, 'item_code', p.item_code)
                  from public.products p where p.id = p_product_id),
    'influx_id', p_influx_id, 'from', p_from, 'to', p_to,
    'deliveries', coalesce((select jsonb_agg(jsonb_build_object(
        'batch_id', b.id, 'influx_id', m.influx_id, 'store_id', s.id, 'store', s.name, 'store_code', s.code, 'received_at', m.created_at,
        'reference', m.reference, 'quantity', m.quantity,
        'supplier', (select su.name from public.suppliers su where su.id = core.batch_supplier(b.id))) order by m.created_at, s.code)
        from public.stock_batches b join public.stock_movements m on m.id = b.source_movement_id join public.stores s on s.id = b.store_id
       where b.id = any (v_roots)), '[]'::jsonb),
    'batches', coalesce((select jsonb_agg(jsonb_build_object(
        'batch_id', b.id, 'store_id', s.id, 'store', s.name, 'store_code', s.code, 'store_kind', s.kind,
        'influx_id', (select m.influx_id from public.stock_batches r join public.stock_movements m on m.id = r.source_movement_id
                       where r.id = coalesce(b.origin_batch_id, b.id)),
        'sent_on', b.origin_batch_id is not null, 'received_at', b.received_at, 'quantity_received', b.quantity_received,
        'quantity_left', b.quantity_left, 'held', b.held, 'status', b.status, 'status_reason', b.status_reason, 'status_at', b.status_at,
        'status_by_name', (select coalesce(nullif(btrim(pr.full_name), ''), 'An admin') from public.profiles pr where pr.id = b.status_by))
        order by b.origin_batch_id is not null, s.kind desc, s.code, b.received_at)
        from public.stock_batches b join public.stores s on s.id = b.store_id where b.id = any (v_ids)), '[]'::jsonb),
    'on_the_way', coalesce((select jsonb_agg(jsonb_build_object(
        'transfer_id', t.id, 'transfer_number', t.transfer_number, 'from', sf.name, 'to', st.name, 'units', tb.quantity_left, 'sent_at', t.sent_at)
        order by t.sent_at)
        from public.stock_transfer_batches tb join public.stock_transfer_lines l on l.id = tb.line_id join public.stock_transfers t on t.id = l.transfer_id
        join public.stores sf on sf.id = t.from_store_id join public.stores st on st.id = t.to_store_id
       where tb.from_batch_id = any (v_ids) and tb.quantity_left > 0 and l.quantity_received is null), '[]'::jsonb),
    -- Arrived before 0195 without a code or an expiry: in that store's "no batch" pool, mixed with its other stock.
    'mixed', coalesce((select jsonb_agg(jsonb_build_object(
        'transfer_id', t.id, 'transfer_number', t.transfer_number, 'to_store_id', st.id, 'to', st.name, 'units', tb.quantity - tb.quantity_left,
        'arrived_at', l.received_at) order by l.received_at)
        from public.stock_transfer_batches tb join public.stock_transfer_lines l on l.id = tb.line_id join public.stock_transfers t on t.id = l.transfer_id
        join public.stores st on st.id = t.to_store_id
       where tb.from_batch_id = any (v_ids) and tb.quantity > tb.quantity_left and tb.batch_code is null and tb.expiry_date is null
         and not exists (select 1 from public.stock_batches fb join public.stock_batches x on x.origin_batch_id = coalesce(fb.origin_batch_id, fb.id)
                          where fb.id = tb.from_batch_id and x.store_id = t.to_store_id)), '[]'::jsonb),
    'orders', coalesce((select jsonb_agg(jsonb_build_object(
        'order_id', o.order_id, 'order_number', o.order_number, 'status', o.status, 'channel', o.channel, 'placed_at', o.placed_at,
        'delivered_at', o.delivered_at, 'units', o.units, 'item', o.item, 'store', s.name, 'store_code', s.code,
        'customer', pr.full_name, 'phone', pr.phone,
        'told_at', ro.told_at, 'message_status', ns.status, 'sms', ns.sms,
        'ticket_id', ro.ticket_id, 'ticket_number', tk.ticket_number, 'ticket_status', tk.status,
        'refunded', (select coalesce(sum(sr.amount), 0) from public.support_refunds sr where sr.order_id = o.order_id and sr.ticket_id = ro.ticket_id))
        order by o.placed_at desc)
        from core.recall_orders_of(v_ids, p_product_id) o
        join public.stores s on s.id = o.store_id
        left join public.profiles pr on pr.id = o.user_id
        left join public.recall_orders ro on ro.recall_id = p_recall and ro.order_id = o.order_id
        left join public.notify_sends ns on ns.id = ro.message_id
        left join public.support_tickets tk on tk.id = ro.ticket_id), '[]'::jsonb),
    -- rv-orders3 (0199): orders packed but not delivered yet at a store that still has (or held) units of it. Their
    -- units leave the batch only at delivery (advance_order's sale), so they are not in 'orders' above, yet the bag may
    -- carry the recalled units: the store takes them out before the order goes. No phone here.
    'not_delivered', coalesce((select jsonb_agg(jsonb_build_object(
        'order_id', o.id, 'order_number', o.order_number, 'status', o.status, 'channel', o.channel, 'placed_at', o.created_at,
        'store', s.name, 'store_code', s.code, 'item', i.name, 'quantity', i.quantity) order by o.created_at)
        from public.orders o
        join public.stores s on s.id = o.store_id
        cross join lateral (select x.name, sum(x.quantity)::int as quantity from public.order_items x
                             where x.order_id = o.id and x.quantity > 0
                               and (x.product_id = p_product_id
                                    or x.product_id in (select pp.id from public.products pp join public.product_groups g on g.id = pp.group_id
                                                         where g.kind = 'loose' and g.basin_product_id = p_product_id))
                             group by x.name order by sum(x.quantity) desc, x.name limit 1) i
       where o.status in ('packing', 'ready', 'picked_up', 'out_for_delivery')
         and o.store_id in (select b.store_id from public.stock_batches b where b.id = any (v_ids) and (b.quantity_left > 0 or b.held > 0))), '[]'::jsonb),
    'totals', jsonb_build_object(
      'deliveries', cardinality(v_roots),
      'stores', (select count(distinct b.store_id) from public.stock_batches b where b.id = any (v_ids)),
      'in_sale', (select coalesce(sum(b.quantity_left), 0) from public.stock_batches b where b.id = any (v_ids) and b.status = 'active'),
      'held', (select coalesce(sum(b.held), 0) from public.stock_batches b where b.id = any (v_ids) and b.status = 'blocked'),
      'orders', (select count(*) from core.recall_orders_of(v_ids, p_product_id)),
      'customers', (select count(distinct o.user_id) from core.recall_orders_of(v_ids, p_product_id) o),
      -- rv-orders3 (0199)
      'not_delivered', (select count(*) from public.orders o where o.status in ('packing', 'ready', 'picked_up', 'out_for_delivery')
         and o.store_id in (select b.store_id from public.stock_batches b where b.id = any (v_ids) and (b.quantity_left > 0 or b.held > 0))
         and exists (select 1 from public.order_items x where x.order_id = o.id and x.quantity > 0
                      and (x.product_id = p_product_id or x.product_id in (select pp.id from public.products pp join public.product_groups g on g.id = pp.group_id
                                                                          where g.kind = 'loose' and g.basin_product_id = p_product_id)))))
  );
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Grants (as 0062: nothing without a login)
-- ---------------------------------------------------------------------------------------------
revoke execute on function core.two_day_slot_take(uuid, timestamptz), core.two_day_release(uuid, uuid), core.redelivery_waiting(uuid),
  core.recall_view(uuid, text, date, date, uuid)
  from public, anon, authenticated, service_role;
revoke execute on function public.order_rider_kept_back(uuid) from public, anon, service_role;
grant execute on function public.order_rider_kept_back(uuid) to authenticated;
revoke execute on function public.share_track(text) from public;
grant execute on function public.share_track(text) to anon, authenticated;
revoke execute on function public.track_route_points(uuid, text) from public, anon, authenticated;
grant execute on function public.track_route_points(uuid, text) to service_role;
