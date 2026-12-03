-- 0145: review of the money and stock paths of 0141 (pricing) and 0144 (morning deliveries)
-- (reviewer rv-money, pause of 3 Dec 2026).
--
-- 1. A morning item the store finds missing when packing (the pick list's Missing) is now the store's
--    short pick, as staff_short_pick (0070) for every other order: the line comes down, the stock held
--    for it is released, the order's total follows and the difference goes back at once to how the
--    customer paid (refund_order_difference: the booking's Cashfree payment, by its share). Before, it
--    opened a help request and paid it through pay_support_refund: the order line stayed (the delivery
--    then took the full line out of stock, and true profit counted the item as sold), the support
--    approval limits were skipped, and it worked on any order, delivered ones too. It now works only
--    while the bags are packed (accepted, packing, ready); after the round leaves, a missing item is
--    the customer's Help on the order, through support and its limits. The customer's morning screen,
--    the pick list and the Console's 7-day count read these refunds beside help-request refunds.
-- 2. Morning doors never show in the riders' Available pool and cannot be taken from it one by one
--    (rider_pool, rider_claim_order): a morning door goes with its round (rider_take_morning_round).
-- 3. A booking whose morning's order was cancelled (staff cancelling it, a failed delivery) still
--    ends when nothing else is to come; the customer's "to come" count leaves it out.
--
-- Replaced (latest definitions in brackets): staff_morning_missing (0144), core.morning_booking_json
-- (0144), admin_morning_view (0144), staff_morning_pick_list (0144), core.run_morning_jobs (0144),
-- rider_pool (0085), rider_claim_order (0085). New: core.morning_day_open, core.morning_refunds_since.
-- Grants of the replaced functions are unchanged; the new core helpers run for nobody but the functions.

-- A morning still to come: planned, or made and its order still open (not cancelled or refunded).
create or replace function core.morning_day_open(d public.morning_days)
returns boolean language sql stable security definer set search_path = public as $$
  select d.status = 'planned'
      or (d.status = 'made' and coalesce((select o.status::text not in ('cancelled', 'refunded') from public.orders o where o.id = d.order_id), false));
$$;

-- Money back on morning orders at these stores since a time: help-request refunds and items the store
-- found missing when packing (the line came down: order_adjustments).
create or replace function core.morning_refunds_since(p_stores uuid[], p_since timestamptz)
returns table (amount bigint) language sql stable security definer set search_path = public as $$
  select r.amount from public.support_refunds r join public.orders o on o.id = r.order_id
   where o.channel = 'morning' and o.store_id = any (p_stores) and r.created_at > p_since
  union all
  select a.amount from public.order_adjustments a join public.orders o on o.id = a.order_id
   where o.channel = 'morning' and o.store_id = any (p_stores) and a.created_at > p_since;
$$;
revoke execute on function core.morning_day_open(public.morning_days), core.morning_refunds_since(uuid[], timestamptz)
  from public, anon, authenticated, service_role;

-- A morning item missing when the bags are packed (the pick list's Missing): the store's short pick,
-- as staff_short_pick (0070). The line comes down by p_quantity, the stock held for it is released,
-- the total follows, and the difference goes back at once to how the customer paid (refund_order_
-- difference: the booking's Cashfree payment by its share; the wallet only by the customer's recorded
-- choice). Only before the round leaves; afterwards a missing item is the customer's Help on the
-- order (support, with its limits). No approval, as any short pick: the store itself says the item
-- is not in the bag, and the customer is not charged for it.
create or replace function public.staff_morning_missing(p_order_item_id uuid, p_quantity integer)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  i public.order_items%rowtype;
  o public.orders%rowtype;
  v_left integer;
  v_refunded bigint;
begin
  -- Locked in the order staff_short_pick locks them (the line, then its order).
  select * into i from public.order_items where id = p_order_item_id for update;
  select * into o from public.orders where id = i.order_id for update;
  if o.id is null or o.channel <> 'morning' then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if not public.is_location_staff(o.store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if o.status not in ('accepted', 'packing', 'ready') then
    raise exception 'INVALID_TRANSITION' using errcode = 'P0001';
  end if;
  if p_quantity is null or p_quantity < 1 or p_quantity > i.quantity then
    raise exception 'ITEM_ALREADY_REFUNDED' using errcode = 'P0001';
  end if;
  v_left := i.quantity - p_quantity;

  update public.inventory set reserved = greatest(0, reserved - p_quantity) where store_id = o.store_id and product_id = i.product_id;
  update public.order_items
     set original_quantity = coalesce(original_quantity, quantity),
         change = case when change = 'substitute' then change when v_left = 0 then 'removed' else 'reduced' end
   where id = i.id;
  perform public.set_line_amounts(i.id, v_left);
  perform public.order_totals_follow_lines(o.id);
  perform public.append_order_event(o.id, o.status,
    format('%s%s was missing when the morning bags were packed', i.name, case when p_quantity > 1 then format(' (%s of them)', p_quantity) else '' end), auth.uid());
  v_refunded := public.refund_order_difference(o.id, 'short_pick', i.name);
  return jsonb_build_object('order_item_id', i.id, 'quantity', v_left, 'amount', v_refunded,
                            'total', (select total from public.orders where id = o.id));
end;
$$;

-- As 0144, with the store's missing items (order_adjustments) beside help-request refunds, and a morning whose
-- order was cancelled no longer counted as to come.
create or replace function core.morning_booking_json(b public.morning_bookings, p_open date)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', b.id, 'booking_number', b.booking_number, 'status', b.status, 'store_id', b.store_id,
    'store', (select name from public.stores where id = b.store_id),
    'address', jsonb_build_object('line1', b.address_snapshot->>'line1', 'line2', b.address_snapshot->>'line2', 'recipient_name', b.address_snapshot->>'recipient_name'),
    'pattern', to_jsonb(b.pattern), 'deliveries', b.deliveries, 'first_booking', b.first_booking,
    'each_morning', b.each_morning, 'fee_per_morning', b.fee_per_morning, 'free_reason', b.free_reason, 'total', b.total,
    'paid_at', b.paid_at, 'created_at', b.created_at, 'open_from', p_open,
    'items', coalesce((select jsonb_agg(jsonb_build_object('product_id', i.product_id, 'name', i.name, 'unit_label', i.unit_label, 'image_url', i.image_url,
                                                           'unit_price', i.unit_price, 'quantity', i.quantity) order by i.name)
                         from public.morning_booking_items i where i.booking_id = b.id), '[]'::jsonb),
    'days', coalesce((select jsonb_agg(jsonb_build_object(
                         'id', d.id, 'on_date', d.on_date, 'kind', d.kind, 'status', d.status, 'moved_from', d.moved_from, 'fee', d.fee,
                         'order_id', d.order_id, 'order_number', o.order_number, 'delivered_at', o.delivered_at, 'photo_path', d.photo_path, 'photo_at', d.photo_at,
                         'rider', (select split_part(coalesce(pr.full_name, ''), ' ', 1) from public.profiles pr where pr.id = o.rider_id),
                         'changeable', d.status = 'planned' and d.on_date >= p_open and b.status = 'active',
                         'closes_at', core.morning_closes_at(d.on_date),
                         'value', (select coalesce(sum(x.quantity * x.unit_price), 0) from public.morning_day_items x where x.day_id = d.id),
                         'items', (select coalesce(jsonb_agg(jsonb_build_object('product_id', y.product_id, 'name', pr.name, 'quantity', y.q) order by pr.name), '[]'::jsonb)
                                     from (select x.product_id, sum(x.quantity)::int as q from public.morning_day_items x where x.day_id = d.id group by x.product_id) y
                                     join public.products pr on pr.id = y.product_id),
                         -- rv-money (0145): a help request's refund, and an item the store found missing when packing
                         -- (the line came down and the difference went back: order_adjustments).
                         'refunds', (select coalesce(jsonb_agg(jsonb_build_object('amount', x.amount, 'destination', x.destination, 'at', x.at, 'items', x.items) order by x.at), '[]'::jsonb)
                                       from (select r.amount, r.destination, r.created_at as at,
                                                    (select string_agg(oi.name, ', ') from jsonb_array_elements(r.items) e
                                                       join public.order_items oi on oi.id = (e->>'order_item_id')::uuid) as items
                                               from public.support_refunds r where r.order_id = d.order_id and d.order_id is not null
                                             union all
                                             select a.amount, a.destination, a.created_at, a.item_name
                                               from public.order_adjustments a where a.order_id = d.order_id and d.order_id is not null) x))
                       order by d.on_date, d.created_at)
                  from public.morning_days d left join public.orders o on o.id = d.order_id where d.booking_id = b.id), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'kind', p.kind, 'amount', p.amount, 'status', p.status, 'paid_at', p.paid_at,
                                                              'method', p.method, 'note', p.applied_note) order by p.created_at)
                            from public.morning_payments p where p.booking_id = b.id and p.status <> 'expired'), '[]'::jsonb),
    'done', (select count(*) from public.morning_days d where d.booking_id = b.id and d.status in ('delivered', 'not_reached')),
    'to_come', (select count(*) from public.morning_days d where d.booking_id = b.id and core.morning_day_open(d)),
    'last_date', (select max(on_date) from public.morning_days d where d.booking_id = b.id and d.status <> 'skipped'));
$$;


-- As 0144, with the 7-day missing-item refunds counting the store's own (order_adjustments).
create or replace function public.admin_morning_view(p_store_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_admin boolean := public.is_admin();
  v_stores uuid[];
  v_today date := core.ist_today();
  v_tomorrow date := core.ist_today() + 1;
  s public.morning_settings := core.morning_settings();
begin
  if not (v_admin or public.current_role() = 'store_staff') then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  v_stores := array(select x from unnest(core.morning_my_stores()) x where p_store_id is null or x = p_store_id);
  return jsonb_build_object(
    'today', v_today, 'tomorrow', v_tomorrow, 'admin', v_admin,
    'settings', jsonb_build_object('window_from', to_char(s.window_from, 'HH24:MI'), 'window_to', to_char(s.window_to, 'HH24:MI'),
                                   'cutoff', to_char(s.cutoff, 'HH24:MI'), 'make_at', to_char(s.make_at, 'HH24:MI')),
    'stores', (select coalesce(jsonb_agg(jsonb_build_object('id', st.id, 'name', st.name, 'code', st.code, 'on', st.id = any (s.store_ids)) order by st.name), '[]'::jsonb)
                 from public.stores st where st.id = any (core.morning_my_stores())),
    'stats', jsonb_build_object(
      'active', (select count(*) from public.morning_bookings b where b.store_id = any (v_stores) and b.status = 'active'),
      'doors_tomorrow', (select count(*) from public.morning_days d join public.morning_bookings b on b.id = d.booking_id
                          where b.store_id = any (v_stores) and b.status = 'active' and d.on_date = v_tomorrow and d.status in ('planned', 'made')),
      'skipped_tomorrow', (select count(*) from public.morning_days d join public.morning_bookings b on b.id = d.booking_id
                            where b.store_id = any (v_stores) and d.on_date = v_tomorrow and d.status = 'skipped'),
      'to_deliver', (select coalesce(sum(d.fee + (select coalesce(sum(i.quantity * i.unit_price), 0) from public.morning_day_items i where i.day_id = d.id)), 0)
                       from public.morning_days d join public.morning_bookings b on b.id = d.booking_id
                      where b.store_id = any (v_stores) and b.status = 'active' and d.status in ('planned', 'made')),
      'ending_soon', (select count(*) from public.morning_bookings b where b.store_id = any (v_stores) and b.status = 'active'
                        and (select max(on_date) from public.morning_days d where d.booking_id = b.id and d.status <> 'skipped') <= v_today + 2),
      -- rv-money (0145): help-request refunds and items found missing when packing (order_adjustments).
      'refunds_7d', (select count(*) from core.morning_refunds_since(v_stores, now() - interval '7 days')),
      'refunds_7d_amount', (select coalesce(sum(amount), 0) from core.morning_refunds_since(v_stores, now() - interval '7 days'))),
    'bookings', (select coalesce(jsonb_agg(x.j order by x.active desc, x.created_at desc), '[]'::jsonb) from (
       select b.status = 'active' as active, b.created_at, jsonb_build_object(
         'id', b.id, 'booking_number', b.booking_number, 'status', b.status, 'store_id', b.store_id, 'store', st.name,
         'customer', nullif(split_part(coalesce(pr.full_name, ''), ' ', 1), ''), 'user_id', case when v_admin then b.user_id end,
         'phone', case when v_admin then pr.phone end, 'area', b.address_snapshot->>'line2',
         'pattern', to_jsonb(b.pattern), 'deliveries', b.deliveries,
         'done', (select count(*) from public.morning_days d where d.booking_id = b.id and d.status in ('delivered', 'not_reached')),
         'all', (select count(*) from public.morning_days d where d.booking_id = b.id and d.status <> 'skipped'),
         'next', (select min(on_date) from public.morning_days d where d.booking_id = b.id and d.status in ('planned', 'made')),
         'next_skipped', exists (select 1 from public.morning_days d where d.booking_id = b.id and d.on_date = v_tomorrow and d.status = 'skipped'),
         'last', (select max(on_date) from public.morning_days d where d.booking_id = b.id and d.status <> 'skipped'),
         'each_morning', b.each_morning, 'fee_per_morning', b.fee_per_morning, 'free_reason', b.free_reason,
         'paid', (select coalesce(sum(p.amount), 0) from public.morning_payments p where p.booking_id = b.id and p.status = 'captured'),
         'created_at', b.created_at) as j
         from public.morning_bookings b join public.stores st on st.id = b.store_id join public.profiles pr on pr.id = b.user_id
        where b.store_id = any (v_stores) and b.status <> 'expired'
        order by b.status = 'active' desc, b.created_at desc limit 1000) x),
    'per_store', (select coalesce(jsonb_agg(jsonb_build_object(
        'store_id', st.id, 'store', st.name,
        'active', (select count(*) from public.morning_bookings b where b.store_id = st.id and b.status = 'active'),
        'doors_tomorrow', (select count(*) from public.morning_days d join public.morning_bookings b on b.id = d.booking_id
                            where b.store_id = st.id and b.status = 'active' and d.on_date = v_tomorrow and d.status in ('planned', 'made')),
        'rounds_tomorrow', (select count(distinct d.round) from public.morning_days d join public.morning_bookings b on b.id = d.booking_id
                             where b.store_id = st.id and d.on_date = v_tomorrow and d.round is not null),
        'riders_tomorrow', (select count(distinct o.rider_id) from public.morning_days d join public.orders o on o.id = d.order_id
                             where o.store_id = st.id and d.on_date = v_tomorrow and o.rider_id is not null),
        -- Free delivery from (the break-even customers see), and whether costs, the override or the estimate made it.
        'break_even', (core.morning_break_even(st.id)->>'break_even')::bigint,
        'break_even_source', core.morning_break_even(st.id)->>'source') order by st.name), '[]'::jsonb)
        from public.stores st where st.id = any (v_stores)),
    'items', (select coalesce(jsonb_agg(jsonb_build_object('product_id', m.product_id, 'name', p.name, 'unit_label', p.unit_label, 'price', p.price,
                                                            'active', p.is_active,
                                                            'bookings', (select count(*) from public.morning_booking_items bi join public.morning_bookings b on b.id = bi.booking_id
                                                                          where bi.product_id = m.product_id and b.status = 'active' and b.store_id = any (v_stores)))
                                        order by m.sort, p.name), '[]'::jsonb)
                from public.morning_items m join public.products p on p.id = m.product_id));
end;
$$;


-- As 0144, with each item's quantity as booked and what was refunded (found missing, or by a help request).
create or replace function public.staff_morning_pick_list(p_day date, p_store_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  s public.morning_settings := core.morning_settings();
  v_made boolean;
begin
  if not public.is_location_staff(p_store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  v_made := exists (select 1 from public.morning_days d join public.morning_bookings b on b.id = d.booking_id
                     where b.store_id = p_store_id and d.on_date = p_day and d.order_id is not null);
  return jsonb_build_object(
    'day', p_day, 'store_id', p_store_id, 'store', (select name from public.stores where id = p_store_id), 'made', v_made,
    'make_at', to_char(s.make_at, 'HH24:MI'), 'cutoff', to_char(s.cutoff, 'HH24:MI'), 'window_from', to_char(s.window_from, 'HH24:MI'),
    'stores', (select coalesce(jsonb_agg(jsonb_build_object('id', st.id, 'name', st.name) order by st.name), '[]'::jsonb) from public.stores st where st.id = any (core.morning_my_stores())),
    -- Before the orders are made: what the bookings hold so far (it can still change until the cut-off).
    'totals', (select coalesce(jsonb_agg(jsonb_build_object('product_id', t.product_id, 'name', p.name, 'unit_label', p.unit_label, 'to_pack', t.q,
                                                             'in_stock', coalesce(i.quantity, 0), 'short', greatest(0, t.q - coalesce(i.quantity, 0))) order by p.name), '[]'::jsonb)
                 from (select x.product_id, sum(x.q)::int as q from (
                         select oi.product_id, oi.quantity as q from public.morning_days d join public.orders o on o.id = d.order_id join public.order_items oi on oi.order_id = o.id
                          where v_made and o.store_id = p_store_id and d.on_date = p_day and o.status <> 'cancelled'
                         union all
                         select di.product_id, di.quantity from public.morning_days d join public.morning_bookings b on b.id = d.booking_id join public.morning_day_items di on di.day_id = d.id
                          where not v_made and b.store_id = p_store_id and b.status = 'active' and d.on_date = p_day and d.status = 'planned') x
                       group by x.product_id) t
                 join public.products p on p.id = t.product_id
                 left join public.inventory i on i.store_id = p_store_id and i.product_id = t.product_id),
    'doors', (select count(*) from public.morning_days d join public.morning_bookings b on b.id = d.booking_id
               where b.store_id = p_store_id and d.on_date = p_day and d.status in ('planned', 'made', 'delivered', 'not_reached')),
    'rounds', (select coalesce(jsonb_agg(r.j order by r.round), '[]'::jsonb) from (
       select d.round, jsonb_build_object('round', d.round,
         'riders', (select coalesce(jsonb_agg(distinct coalesce(split_part(rp.full_name, ' ', 1), 'Rider')), '[]'::jsonb)
                      from public.morning_days d2 join public.orders o2 on o2.id = d2.order_id join public.profiles rp on rp.id = o2.rider_id
                     where o2.store_id = p_store_id and d2.on_date = p_day and d2.round = d.round),
         'doors', jsonb_agg(jsonb_build_object(
            'seq', d.seq, 'bag', d.bag, 'order_id', o.id, 'order_number', o.order_number, 'status', o.status, 'day_status', d.status,
            'for', coalesce(nullif(split_part(coalesce(o.address_snapshot->>'recipient_name', pr.full_name, ''), ' ', 1), ''), 'Customer'),
            'door', concat_ws(', ', o.address_snapshot->>'line1', o.address_snapshot->>'line2'),
            'booking_number', b.booking_number, 'photo', d.photo_path is not null,
            -- rv-money (0145): quantity as booked; refunded = found missing when packing (the line came
            -- down) plus what a help request refunded since.
            'items', (select jsonb_agg(jsonb_build_object('order_item_id', oi.id, 'name', oi.name, 'quantity', coalesce(oi.original_quantity, oi.quantity),
                                                          'refunded', coalesce(oi.original_quantity, oi.quantity) - oi.quantity
                                                                      + coalesce((select sum((e->>'quantity')::int) from public.support_refunds sr, jsonb_array_elements(sr.items) e
                                                                                   where sr.order_id = o.id and (e->>'order_item_id')::uuid = oi.id), 0)) order by oi.name)
                        from public.order_items oi where oi.order_id = o.id)) order by d.seq)) as j
         from public.morning_days d join public.orders o on o.id = d.order_id join public.morning_bookings b on b.id = d.booking_id
         join public.profiles pr on pr.id = o.user_id
        where o.store_id = p_store_id and d.on_date = p_day and d.round is not null
        group by d.round) r));
end;
$$;


-- As 0144, but a booking ends when no morning is still to come (a morning whose order was cancelled is done).
create or replace function core.run_morning_jobs(p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  s public.morning_settings := core.morning_settings();
  v_today date := (p_now at time zone 'Asia/Kolkata')::date;
  v_time time := (p_now at time zone 'Asia/Kolkata')::time;
  v_made integer := 0;
  v_msgs integer := 0;
begin
  if v_time >= s.make_at then
    v_made := core.morning_make_orders(v_today + 1);
    if v_made > 0 then
      perform core.kick_morning_route(v_today + 1);
    end if;
  elsif v_time < s.window_from then
    v_made := core.morning_make_orders(v_today);
  end if;
  if v_time >= s.make_at then
    v_msgs := core.morning_end_messages(v_today);
  end if;
  update public.morning_bookings set status = 'expired', updated_at = now() where status = 'pending_payment' and created_at < p_now - interval '1 day';
  update public.morning_payments set status = 'expired', updated_at = now() where status = 'created' and created_at < p_now - interval '1 day';
  update public.morning_bookings b set status = 'ended', ended_at = p_now, updated_at = now()
   where b.status = 'active' and not exists (select 1 from public.morning_days d where d.booking_id = b.id and core.morning_day_open(d));
  return jsonb_build_object('made', v_made, 'messages', v_msgs);
end;
$$;


-- As 0085, without morning doors (their round's rider takes them).
create or replace function public.rider_pool()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_rules public.rider_rules%rowtype := core.rider_rules();
  l public.rider_locations%rowtype;
  v_fresh boolean;
  v_shop boolean := core.rider_is_shop_rider(auth.uid());
begin
  if public.current_role() <> 'rider' then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into l from public.rider_locations where rider_id = auth.uid();
  v_fresh := l.rider_id is not null and l.updated_at > now() - interval '10 minutes';
  return (
    with pool as (
      select o.*, s.name as store_name, s.kind as store_kind, s.lat as store_lat, s.lng as store_lng,
             core.order_lat(o) as drop_lat, core.order_lng(o) as drop_lng,
             case when v_fresh then core.door_distance_m(l.lat, l.lng, s.lat, s.lng) end as rider_m
        from public.orders o join public.stores s on s.id = o.store_id
       where o.rider_id is null and o.status = 'ready' and public.rider_serves_store(auth.uid(), o.store_id)
         -- rv-money (0145): a morning door goes with its round (rider_take_morning_round), never one by one.
         and o.channel <> 'morning'
    ), near as (
      select * from pool p where v_shop or (p.rider_m is not null and p.rider_m <= v_rules.pool_radius_m)
    )
    select jsonb_build_object(
      'radius_m', v_rules.pool_radius_m,
      'online', coalesce(l.is_online, false),
      'has_position', v_fresh,
      'shop_rider', v_shop,
      'farther', (select count(*) from pool) - (select count(*) from near),
      'orders', coalesce((select jsonb_agg(jsonb_build_object(
          'id', n.id, 'order_number', n.order_number, 'status', n.status, 'channel', n.channel, 'payment_method', n.payment_method,
          'total', n.total, 'tip', n.tip, 'cash_to_collect', public.order_cash_to_collect(n.id),
          'promised_at', n.promised_at, 'slot_start', n.slot_start, 'slot_end', n.slot_end, 'created_at', n.created_at,
          'store', jsonb_build_object('id', n.store_id, 'name', n.store_name, 'kind', n.store_kind, 'lat', n.store_lat, 'lng', n.store_lng),
          'store_m', n.rider_m,
          'drop_m', core.door_distance_m(n.store_lat, n.store_lng, n.drop_lat, n.drop_lng),
          'pincode', n.address_snapshot->>'pincode',
          'items', (select coalesce(sum(i.quantity), 0) from public.order_items i where i.order_id = n.id and i.quantity > 0))
        order by n.rider_m nulls last, n.created_at) from near n), '[]'::jsonb)));
end;
$$;


-- As 0085, refusing a morning door (taken with its round).
create or replace function public.rider_claim_order(p_order_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_active integer;
  v_order public.orders%rowtype;
  v_store public.stores%rowtype;
  l public.rider_locations%rowtype;
begin
  if public.current_role() <> 'rider' then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into v_order from public.orders where id = p_order_id;
  -- rv-money (0145): a morning door is taken with its round, never from the pool.
  if not found or v_order.channel = 'morning' or not public.rider_serves_store(auth.uid(), v_order.store_id) then
    raise exception 'ORDER_ALREADY_TAKEN' using errcode = 'P0001';
  end if;
  select * into v_store from public.stores where id = v_order.store_id;
  select count(*) into v_active from public.orders
   where rider_id = auth.uid() and status = any (public.rider_busy_statuses()) and channel <> 'two_day';
  if v_active >= 3 then
    raise exception 'TOO_MANY_ACTIVE' using errcode = 'P0001';
  end if;
  if v_order.channel = 'ten_min' then
    if not (core.rider_work(auth.uid())).ten_min then
      raise exception 'NOT_TEN_MIN_RIDER' using errcode = 'P0001';
    end if;
    if not core.rider_two_day_allows(auth.uid(),
             now() + make_interval(secs => coalesce((select core.travel_s(rl.lat, rl.lng, v_store.lat, v_store.lng) from public.rider_locations rl where rl.rider_id = auth.uid()), 0)
                                           + core.travel_s(v_store.lat, v_store.lng, coalesce(core.order_lat(v_order), v_store.lat), coalesce(core.order_lng(v_order), v_store.lng))),
             coalesce(core.order_lat(v_order), v_store.lat), coalesce(core.order_lng(v_order), v_store.lng)) then
      raise exception 'TWO_DAY_SOON' using errcode = 'P0001';
    end if;
  end if;
  -- Online, and near the store (the pool's distance), unless the shop's own rider.
  select * into l from public.rider_locations where rider_id = auth.uid();
  if not coalesce(l.is_online, false) then
    raise exception 'NOT_ONLINE' using errcode = 'P0001';
  end if;
  if not core.rider_is_shop_rider(auth.uid()) then
    if l.updated_at <= now() - interval '10 minutes' then
      raise exception 'LOCATION_REQUIRED' using errcode = 'P0001';
    end if;
    if core.door_distance_m(l.lat, l.lng, v_store.lat, v_store.lng) > (core.rider_rules()).pool_radius_m then
      raise exception 'TOO_FAR_FROM_STORE' using errcode = 'P0001';
    end if;
  end if;
  update public.orders set rider_id = auth.uid() where id = p_order_id and rider_id is null and status = 'ready';
  if not found then
    raise exception 'ORDER_ALREADY_TAKEN' using errcode = 'P0001';
  end if;
  perform public.append_order_event(p_order_id, 'ready', 'Rider accepted', auth.uid());
end;
$$;



