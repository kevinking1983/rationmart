-- 0094: Every report counts a day in India time, midnight to midnight (owner's decision of 24 Nov 2026).
-- Older reports turned their from/to dates into moments in the database's own time zone (world time,
-- UTC), so a day ran from 5:30 am to 5:30 am India time and a 2 am order landed on the day before.
-- A day is now 00:00 to 24:00 Asia/Kolkata, and a from/to range covers whole India days inclusive:
-- core.ist_day_start(p_from) up to core.ist_day_start(p_to + 1); "today" is core.ist_today() (both 0085).
--
-- Replaced, each from its latest definition, with only the day arithmetic changed:
-- * Report cores used by Console 1 and by Console 2 with its real-figures filter (ration-owner
--   service/stats.mjs passes the same dates): report_stock_lines_core and report_stock_net_core (so the
--   stock in, out and net registers and the CA's stock value), report_admin_margin_report_core,
--   report_failed_deliveries_core, report_admin_control_room_core ("looked for it today" is the India
--   day; batches expiring and purchase orders overdue count from India's date).
-- * The assistants' read-only figures (they serve, never decide): ai_admin_period_figures, ai_admin_sales,
--   ai_admin_item_margins, ai_admin_rider_performance, ai_admin_stock_lost, ai_admin_ratings,
--   ai_admin_tickets, ai_admin_register_explain, ai_admin_register_mismatches, ai_admin_expiring,
--   ai_admin_supplier_facts.
-- * admin_market_prices (last 30 India days), admin_save_purchase_order (expected date) and
--   admin_receive_purchase_order (days late, for the supplier scorecard), basket_suggestions ("last
--   time N days ago") and ration_plan_suggest (India months).
--
-- Already in India days, kept: the payment figures (0087), usage (0080), forecasts, delivery times and
-- alerts (0059), the CA's Books (0075: GST periods are India months), bills (0077, 0083), rider tabs,
-- history and ratings (0060, 0085), rider cash and cash reconciliation, the staff and shop dashboards,
-- the store logs (0066, 0081) and the order search (0086).
-- Tests: supabase/tests/ist-days.sql (a sale at 23:30 and one at 00:30 India time in each report).

-- Stock registers (in, out, net) and the CA's stock value: a period is whole India days.
-- public.report_stock_lines_core: latest was 0061_report_speed.sql.
create or replace function public.report_stock_lines_core(p_from date, p_to date, p_store_id uuid default null, p_product_id uuid default null,
                                                          p_exclude_orders uuid[] default null, p_adjust jsonb default null)
returns table (line public.stock_register_line, in_period boolean, raw_quantity integer, raw_after integer)
language plpgsql stable security definer set search_path = public as $$
begin
  if coalesce(cardinality(p_exclude_orders), 0) = 0
     and coalesce(jsonb_array_length(case when jsonb_typeof(p_adjust) = 'array' then p_adjust else '[]'::jsonb end), 0) = 0 then
    -- Nothing hidden or taken off (Console 1): the lines before the period are only added up.
    return query
    with pre as (
      select m.store_id, m.product_id, sum(m.quantity)::int as opening, max(m.created_at) as last_at
        from public.stock_movements m
       where (p_store_id is null or m.store_id = p_store_id) and (p_product_id is null or m.product_id = p_product_id)
         and m.created_at < core.ist_day_start(p_from)
       group by m.store_id, m.product_id
    ), run as (
      select m.*, m.quantity as shown,
             coalesce(pr.opening, 0) + sum(m.quantity) over (partition by m.store_id, m.product_id order by m.created_at, m.id) as after_shown
        from public.stock_movements m
        left join pre pr on pr.store_id = m.store_id and pr.product_id = m.product_id
       where (p_store_id is null or m.store_id = p_store_id) and (p_product_id is null or m.product_id = p_product_id)
         and m.created_at >= core.ist_day_start(p_from) and m.created_at < core.ist_day_start(p_to + 1)
    )
  select row(r.id, r.created_at, r.store_id, s.code, s.name, r.product_id, p.item_code, p.name, p.unit_label,
             r.kind, r.shown, r.quantity, r.after_shown::int, r.unit_cost,
             r.influx_id, r.reference, r.note, o.id, o.order_number, coalesce(r.ticket_id, tr.id), coalesce(t.ticket_number, tr.ticket_number),
             sup.name, po.po_number, substring(r.reference from ' · bill (.*)$'), src.influx, src.codes,
             actor.full_name, raiser.full_name, asker.full_name, approver.full_name)::public.stock_register_line,
         true, r.quantity, r.quantity_after
    from run r
    join public.stores s on s.id = r.store_id
    join public.products p on p.id = r.product_id
    left join public.orders o on o.order_number = r.reference
    left join public.support_tickets t on t.id = r.ticket_id
    left join public.support_tickets tr on r.ticket_id is null and r.reference is not null and tr.ticket_number = split_part(r.reference, ' · ', 1)
    left join public.purchase_orders po on r.kind = 'intake' and r.reference is not null and po.po_number = split_part(r.reference, ' · ', 1)
    left join public.suppliers sup on sup.id = po.supplier_id
    left join public.profiles actor on actor.id = r.actor_id
    left join lateral (
      select array_agg(distinct x.influx_id) filter (where x.influx_id is not null) as influx,
             array_agg(distinct b.batch_code) filter (where b.batch_code is not null) as codes
        from public.batch_allocations a join public.stock_batches b on b.id = a.batch_id
        left join public.stock_movements x on x.id = b.source_movement_id
       where r.quantity < 0 and a.movement_id = r.id
    ) src on true
    left join lateral (
      select ap.requested_by, ap.decided_by from public.support_approvals ap
       where r.ticket_id is not null and ap.ticket_id = r.ticket_id and ap.details->'movement_ids' ? r.id::text
       limit 1
    ) ap on true
    left join public.profiles raiser on raiser.id = case when r.kind in ('stock_lost', 'stock_found') then t.user_id end
    left join public.profiles asker on asker.id = ap.requested_by
    left join public.profiles approver on approver.id = ap.decided_by
   where r.shown <> 0
    union all
    -- Before the period: one line per item carrying what its lines add up to (the opening).
    select row(null, pre.last_at, pre.store_id, s.code, s.name, pre.product_id, p.item_code, p.name, p.unit_label,
               'opening_balance', pre.opening, pre.opening, pre.opening, null, null, null, null,
               null, null, null, null, null, null, null, null, null, null, null, null, null)::public.stock_register_line,
           false, pre.opening, pre.opening
      from pre
      join public.stores s on s.id = pre.store_id
      join public.products p on p.id = pre.product_id
     where pre.opening <> 0;
  else
    return query
    with adj as (
        select (e->>'movement_id')::uuid as movement_id, sum((e->>'quantity')::int)::int as quantity
          from jsonb_array_elements(case when jsonb_typeof(p_adjust) = 'array' then p_adjust else '[]'::jsonb end) e
         group by 1
      ), hidden as (
        select o.order_number from public.orders o where o.id = any (coalesce(p_exclude_orders, '{}'))
      ), m as (
        select m.*,
               case when m.reference is not null and m.reference in (select order_number from hidden) then 0
                    else m.quantity - coalesce((select a.quantity from adj a where a.movement_id = m.id), 0) end as shown
          from public.stock_movements m
         where (p_store_id is null or m.store_id = p_store_id) and (p_product_id is null or m.product_id = p_product_id)
           and m.created_at < core.ist_day_start(p_to + 1)
      ), run as (
        select m.*, sum(m.shown) over (partition by m.store_id, m.product_id order by m.created_at, m.id) as after_shown
          from m
      )
      select row(r.id, r.created_at, r.store_id, s.code, s.name, r.product_id, p.item_code, p.name, p.unit_label,
                 r.kind, r.shown, r.quantity, r.after_shown::int, r.unit_cost,
                 r.influx_id, r.reference, r.note, o.id, o.order_number, coalesce(r.ticket_id, tr.id), coalesce(t.ticket_number, tr.ticket_number),
                 sup.name, po.po_number, substring(r.reference from ' · bill (.*)$'), src.influx, src.codes,
                 actor.full_name, raiser.full_name, asker.full_name, approver.full_name)::public.stock_register_line,
             r.created_at >= core.ist_day_start(p_from), r.quantity, r.quantity_after
        from run r
        join public.stores s on s.id = r.store_id
        join public.products p on p.id = r.product_id
        left join public.orders o on o.order_number = r.reference
        left join public.support_tickets t on t.id = r.ticket_id
        left join public.support_tickets tr on r.ticket_id is null and r.reference is not null and tr.ticket_number = split_part(r.reference, ' · ', 1)
        left join public.purchase_orders po on r.kind = 'intake' and r.reference is not null and po.po_number = split_part(r.reference, ' · ', 1)
        left join public.suppliers sup on sup.id = po.supplier_id
        left join public.profiles actor on actor.id = r.actor_id
        left join lateral (
          select array_agg(distinct x.influx_id) filter (where x.influx_id is not null) as influx,
                 array_agg(distinct b.batch_code) filter (where b.batch_code is not null) as codes
            from public.batch_allocations a join public.stock_batches b on b.id = a.batch_id
            left join public.stock_movements x on x.id = b.source_movement_id
           where r.quantity < 0 and a.movement_id = r.id
        ) src on true
        left join lateral (
          select ap.requested_by, ap.decided_by from public.support_approvals ap
           where r.ticket_id is not null and ap.ticket_id = r.ticket_id and ap.details->'movement_ids' ? r.id::text
           limit 1
        ) ap on true
        left join public.profiles raiser on raiser.id = case when r.kind in ('stock_lost', 'stock_found') then t.user_id end
        left join public.profiles asker on asker.id = ap.requested_by
        left join public.profiles approver on approver.id = ap.decided_by
       where r.shown <> 0;
  end if;
end;
$$;

-- public.report_stock_net_core: latest was 0061_report_speed.sql.
create or replace function public.report_stock_net_core(p_from date, p_to date, p_store_id uuid default null, p_product_id uuid default null,
                                                        p_exclude_orders uuid[] default null, p_adjust jsonb default null)
returns setof public.stock_net_line language plpgsql stable security definer set search_path = public as $$
begin
  if coalesce(cardinality(p_exclude_orders), 0) = 0
     and coalesce(jsonb_array_length(case when jsonb_typeof(p_adjust) = 'array' then p_adjust else '[]'::jsonb end), 0) = 0 then
    -- Nothing hidden or taken off (Console 1): what each item's lines add up to, straight from the lines.
    return query
    with agg as (
        select m.store_id, m.product_id,
               coalesce(sum(m.quantity) filter (where m.created_at < core.ist_day_start(p_from)), 0)::int as opening,
               coalesce(sum(m.quantity) filter (where m.created_at >= core.ist_day_start(p_from) and m.quantity > 0), 0)::int as inward,
               coalesce(-sum(m.quantity) filter (where m.created_at >= core.ist_day_start(p_from) and m.quantity < 0), 0)::int as outward,
               sum(m.quantity)::int as total
          from public.stock_movements m
         where (p_store_id is null or m.store_id = p_store_id) and (p_product_id is null or m.product_id = p_product_id)
           and m.created_at < core.ist_day_start(p_to + 1)
         group by m.store_id, m.product_id
      ), last as (
        select distinct on (m.store_id, m.product_id) m.store_id, m.product_id, m.quantity_after
          from public.stock_movements m
         where (p_store_id is null or m.store_id = p_store_id) and (p_product_id is null or m.product_id = p_product_id)
           and m.created_at < core.ist_day_start(p_to + 1)
         order by m.store_id, m.product_id, m.created_at desc, m.id desc
      ), raw as (
        select a.store_id, a.product_id, a.total, l.quantity_after as last_after from agg a join last l on l.store_id = a.store_id and l.product_id = a.product_id
      ), sums as (
        select store_id, product_id, opening, inward, outward, total as closing from agg
      ), keys as (
        select store_id, product_id from raw
        union
        select i.store_id, i.product_id from public.inventory i
         where i.quantity <> 0 and (p_store_id is null or i.store_id = p_store_id) and (p_product_id is null or i.product_id = p_product_id)
      ), held as (
        select k.store_id, k.product_id, coalesce(x.opening, 0) as opening, coalesce(x.inward, 0) as inward, coalesce(x.outward, 0) as outward,
               coalesce(x.closing, 0) as closing, coalesce(r.total, 0) as raw_total,
               case when core.ist_day_start(p_to + 1) > now() then coalesce(i.quantity, 0) else coalesce(r.last_after, 0) end as held_raw
          from keys k
          left join sums x on x.store_id = k.store_id and x.product_id = k.product_id
          left join raw r on r.store_id = k.store_id and r.product_id = k.product_id
          left join public.inventory i on i.store_id = k.store_id and i.product_id = k.product_id
      )
      select h.store_id, s.code, s.name, h.product_id, p.item_code, p.name, p.unit_label,
             h.opening, h.inward, h.outward, h.closing,
             (h.held_raw + h.closing - h.raw_total)::int,  -- what is held, less what the lists hide
             h.raw_total = h.held_raw
        from held h join public.stores s on s.id = h.store_id join public.products p on p.id = h.product_id
       where h.opening <> 0 or h.inward <> 0 or h.outward <> 0 or h.closing <> 0 or h.held_raw <> 0 or h.raw_total <> h.held_raw
       order by s.name, p.name;
  else
    return query
    with l as (
        select (x.line).store_id, (x.line).product_id, (x.line).created_at, (x.line).movement_id, (x.line).quantity as shown, x.in_period
          from public.report_stock_lines_core(p_from, p_to, p_store_id, p_product_id, p_exclude_orders, p_adjust) x
      ), raw as (
        -- Every line as recorded, for the check against the stock held: their sum and the last balance.
        select a.store_id, a.product_id, a.total, l.quantity_after as last_after
          from (select m.store_id, m.product_id, sum(m.quantity)::int as total from public.stock_movements m
                 where (p_store_id is null or m.store_id = p_store_id) and (p_product_id is null or m.product_id = p_product_id)
                   and m.created_at < core.ist_day_start(p_to + 1)
                 group by m.store_id, m.product_id) a
          join (select distinct on (m.store_id, m.product_id) m.store_id, m.product_id, m.quantity_after from public.stock_movements m
                 where (p_store_id is null or m.store_id = p_store_id) and (p_product_id is null or m.product_id = p_product_id)
                   and m.created_at < core.ist_day_start(p_to + 1)
                 order by m.store_id, m.product_id, m.created_at desc, m.id desc) l on l.store_id = a.store_id and l.product_id = a.product_id
      ), sums as (
        select store_id, product_id,
               coalesce(sum(shown) filter (where not in_period), 0)::int as opening,
               coalesce(sum(shown) filter (where in_period and shown > 0), 0)::int as inward,
               coalesce(-sum(shown) filter (where in_period and shown < 0), 0)::int as outward,
               coalesce(sum(shown), 0)::int as closing
          from l group by store_id, product_id
      ), keys as (
        select store_id, product_id from raw
        union
        select i.store_id, i.product_id from public.inventory i
         where i.quantity <> 0 and (p_store_id is null or i.store_id = p_store_id) and (p_product_id is null or i.product_id = p_product_id)
      ), held as (
        select k.store_id, k.product_id, coalesce(x.opening, 0) as opening, coalesce(x.inward, 0) as inward, coalesce(x.outward, 0) as outward,
               coalesce(x.closing, 0) as closing, coalesce(r.total, 0) as raw_total,
               case when core.ist_day_start(p_to + 1) > now() then coalesce(i.quantity, 0) else coalesce(r.last_after, 0) end as held_raw
          from keys k
          left join sums x on x.store_id = k.store_id and x.product_id = k.product_id
          left join raw r on r.store_id = k.store_id and r.product_id = k.product_id
          left join public.inventory i on i.store_id = k.store_id and i.product_id = k.product_id
      )
      select h.store_id, s.code, s.name, h.product_id, p.item_code, p.name, p.unit_label,
             h.opening, h.inward, h.outward, h.closing,
             (h.held_raw + h.closing - h.raw_total)::int,  -- what is held, less what the lists hide
             h.raw_total = h.held_raw
        from held h join public.stores s on s.id = h.store_id join public.products p on p.id = h.product_id
       where h.opening <> 0 or h.inward <> 0 or h.outward <> 0 or h.closing <> 0 or h.held_raw <> 0 or h.raw_total <> h.held_raw
       order by s.name, p.name;
  end if;
end;
$$;


-- Margin report (Console 1, and Console 2 with its real-figures filter).
-- public.report_admin_margin_report_core: latest was 0070_refund_rules.sql.
create or replace function public.report_admin_margin_report_core(p_from date, p_to date, p_store_id uuid default null,
                                                                   p_exclude uuid[] default null, p_only uuid[] default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_from timestamptz := core.ist_day_start(p_from);
  v_to timestamptz := core.ist_day_start(p_to + 1);
begin
  return (
    with o as (
      select o.* from public.orders o
       where o.status = 'delivered' and o.delivered_at >= v_from and o.delivered_at < v_to
         and (p_store_id is null or o.store_id = p_store_id)
         and public.report_order_passes(o.id, p_exclude, p_only)
    ), lines as (
      select o.store_id, i.product_id, i.quantity, i.line_total, c.unit_cost
        from o join public.order_items i on i.order_id = o.id
        left join public.order_item_costs c on c.order_item_id = i.id
       where i.quantity > 0
    ), refunds as (
      select o.store_id,
             coalesce(sr.amount, 0) + coalesce(rf.amount, 0) as amount
        from o
        left join (select order_id, sum(amount) as amount from public.support_refunds where order_id is not null group by 1) sr on sr.order_id = o.id
        left join (select p.order_id, sum(r.amount) as amount from public.refunds r join public.payments p on p.id = r.payment_id
                    where r.status = 'processed' and not exists (select 1 from public.support_refunds x where x.refund_id = r.id)
                      and not exists (select 1 from public.order_adjustments a where a.refund_id = r.id) group by 1) rf on rf.order_id = o.id
    ), writeoffs as (
      -- Not about orders: none with p_only.
      select m.store_id, sum(-m.quantity * coalesce(c.last_unit_cost, 0))::bigint as value, sum(-m.quantity)::int as units
        from public.stock_movements m left join public.inventory_costs c on c.store_id = m.store_id and c.product_id = m.product_id
       where m.kind = 'damage' and m.created_at >= v_from and m.created_at < v_to and (p_store_id is null or m.store_id = p_store_id)
         and p_only is null
       group by m.store_id
    ), failed as (
      select f.store_id, count(*) as orders, sum(f.order_total) as value
        from public.failed_deliveries f
       where f.failed_at >= v_from and f.failed_at < v_to and (p_store_id is null or f.store_id = p_store_id)
         and public.report_order_passes(f.order_id, p_exclude, p_only)
       group by f.store_id
    ), oa as (
      select store_id, count(*) as orders, sum(delivery_fee + handling_fee) as fees, sum(tip) as tips, sum(discount) as discounts from o group by store_id
    ), la as (
      select store_id, sum(line_total) as item_sales, sum(line_total) filter (where unit_cost is not null) as costed_sales,
             sum(unit_cost * quantity) filter (where unit_cost is not null) as cogs
        from lines group by store_id
    ), ra as (
      select store_id, sum(amount) as amount from refunds group by store_id
    ), per_store as (
      select s.id as store_id, s.name, s.code, s.kind,
             coalesce(oa.orders, 0) as orders, coalesce(la.item_sales, 0) as item_sales, coalesce(la.costed_sales, 0) as costed_sales,
             coalesce(la.cogs, 0) as cogs, coalesce(oa.fees, 0) as fees, coalesce(oa.tips, 0) as tips, coalesce(oa.discounts, 0) as discounts,
             coalesce(ra.amount, 0) as refunds, coalesce(w.value, 0) as write_offs, coalesce(fd.orders, 0) as failed_orders, coalesce(fd.value, 0) as served_no_income
        from public.stores s
        left join oa on oa.store_id = s.id
        left join la on la.store_id = s.id
        left join ra on ra.store_id = s.id
        left join writeoffs w on w.store_id = s.id
        left join failed fd on fd.store_id = s.id
       where (p_store_id is null or s.id = p_store_id)
    ), items as (
      select l.product_id, sum(l.quantity)::int as units, sum(l.line_total) as sales, sum(l.unit_cost * l.quantity) as cost,
             sum(l.line_total) - sum(l.unit_cost * l.quantity) as margin
        from lines l where l.unit_cost is not null group by l.product_id
    )
    select jsonb_build_object(
      'from', p_from, 'to', p_to,
      'stores', coalesce((select jsonb_agg(jsonb_build_object(
          'store_id', ps.store_id, 'name', ps.name, 'code', ps.code, 'kind', ps.kind, 'orders', ps.orders,
          'item_sales', ps.item_sales, 'cogs', ps.cogs, 'gross_margin', ps.costed_sales - ps.cogs,
          'margin_pct', case when ps.costed_sales > 0 then round((ps.costed_sales - ps.cogs) * 100.0 / ps.costed_sales, 1) end,
          'cost_coverage_pct', case when ps.item_sales > 0 then round(ps.costed_sales * 100.0 / ps.item_sales, 1) end,
          'fees', ps.fees, 'tips', ps.tips, 'discounts', ps.discounts, 'refunds', ps.refunds, 'write_offs', ps.write_offs,
          'failed_orders', ps.failed_orders, 'served_no_income', ps.served_no_income,
          'avg_order', case when ps.orders > 0 then round((ps.item_sales + ps.fees - ps.discounts)::numeric / ps.orders) end)
          order by ps.item_sales desc) from per_store ps where ps.orders > 0 or ps.write_offs > 0 or ps.failed_orders > 0), '[]'::jsonb),
      'top_items', coalesce((select jsonb_agg(jsonb_build_object('product_id', x.product_id, 'name', p.name, 'item_code', p.item_code, 'units', x.units, 'sales', x.sales, 'margin', x.margin,
                                                                 'margin_pct', case when x.sales > 0 then round(x.margin * 100.0 / x.sales, 1) end) order by x.margin desc)
                               from (select * from items order by margin desc limit 15) x join public.products p on p.id = x.product_id), '[]'::jsonb),
      'bottom_items', coalesce((select jsonb_agg(jsonb_build_object('product_id', x.product_id, 'name', p.name, 'item_code', p.item_code, 'units', x.units, 'sales', x.sales, 'margin', x.margin,
                                                                    'margin_pct', case when x.sales > 0 then round(x.margin * 100.0 / x.sales, 1) end) order by x.margin)
                                  from (select * from items order by margin limit 15) x join public.products p on p.id = x.product_id), '[]'::jsonb)
    )
  );
end;
$$;


-- Failed deliveries report.
-- public.report_failed_deliveries_core: latest was 0052_stock_rules.sql.
create or replace function public.report_failed_deliveries_core(p_from date, p_to date, p_store_id uuid default null,
                                                                p_exclude uuid[] default null, p_only uuid[] default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_from timestamptz := core.ist_day_start(p_from);
  v_to timestamptz := core.ist_day_start(p_to + 1);
begin
  return (
    with f as (
      select f.*, o.order_number, s.name as store_name, s.code as store_code, pr.full_name as rider_name, t.ticket_number,
             (select coalesce(sum(-m.quantity), 0) from public.stock_movements m where m.reference = o.order_number and m.store_id = f.store_id and m.kind = 'delivery_lost')::int as lost_units,
             (select coalesce(sum(-m.quantity * coalesce(c.last_unit_cost, 0)), 0) from public.stock_movements m
                left join public.inventory_costs c on c.store_id = m.store_id and c.product_id = m.product_id
               where m.reference = o.order_number and m.store_id = f.store_id and m.kind = 'delivery_lost')::bigint as lost_value
        from public.failed_deliveries f
        join public.orders o on o.id = f.order_id
        join public.stores s on s.id = f.store_id
        left join public.profiles pr on pr.id = f.rider_id
        left join public.support_tickets t on t.id = f.ticket_id
       where f.failed_at >= v_from and f.failed_at < v_to and (p_store_id is null or f.store_id = p_store_id)
         and public.report_order_passes(f.order_id, p_exclude, p_only)
    )
    select jsonb_build_object(
      'from', p_from, 'to', p_to,
      'totals', jsonb_build_object('orders', (select count(*) from f), 'order_value', (select coalesce(sum(order_total), 0) from f),
                                   'refunds', (select coalesce(sum(refund_online + refund_wallet), 0) from f),
                                   'refunds_online', (select coalesce(sum(refund_online), 0) from f), 'refunds_wallet', (select coalesce(sum(refund_wallet), 0) from f),
                                   'back_in_stock', (select count(*) from f where goods = 'back_in_stock'), 'lost', (select count(*) from f where goods = 'lost'),
                                   'lost_units', (select coalesce(sum(lost_units), 0) from f), 'lost_value', (select coalesce(sum(lost_value), 0) from f)),
      'reasons', coalesce((select jsonb_agg(jsonb_build_object('reason', x.reason, 'label', public.failed_delivery_reason_label(x.reason), 'orders', x.n, 'order_value', x.v) order by x.n desc)
                             from (select reason, count(*) as n, sum(order_total) as v from f group by reason) x), '[]'::jsonb),
      'stores', coalesce((select jsonb_agg(jsonb_build_object('store_id', x.store_id, 'name', x.store_name, 'code', x.store_code, 'orders', x.n, 'order_value', x.v,
                                                              'refunds', x.r, 'lost', x.lost, 'lost_value', x.lv) order by x.n desc, x.store_name)
                            from (select store_id, store_name, store_code, count(*) as n, sum(order_total) as v, sum(refund_online + refund_wallet) as r,
                                         count(*) filter (where goods = 'lost') as lost, sum(lost_value) as lv
                                    from f group by store_id, store_name, store_code) x), '[]'::jsonb),
      'riders', coalesce((select jsonb_agg(jsonb_build_object('rider_id', x.rider_id, 'name', x.rider_name, 'orders', x.n, 'order_value', x.v, 'lost', x.lost) order by x.n desc)
                            from (select rider_id, max(rider_name) as rider_name, count(*) as n, sum(order_total) as v, count(*) filter (where goods = 'lost') as lost
                                    from f group by rider_id) x), '[]'::jsonb),
      'orders', coalesce((select jsonb_agg(jsonb_build_object('order_id', x.order_id, 'order_number', x.order_number, 'failed_at', x.failed_at, 'store', x.store_name,
                                                              'rider', x.rider_name, 'reason', x.reason, 'goods', x.goods, 'order_total', x.order_total,
                                                              'refund', x.refund_online + x.refund_wallet, 'lost_units', x.lost_units,
                                                              'ticket_id', x.ticket_id, 'ticket_number', x.ticket_number, 'note', x.note) order by x.failed_at desc)
                            from (select * from f order by failed_at desc limit 500) x), '[]'::jsonb)
    )
  );
end;
$$;


-- Control room: "today" is the India day; expiring and overdue are counted from India's date.
-- public.report_admin_control_room_core: latest was 0052_stock_rules.sql.
create or replace function public.report_admin_control_room_core(p_exclude uuid[] default null, p_only uuid[] default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v jsonb := '[]'::jsonb;
  r record;
begin
  for r in
    -- 10-minute orders late or close to their promise
    select 'late_orders' as kind, 'Orders late or about to be late' as title, count(*) as n,
           coalesce(jsonb_agg(jsonb_build_object('label', '#' || x.order_number || ' · ' || x.status || ' · ' || case when x.promised_at < now() then 'late by ' || ceil(extract(epoch from now() - x.promised_at) / 60) || ' min' else 'due in ' || ceil(extract(epoch from x.promised_at - now()) / 60) || ' min' end,
                                       'href', '/orders/' || x.id) order by x.promised_at) filter (where x.rn <= 5), '[]') as ex
      from (select o.*, row_number() over (order by o.promised_at) as rn from public.orders o
             where o.status in ('placed', 'accepted', 'packing', 'ready', 'picked_up', 'out_for_delivery') and o.promised_at is not null
               and o.promised_at < now() + interval '3 minutes' and o.channel = 'ten_min'
               and public.report_order_passes(o.id, p_exclude, p_only)) x
    union all
    select 'b2b_waiting', 'B2B orders waiting for the shop', count(*),
           coalesce(jsonb_agg(jsonb_build_object('label', '#' || x.order_number || ' · answer by ' || to_char(x.respond_by at time zone 'Asia/Kolkata', 'HH24:MI'), 'href', '/orders/' || x.id) order by x.respond_by) filter (where x.rn <= 5), '[]')
      from (select o.*, row_number() over (order by o.respond_by) as rn from public.orders o
             where o.status = 'awaiting_confirmation' and o.respond_by < now() + interval '30 minutes'
               and public.report_order_passes(o.id, p_exclude, p_only)) x
    union all
    select 'no_riders', 'Open 10-minute orders but no rider online', count(*),
           coalesce(jsonb_agg(jsonb_build_object('label', s.name || ' · ' || s.open_orders || ' open order(s)', 'href', '/orders')) filter (where true), '[]')
      from (select st.name, (select count(*) from public.orders o where o.store_id = st.id and o.status in ('placed', 'accepted', 'packing', 'ready') and o.rider_id is null
                                and public.report_order_passes(o.id, p_exclude, p_only)) as open_orders
              from public.stores st where st.kind = 'dark_store' and st.is_open) s
     where s.open_orders > 0 and not exists (select 1 from public.rider_locations rl where rl.is_online and rl.updated_at > now() - interval '10 minutes')
    union all
    select 'wanted_out', 'Out of stock and customers looked for it today', count(*),
           coalesce(jsonb_agg(jsonb_build_object('label', x.name || ' · ' || x.store || ' · ' || x.views || ' view(s)', 'href', '/reports/unmet-demand') order by x.views desc) filter (where x.rn <= 5), '[]')
      from (select p.name, st.name as store, count(*) as views, row_number() over (order by count(*) desc) as rn
              from public.analytics_events e join public.products p on p.id = e.product_id join public.stores st on st.id = e.store_id
              join public.inventory i on i.store_id = e.store_id and i.product_id = e.product_id
             where e.event = 'product_view' and e.created_at >= core.ist_day_start() and i.quantity - i.reserved <= 0
               and p_only is null  -- not about orders: none with p_only (so too expiring batches and purchase orders)
             group by p.name, st.name) x
    union all
    select 'expiring', 'Batches expiring within 2 days', count(*),
           coalesce(jsonb_agg(jsonb_build_object('label', p.name || ' · ' || b.quantity_left || ' left · ' || to_char(b.expiry_date, 'DD Mon'), 'href', '/stock/batches') order by b.expiry_date) filter (where true), '[]')
      from public.stock_batches b join public.products p on p.id = b.product_id
     where b.status = 'active' and b.quantity_left > 0 and b.expiry_date <= core.ist_today() + 2 and p_only is null
    union all
    select 'cant_find', 'Items pickers could not find', count(distinct (f.store_id, f.product_id)),
           coalesce(jsonb_agg(distinct jsonb_build_object('label', p.name, 'href', '/stock/checks')) filter (where true), '[]')
      from public.pick_failures f join public.products p on p.id = f.product_id
     where f.resolved_at is null and public.report_order_passes(f.order_id, p_exclude, p_only)
    union all
    select 'po_overdue', 'Purchase orders overdue', count(*),
           coalesce(jsonb_agg(jsonb_build_object('label', po.po_number || ' · ' || s.name || ' · expected ' || to_char(po.expected_at, 'DD Mon'), 'href', '/buying/orders') order by po.expected_at) filter (where true), '[]')
      from public.purchase_orders po join public.suppliers s on s.id = po.supplier_id
     where po.status in ('sent', 'partly_received') and po.expected_at < core.ist_today() and p_only is null
    union all
    select 'approvals', 'Waiting for an admin''s approval',
           (select count(*) from public.support_approvals a
             where a.status = 'pending'
               and public.report_order_passes((select t.order_id from public.support_tickets t where t.id = a.ticket_id), p_exclude, p_only)),
           jsonb_build_array(jsonb_build_object('label', 'Refunds, failed deliveries, missing items, stock left', 'href', '/support/approvals'))
    union all
    select 'tickets_overdue', 'Support tickets past their first-response time', count(*),
           coalesce(jsonb_agg(jsonb_build_object('label', t.ticket_number, 'href', '/support/' || t.id) order by t.first_response_due) filter (where true), '[]')
      from public.support_tickets t
     where t.status = 'new' and t.first_response_at is null and t.first_response_due < now()
       and public.report_order_passes(t.order_id, p_exclude, p_only)
    union all
    select 'unpaid', 'Orders waiting for online payment over 15 minutes', count(*),
           coalesce(jsonb_agg(jsonb_build_object('label', '#' || o.order_number, 'href', '/orders/' || o.id)) filter (where true), '[]')
      from public.orders o
     where o.status = 'pending_payment' and o.created_at < now() - interval '15 minutes'
       and public.report_order_passes(o.id, p_exclude, p_only)
  loop
    if r.n > 0 then
      v := v || jsonb_build_object('kind', r.kind, 'title', r.title, 'count', r.n,
                                   'examples', (select coalesce(jsonb_agg(e), '[]'::jsonb) from (select e from jsonb_array_elements(r.ex) e limit 5) z));
    end if;
  end loop;

  -- Orders sent with less freshness than promised (last 24 hours).
  select count(*) as n,
         coalesce(jsonb_agg(jsonb_build_object('label', coalesce('#' || f.reference || ' · ', '') || p.name || ' · expires ' || to_char(f.expiry_date, 'DD Mon')
                                                 || ' (promise ' || f.promised_days || ' d)',
                                               'href', coalesce('/orders/' || o.id, '/stock/batches')) order by f.created_at desc) filter (where f.rn <= 5), '[]') as ex
    into r
    from (select fb.*, row_number() over (order by fb.created_at desc) as rn from public.freshness_breaches fb
           where fb.created_at > now() - interval '24 hours'
             and public.report_order_passes((select x.id from public.orders x where x.order_number = fb.reference), p_exclude, p_only)) f
    join public.products p on p.id = f.product_id
    left join public.orders o on o.order_number = f.reference;
  if r.n > 0 then
    v := v || jsonb_build_array(jsonb_build_object('kind', 'freshness', 'title', 'Sent with less freshness than promised', 'count', r.n, 'examples', r.ex));
  end if;
  return jsonb_build_object('at', now(), 'items', v);
end;
$$;


-- The assistants' figures (read-only tools the AI assistants call): the same India days as the reports.
-- public.ai_admin_period_figures: latest was 0055_admin_assistant.sql.
create or replace function public.ai_admin_period_figures(p_from date, p_to date, p_store_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_from timestamptz := core.ist_day_start(p_from);
  v_to timestamptz := core.ist_day_start(p_to + 1);
begin
  perform public.ai_admin_require_admin();
  return (
    with o as (
      select o.status, o.total from public.orders o
       where o.created_at >= v_from and o.created_at < v_to and o.status <> 'pending_payment' and (p_store_id is null or o.store_id = p_store_id)
    ), lost as (
      select -m.quantity as units, -m.quantity * coalesce(c.last_unit_cost, 0) as value
        from public.stock_movements m left join public.inventory_costs c on c.store_id = m.store_id and c.product_id = m.product_id
       where m.kind in ('damage', 'stock_lost', 'delivery_lost') and m.created_at >= v_from and m.created_at < v_to and (p_store_id is null or m.store_id = p_store_id)
    )
    select jsonb_build_object(
      'from', p_from, 'to', p_to,
      'orders', (select count(*) from o where status not in ('cancelled', 'refunded')),
      'delivered', (select count(*) from o where status = 'delivered'),
      'cancelled', (select count(*) from o where status in ('cancelled', 'refunded')),
      'sales', (select coalesce(sum(total), 0) from o where status not in ('cancelled', 'refunded')),
      'failed_deliveries', (select count(*) from public.failed_deliveries f where f.failed_at >= v_from and f.failed_at < v_to and (p_store_id is null or f.store_id = p_store_id)),
      'tickets_opened', (select count(*) from public.support_tickets t where t.created_at >= v_from and t.created_at < v_to),
      'lost_units', (select coalesce(sum(units), 0) from lost),
      'lost_value', (select coalesce(sum(value), 0) from lost),
      'stock_outs', (select count(*) from public.stock_outages so where so.started_at >= v_from and so.started_at < v_to and (p_store_id is null or so.store_id = p_store_id)),
      'ratings', (select count(*) from public.order_ratings r where r.created_at >= v_from and r.created_at < v_to),
      'rating_average', (select round(avg(r.rating), 2) from public.order_ratings r where r.created_at >= v_from and r.created_at < v_to)));
end;
$$;

-- public.ai_admin_sales: latest was 0055_admin_assistant.sql.
create or replace function public.ai_admin_sales(p_from date, p_to date, p_store_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_ids uuid[] := public.ai_admin_scope(p_store_id);
begin
  return (
    with o as (
      select o.store_id, o.status, o.total from public.orders o
       where o.store_id = any (v_ids) and o.created_at >= core.ist_day_start(p_from) and o.created_at < core.ist_day_start(p_to + 1)
         and o.status <> 'pending_payment'
    ), per as (
      select s.id, s.code, s.name,
             count(o.store_id) filter (where o.status not in ('cancelled', 'refunded')) as orders,
             count(o.store_id) filter (where o.status = 'delivered') as delivered,
             count(o.store_id) filter (where o.status in ('cancelled', 'refunded')) as cancelled,
             coalesce(sum(o.total) filter (where o.status not in ('cancelled', 'refunded')), 0) as sales
        from public.stores s left join o on o.store_id = s.id
       where s.id = any (v_ids)
       group by s.id, s.code, s.name
    )
    select jsonb_build_object(
      'from', p_from, 'to', p_to,
      'stores', coalesce((select jsonb_agg(jsonb_build_object('store_id', id, 'code', code, 'name', name, 'orders', orders, 'delivered', delivered,
                                                              'cancelled', cancelled, 'sales', sales,
                                                              'avg_order', case when orders > 0 then round(sales::numeric / orders) end) order by sales desc, code)
                            from per where orders > 0 or cancelled > 0), '[]'::jsonb),
      'totals', (select jsonb_build_object('orders', coalesce(sum(orders), 0), 'delivered', coalesce(sum(delivered), 0), 'cancelled', coalesce(sum(cancelled), 0),
                                           'sales', coalesce(sum(sales), 0),
                                           'avg_order', case when sum(orders) > 0 then round(sum(sales)::numeric / sum(orders)) end) from per)));
end;
$$;

-- public.ai_admin_item_margins: latest was 0055_admin_assistant.sql.
create or replace function public.ai_admin_item_margins(p_from date, p_to date, p_store_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.ai_admin_require_admin();
  return coalesce((
    select jsonb_agg(jsonb_build_object('product_id', x.product_id, 'name', p.name, 'units', x.units, 'sales', x.sales, 'cost', x.cost,
                                        'margin', x.sales - x.cost, 'avg_price', round(x.sales::numeric / nullif(x.units, 0)),
                                        'avg_cost', round(x.cost::numeric / nullif(x.units, 0))) order by x.sales desc)
      from (select i.product_id, sum(i.quantity)::int as units, sum(i.line_total)::bigint as sales, sum(c.unit_cost * i.quantity)::bigint as cost
              from public.orders o join public.order_items i on i.order_id = o.id join public.order_item_costs c on c.order_item_id = i.id
             where o.status = 'delivered' and o.delivered_at >= core.ist_day_start(p_from) and o.delivered_at < core.ist_day_start(p_to + 1)
               and (p_store_id is null or o.store_id = p_store_id) and i.quantity > 0
             group by i.product_id order by sum(i.line_total) desc limit 200) x
      join public.products p on p.id = x.product_id), '[]'::jsonb);
end;
$$;

-- public.ai_admin_rider_performance: latest was 0055_admin_assistant.sql.
create or replace function public.ai_admin_rider_performance(p_from date, p_to date, p_store_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_ids uuid[] := public.ai_admin_scope(p_store_id);
begin
  return (
    with o as (
      select o.rider_id, o.status, o.created_at, o.delivered_at, o.promised_at from public.orders o
       where o.store_id = any (v_ids) and o.rider_id is not null and o.created_at >= core.ist_day_start(p_from) and o.created_at < core.ist_day_start(p_to + 1)
    ), f as (
      select f.rider_id, count(*) as n from public.failed_deliveries f
       where f.store_id = any (v_ids) and f.rider_id is not null and f.failed_at >= core.ist_day_start(p_from) and f.failed_at < core.ist_day_start(p_to + 1)
       group by f.rider_id
    ), x as (
      select o.rider_id, count(*) filter (where o.status = 'delivered') as delivered,
             count(*) filter (where o.status = 'delivered' and o.promised_at is not null and o.delivered_at <= o.promised_at) as on_time,
             round(avg(extract(epoch from o.delivered_at - o.created_at) / 60) filter (where o.status = 'delivered' and o.delivered_at is not null)) as avg_minutes
        from o group by o.rider_id
    ), r as (
      select coalesce(x.rider_id, f.rider_id) as rider_id, coalesce(x.delivered, 0) as delivered, coalesce(x.on_time, 0) as on_time, x.avg_minutes, coalesce(f.n, 0) as failed
        from x full join f on f.rider_id = x.rider_id
    )
    select jsonb_build_object(
      'from', p_from, 'to', p_to,
      'riders', coalesce((select jsonb_agg(jsonb_build_object('rider_id', r.rider_id, 'name', coalesce(nullif(trim(pr.full_name), ''), 'Rider ' || right(r.rider_id::text, 4)),
                                                              'delivered', r.delivered, 'on_time', r.on_time, 'avg_minutes', r.avg_minutes, 'failed', r.failed)
                                           order by r.delivered desc, r.failed)
                            from r left join public.profiles pr on pr.id = r.rider_id), '[]'::jsonb),
      'totals', (select jsonb_build_object('riders', count(*), 'delivered', coalesce(sum(delivered), 0), 'on_time', coalesce(sum(on_time), 0), 'failed', coalesce(sum(failed), 0)) from r)));
end;
$$;

-- public.ai_admin_stock_lost: latest was 0055_admin_assistant.sql.
create or replace function public.ai_admin_stock_lost(p_from date, p_to date, p_store_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.ai_admin_require_admin();
  return (
    with l as (
      select m.store_id, m.product_id, m.kind, -m.quantity as units, -m.quantity * coalesce(c.last_unit_cost, 0) as value,
             extract(isodow from m.created_at at time zone 'Asia/Kolkata')::int as dow
        from public.stock_movements m left join public.inventory_costs c on c.store_id = m.store_id and c.product_id = m.product_id
       where m.kind in ('damage', 'stock_lost', 'delivery_lost') and m.created_at >= core.ist_day_start(p_from) and m.created_at < core.ist_day_start(p_to + 1)
         and (p_store_id is null or m.store_id = p_store_id)
    )
    select jsonb_build_object(
      'from', p_from, 'to', p_to,
      'totals', (select jsonb_build_object('lines', count(*), 'units', coalesce(sum(units), 0), 'value', coalesce(sum(value), 0)) from l),
      'stores', coalesce((select jsonb_agg(jsonb_build_object('code', s.code, 'name', s.name, 'kind', x.kind, 'lines', x.n, 'units', x.u, 'value', x.v) order by x.v desc, s.code)
                            from (select store_id, kind, count(*) as n, sum(units) as u, sum(value) as v from l group by store_id, kind) x
                            join public.stores s on s.id = x.store_id), '[]'::jsonb),
      'by_weekday', coalesce((select jsonb_agg(jsonb_build_object('weekday', dow, 'units', u, 'value', v) order by dow)
                                from (select dow, sum(units) as u, sum(value) as v from l group by dow) x), '[]'::jsonb),
      'items', coalesce((select jsonb_agg(jsonb_build_object('name', p.name, 'store_code', s.code, 'units', x.u, 'value', x.v) order by x.v desc, x.u desc)
                           from (select store_id, product_id, sum(units) as u, sum(value) as v from l group by store_id, product_id order by sum(value) desc, sum(units) desc limit 10) x
                           join public.products p on p.id = x.product_id join public.stores s on s.id = x.store_id), '[]'::jsonb)));
end;
$$;

-- public.ai_admin_ratings: latest was 0055_admin_assistant.sql.
create or replace function public.ai_admin_ratings(p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.ai_admin_require_support();
  return (
    with r as (
      select r.rating, r.note, r.created_at, o.store_id from public.order_ratings r join public.orders o on o.id = r.order_id
       where r.created_at >= core.ist_day_start(p_from) and r.created_at < core.ist_day_start(p_to + 1)
    )
    select jsonb_build_object(
      'from', p_from, 'to', p_to,
      'ratings', (select count(*) from r),
      'average', (select round(avg(rating), 2) from r),
      'low', (select count(*) from r where rating <= 2),
      'by_rating', coalesce((select jsonb_agg(jsonb_build_object('rating', rating, 'ratings', n) order by rating desc)
                               from (select rating, count(*) as n from r group by rating) x), '[]'::jsonb),
      'stores', coalesce((select jsonb_agg(jsonb_build_object('code', s.code, 'name', s.name, 'ratings', x.n, 'average', x.a) order by x.n desc)
                            from (select store_id, count(*) as n, round(avg(rating), 2) as a from r group by store_id) x join public.stores s on s.id = x.store_id), '[]'::jsonb),
      'notes', coalesce((select jsonb_agg(jsonb_build_object('n', n, 'rating', rating, 'text', text) order by n)
                           from (select row_number() over (order by created_at desc) as n, rating, left(public.ai_redact(note), 160) as text
                                   from r where note is not null order by created_at desc limit 40) x), '[]'::jsonb)));
end;
$$;

-- public.ai_admin_tickets: latest was 0055_admin_assistant.sql.
create or replace function public.ai_admin_tickets(p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.ai_admin_require_support();
  return (
    with t as (
      select * from public.support_tickets where created_at >= core.ist_day_start(p_from) and created_at < core.ist_day_start(p_to + 1)
    ), first_msg as (
      select distinct on (m.ticket_id) m.ticket_id, m.body from public.support_messages m join t on t.id = m.ticket_id
       where m.author_kind = 'customer' and not m.internal order by m.ticket_id, m.created_at
    )
    select jsonb_build_object(
      'from', p_from, 'to', p_to,
      'opened', (select count(*) from t),
      'resolved', (select count(*) from public.support_tickets where resolved_at >= core.ist_day_start(p_from) and resolved_at < core.ist_day_start(p_to + 1)),
      'open_now', (select count(*) from public.support_tickets where status not in ('resolved', 'closed')),
      'overdue_now', (select count(*) from public.support_tickets where status not in ('resolved', 'closed') and first_response_at is null and first_response_due < now()),
      'waiting_approval_now', (select count(*) from public.support_tickets where status = 'waiting_approval'),
      'avg_first_response_minutes', (select round(avg(extract(epoch from first_response_at - created_at) / 60)) from t where first_response_at is not null),
      'by_category', coalesce((select jsonb_agg(jsonb_build_object('category', category, 'tickets', n) order by n desc, category)
                                 from (select category, count(*) as n from t group by category) x), '[]'::jsonb),
      'by_status', coalesce((select jsonb_agg(jsonb_build_object('status', status, 'tickets', n) order by n desc, status)
                               from (select status, count(*) as n from t group by status) x), '[]'::jsonb),
      'by_priority', coalesce((select jsonb_agg(jsonb_build_object('priority', priority, 'tickets', n) order by n desc, priority)
                                 from (select priority, count(*) as n from t group by priority) x), '[]'::jsonb),
      'by_day', coalesce((select jsonb_agg(jsonb_build_object('day', d, 'tickets', n) order by d)
                            from (select (created_at at time zone 'Asia/Kolkata')::date as d, count(*) as n from t group by 1) x), '[]'::jsonb),
      'snippets', coalesce((select jsonb_agg(jsonb_build_object('n', n, 'category', category, 'text', text) order by n)
                              from (select row_number() over (order by t.created_at desc) as n, t.category, left(public.ai_redact(f.body), 160) as text
                                      from t join first_msg f on f.ticket_id = t.id
                                     order by t.created_at desc limit 40) x), '[]'::jsonb)));
end;
$$;

-- public.ai_admin_register_explain: latest was 0055_admin_assistant.sql.
create or replace function public.ai_admin_register_explain(p_store_id uuid, p_product text, p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_q text := lower(trim(coalesce(p_product, '')));
  v_matches jsonb;
  v_product uuid;
begin
  perform public.ai_admin_require_support();
  if p_store_id is null or v_q = '' or p_from is null or p_to is null or p_from > p_to then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  -- Items held or recorded at the location whose code or name fits.
  select coalesce(jsonb_agg(jsonb_build_object('product_id', id, 'name', name, 'item_code', item_code, 'unit_label', unit_label) order by exact desc, name), '[]'::jsonb)
    into v_matches
    from (select p.id, p.name, p.item_code, p.unit_label, (lower(p.item_code) = v_q or lower(p.name) = v_q) as exact
            from public.products p
           where (lower(p.item_code) = v_q or p.name ilike '%' || v_q || '%')
             and (exists (select 1 from public.inventory i where i.store_id = p_store_id and i.product_id = p.id)
                  or exists (select 1 from public.stock_movements m where m.store_id = p_store_id and m.product_id = p.id))
           order by 5 desc, p.name limit 5) x;
  if jsonb_array_length(v_matches) = 1 or (jsonb_array_length(v_matches) > 1 and exists (
       select 1 from public.products p where p.id = (v_matches->0->>'product_id')::uuid and (lower(p.item_code) = v_q or lower(p.name) = v_q))) then
    v_product := (v_matches->0->>'product_id')::uuid;
  end if;
  if v_product is null then
    return jsonb_build_object('product', null, 'candidates', v_matches);
  end if;
  return (
    with m as (
      select m.*, sum(m.quantity) over (order by m.created_at, m.id) as adds_up_to
        from public.stock_movements m
       where m.store_id = p_store_id and m.product_id = v_product and m.created_at < core.ist_day_start(p_to + 1)
    )
    select jsonb_build_object(
      'product', v_matches->0, 'candidates', v_matches, 'from', p_from, 'to', p_to,
      'store', (select jsonb_build_object('id', s.id, 'code', s.code, 'name', s.name) from public.stores s where s.id = p_store_id),
      'net', (select jsonb_build_object('opening', n.opening, 'inward', n.inward, 'outward', n.outward, 'closing', n.closing, 'held', n.held, 'matches', n.matches)
                from public.report_stock_net_core(p_from, p_to, p_store_id, v_product, null, null) n limit 1),
      'held_now', (select quantity from public.inventory where store_id = p_store_id and product_id = v_product),
      'lines_total', (select coalesce(sum(quantity), 0) from m),
      'first_break', (select jsonb_build_object('at', m.created_at, 'kind', m.kind, 'quantity', m.quantity, 'recorded_after', m.quantity_after,
                                                'lines_add_up_to', m.adds_up_to, 'reference', m.reference)
                        from m where m.adds_up_to <> m.quantity_after order by m.created_at, m.id limit 1),
      'by_kind', coalesce((select jsonb_agg(jsonb_build_object('kind', kind, 'lines', n, 'quantity', q) order by kind)
                             from (select kind, count(*) as n, sum(quantity)::int as q from m where m.created_at >= core.ist_day_start(p_from) group by kind) x), '[]'::jsonb),
      'lines', coalesce((select jsonb_agg(jsonb_build_object('at', created_at, 'kind', kind, 'quantity', quantity, 'recorded_after', quantity_after,
                                                             'lines_add_up_to', adds_up_to, 'reference', reference) order by created_at, id)
                           from (select * from m where m.created_at >= core.ist_day_start(p_from) order by created_at desc, id desc limit 30) y), '[]'::jsonb)));
end;
$$;

-- public.ai_admin_register_mismatches: latest was 0055_admin_assistant.sql.
create or replace function public.ai_admin_register_mismatches(p_store_id uuid default null, p_limit integer default 50)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.ai_admin_require_support();
  return coalesce((
    select jsonb_agg(jsonb_build_object('store_id', n.store_id, 'store_code', n.store_code, 'product_id', n.product_id, 'item_code', n.item_code,
                                        'name', n.product_name, 'unit_label', n.unit_label, 'register', n.closing, 'held', n.held,
                                        'difference', n.held - n.closing) order by n.store_code, n.product_name)
      from (select * from public.report_stock_net_core(core.ist_today() - 30, core.ist_today(), p_store_id, null, null, null) x
             where not x.matches order by x.store_code, x.product_name limit greatest(1, least(coalesce(p_limit, 50), 200))) n), '[]'::jsonb);
end;
$$;

-- public.ai_admin_expiring: latest was 0055_admin_assistant.sql.
create or replace function public.ai_admin_expiring(p_store_id uuid default null, p_days integer default 7)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.ai_admin_require_admin();
  return coalesce((
    select jsonb_agg(x order by x->>'expiry_date', x->>'store_code', x->>'name')
      from (select jsonb_build_object(
                     'batch_id', b.id, 'store_id', s.id, 'store_code', s.code, 'product_id', p.id, 'name', p.name, 'unit_label', p.unit_label,
                     'batch_code', b.batch_code, 'expiry_date', b.expiry_date, 'days_left', b.expiry_date - core.ist_today(), 'quantity_left', b.quantity_left,
                     'unit_cost', coalesce(b.unit_cost, c.last_unit_cost), 'mrp', p.mrp, 'ration_price', p.price,
                     'price', coalesce(i.price_override, p.price), 'own_price', i.price_override is not null,
                     'available', coalesce(i.quantity - i.reserved, 0),
                     'sold_28d', coalesce((select -sum(m.quantity) from public.stock_movements m
                                            where m.store_id = b.store_id and m.product_id = b.product_id and m.kind in ('sale', 'return')
                                              and m.created_at >= now() - interval '28 days'), 0)) as x
              from public.stock_batches b
              join public.stores s on s.id = b.store_id
              join public.products p on p.id = b.product_id
              left join public.inventory i on i.store_id = b.store_id and i.product_id = b.product_id
              left join public.inventory_costs c on c.store_id = b.store_id and c.product_id = b.product_id
             where b.quantity_left > 0 and b.status = 'active' and b.expiry_date is not null
               and b.expiry_date <= core.ist_today() + greatest(0, least(coalesce(p_days, 7), 90))
               and s.kind in ('dark_store', 'godown') and (p_store_id is null or b.store_id = p_store_id)
             order by b.expiry_date, s.code, p.name
             limit 100) y), '[]'::jsonb);
end;
$$;

-- public.ai_admin_supplier_facts: latest was 0055_admin_assistant.sql.
create or replace function public.ai_admin_supplier_facts(p_query text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_q text := lower(trim(coalesce(p_query, '')));
begin
  perform public.ai_admin_require_admin();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'supplier_id', s.id, 'name', s.name, 'lead_time_days', s.lead_time_days, 'payment_terms_days', s.payment_terms_days,
             'min_order_value', s.min_order_value, 'is_active', s.is_active,
             'open_orders', coalesce((select jsonb_agg(jsonb_build_object('purchase_order_id', po.id, 'po_number', po.po_number, 'status', po.status,
                                                                          'expected_at', po.expected_at, 'overdue', po.expected_at < core.ist_today(),
                                                                          'lines', (select count(*) from public.purchase_order_lines l where l.purchase_order_id = po.id))
                                                       order by po.created_at desc)
                                        from public.purchase_orders po where po.supplier_id = s.id and po.status in ('draft', 'sent', 'partly_received')), '[]'::jsonb),
             'deliveries_90d', (select count(*) from public.purchase_receipts r join public.purchase_orders po on po.id = r.purchase_order_id
                                 where po.supplier_id = s.id and r.received_at >= now() - interval '90 days'),
             'late_90d', (select count(*) from public.purchase_receipts r join public.purchase_orders po on po.id = r.purchase_order_id
                           where po.supplier_id = s.id and r.received_at >= now() - interval '90 days' and coalesce(r.days_late, 0) > 0),
             'claims_open', (select count(*) from public.supplier_claims c where c.supplier_id = s.id and c.status in ('open', 'claimed')),
             'claims_open_amount', (select coalesce(sum(c.amount), 0) from public.supplier_claims c where c.supplier_id = s.id and c.status in ('open', 'claimed')),
             'products', coalesce((select jsonb_agg(jsonb_build_object('product_id', sp.product_id, 'supplier_code', sp.supplier_code, 'name', p.name,
                                                                       'item_code', p.item_code, 'unit_label', p.unit_label, 'case_size', sp.case_size,
                                                                       'min_order_qty', sp.min_order_qty, 'last_price', sp.last_price, 'is_preferred', sp.is_preferred)
                                                    order by p.name)
                                     from (select * from public.supplier_products where supplier_id = s.id limit 300) sp join public.products p on p.id = sp.product_id), '[]'::jsonb))
           order by x.exact desc, s.name)
      from (select s.id, lower(s.name) = v_q as exact from public.suppliers s
             where v_q = '' or s.name ilike '%' || v_q || '%' order by 2 desc, s.is_active desc, s.name limit 3) x
      join public.suppliers s on s.id = x.id), '[]'::jsonb);
end;
$$;


-- Market prices of the last 30 India days.
-- public.admin_market_prices: latest was 0078_market_prices.sql.
create or replace function public.admin_market_prices(p_area text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('commodity', m.commodity, 'label', c.label, 'source', m.source, 'place', m.place, 'price_date', m.price_date,
                                        'price', m.price, 'min_price', m.min_price, 'max_price', m.max_price, 'per', m.per, 'source_url', m.source_url,
                                        'fetched_at', m.fetched_at) order by c.label, m.source, m.place)
      from (select distinct on (commodity, source, place) * from public.market_prices
             where price_area = p_area and price_date >= core.ist_today() - 30 order by commodity, source, place, price_date desc) m
      join public.market_commodities c on c.key = m.commodity), '[]'::jsonb);
end;
$$;


-- Buying: the expected date and the days late of a purchase order count India days.
-- public.admin_save_purchase_order: latest was 0037_buying_stock.sql.
create or replace function public.admin_save_purchase_order(p_id uuid, p_supplier_id uuid, p_store_id uuid, p_lines jsonb, p_expected_at date default null, p_notes text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := p_id;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if (select kind from public.stores where id = p_store_id) not in ('dark_store', 'godown') then
    raise exception 'NOT_A_RATION_LOCATION' using errcode = 'P0001';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0
     or exists (select 1 from jsonb_array_elements(p_lines) e where coalesce((e->>'quantity')::int, 0) <= 0) then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if v_id is null then
    insert into public.purchase_orders (supplier_id, store_id, expected_at, notes, created_by)
    values (p_supplier_id, p_store_id,
            coalesce(p_expected_at, core.ist_today() + (select lead_time_days from public.suppliers where id = p_supplier_id)),
            nullif(trim(p_notes), ''), auth.uid())
    returning id into v_id;
  else
    update public.purchase_orders set supplier_id = p_supplier_id, store_id = p_store_id, expected_at = coalesce(p_expected_at, expected_at), notes = nullif(trim(p_notes), '')
     where id = v_id and status = 'draft';
    if not found then
      raise exception 'INVALID_TRANSITION' using errcode = 'P0001';  -- only drafts change
    end if;
    delete from public.purchase_order_lines where purchase_order_id = v_id;
  end if;
  insert into public.purchase_order_lines (purchase_order_id, product_id, quantity_ordered, unit_price)
  select v_id, x.product_id, x.qty,
         coalesce(x.price, (select sp.last_price from public.supplier_products sp where sp.supplier_id = p_supplier_id and sp.product_id = x.product_id))
    from (select (e->>'product_id')::uuid as product_id, sum((e->>'quantity')::int)::int as qty, max(nullif(e->>'unit_price', '')::bigint) as price
            from jsonb_array_elements(p_lines) e group by 1) x;
  return v_id;
end;
$$;

-- public.admin_receive_purchase_order: latest was 0088_store_ops.sql.
create or replace function public.admin_receive_purchase_order(p_id uuid, p_lines jsonb, p_bill_reference text default null, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v public.purchase_orders%rowtype;
  l record;
  v_line public.purchase_order_lines%rowtype;
  v_price bigint;
  v_last bigint;
  v_alerts jsonb := '[]'::jsonb;
  v_claimed integer := 0;
  v_ref text;
  v_lines jsonb := '[]'::jsonb;
  v_movement uuid;
  v_influx jsonb := '[]'::jsonb;
  v_cold text;
  v_warm boolean;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into v from public.purchase_orders where id = p_id for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if v.status not in ('sent', 'partly_received') then
    raise exception 'INVALID_TRANSITION' using errcode = 'P0001';
  end if;
  v_ref := v.po_number || coalesce(' · bill ' || nullif(trim(p_bill_reference), ''), '');
  for l in
    select e as raw, (e->>'line_id')::uuid as line_id, coalesce((e->>'received')::int, 0) as received, coalesce((e->>'rejected')::int, 0) as rejected,
           nullif(e->>'unit_price', '')::bigint as unit_price, nullif(trim(e->>'batch_code'), '') as batch_code, nullif(e->>'expiry', '')::date as expiry,
           (e->>'arrived_cold')::boolean as arrived_cold
      from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) e
  loop
    select * into v_line from public.purchase_order_lines where id = l.line_id and purchase_order_id = p_id for update;
    if not found or l.received < 0 or l.rejected < 0 then
      raise exception 'BAD_REQUEST' using errcode = 'P0001';
    end if;
    -- Cold chain (0088): a cold item's delivery says whether it arrived cold; refused stock does not
    -- enter (it is rejected, with a claim on the supplier).
    v_warm := false;
    v_cold := (select cold_chain from public.products where id = v_line.product_id);
    if v_cold is not null and l.received > 0 then
      if l.arrived_cold is null then
        raise exception 'ARRIVED_COLD_ASK:%', (select name from public.products where id = v_line.product_id) using errcode = 'P0001';
      end if;
      insert into public.cold_intake_checks (store_id, product_id, quantity, arrived_cold, source, reference, checked_by)
      values (v.store_id, v_line.product_id, l.received, l.arrived_cold, 'purchase_order', v.po_number, auth.uid());
      if not l.arrived_cold then
        v_warm := true;
        l.rejected := l.rejected + l.received;
        l.received := 0;
        l.raw := l.raw || jsonb_build_object('received', 0, 'rejected', l.rejected, 'refused_warm', true);
      end if;
    end if;
    v_movement := null;
    if l.received = 0 and l.rejected = 0 then
      v_lines := v_lines || l.raw;
      continue;
    end if;
    v_price := coalesce(l.unit_price, v_line.unit_price);
    if l.received > 0 then
      perform set_config('ration.batch_code', coalesce(l.batch_code, ''), true);
      perform set_config('ration.batch_expiry', coalesce(l.expiry::text, ''), true);
      perform public.apply_stock_change(v.store_id, v_line.product_id, l.received, 'intake', v_ref, 'Purchase order received', v_price, true);
      perform set_config('ration.batch_code', '', true);
      perform set_config('ration.batch_expiry', '', true);
      select id into v_movement from public.stock_movements
       where store_id = v.store_id and product_id = v_line.product_id and kind = 'intake' and reference = v_ref
       order by created_at desc limit 1;
      v_influx := v_influx || jsonb_build_object('product_id', v_line.product_id, 'influx_id', (select influx_id from public.stock_movements where id = v_movement));
    end if;
    v_lines := v_lines || (l.raw || jsonb_strip_nulls(jsonb_build_object('movement_id', v_movement)));
    update public.purchase_order_lines
       set quantity_received = quantity_received + l.received, quantity_rejected = quantity_rejected + l.rejected, unit_price = coalesce(v_price, unit_price)
     where id = v_line.id;
    -- The supplier's price: remember it, and flag a move of more than 5 %.
    if v_price is not null then
      select last_price into v_last from public.supplier_products where supplier_id = v.supplier_id and product_id = v_line.product_id;
      insert into public.supplier_products (supplier_id, product_id, last_price, price_updated_at)
      values (v.supplier_id, v_line.product_id, v_price, now())
      on conflict (supplier_id, product_id) do update set last_price = excluded.last_price, price_updated_at = excluded.price_updated_at;
      if v_last is distinct from v_price then
        insert into public.supplier_price_history (supplier_id, product_id, unit_price, previous_price, purchase_order_id)
        values (v.supplier_id, v_line.product_id, v_price, v_last, p_id);
        if v_last is not null and abs(v_price - v_last) * 100 > v_last * 5 then
          v_alerts := v_alerts || jsonb_build_object('product_id', v_line.product_id, 'from', v_last, 'to', v_price);
        end if;
      end if;
    end if;
    if l.rejected > 0 then
      insert into public.supplier_claims (supplier_id, store_id, purchase_order_id, product_id, reason, quantity, amount, notes, created_by)
      values (v.supplier_id, v.store_id, p_id, v_line.product_id, 'rejected_delivery', l.rejected, coalesce(v_price, 0) * l.rejected,
              'Rejected at delivery of ' || v.po_number || case when v_warm then ' (arrived warm: cold chain)' else '' end, auth.uid());
      v_claimed := v_claimed + 1;
    end if;
  end loop;

  insert into public.purchase_receipts (purchase_order_id, received_by, bill_reference, days_late, lines, note)
  values (p_id, auth.uid(), nullif(trim(p_bill_reference), ''), case when v.expected_at is not null then core.ist_today() - v.expected_at end,
          v_lines, nullif(trim(p_note), ''));
  update public.purchase_orders
     set status = case when not exists (select 1 from public.purchase_order_lines where purchase_order_id = p_id and quantity_received + quantity_rejected < quantity_ordered)
                       then 'received' else 'partly_received' end,
         closed_at = case when not exists (select 1 from public.purchase_order_lines where purchase_order_id = p_id and quantity_received + quantity_rejected < quantity_ordered)
                          then now() end
   where id = p_id;
  return jsonb_build_object('status', (select status from public.purchase_orders where id = p_id), 'price_alerts', v_alerts, 'claims', v_claimed, 'influx', v_influx);
end;
$$;


-- Customer suggestions: "last time N days ago" and "every month" count India days and months.
-- public.basket_suggestions: latest was 0041_usp.sql.
create or replace function public.basket_suggestions(p_store_id uuid, p_product_ids uuid[], p_limit integer default 8)
returns table (product_id uuid, kind text, reason text) language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_personal boolean := v_uid is not null and coalesce((select personal_suggestions from public.customer_preferences where user_id = v_uid), true);
  v_cart uuid[] := coalesce(p_product_ids, '{}');
begin
  return query
  with sellable as (
    select i.product_id from public.inventory i join public.products p on p.id = i.product_id
     where i.store_id = p_store_id and p.is_active and p.orderable and public.available(i) > 0 and not (i.product_id = any (v_cart))
  ),
  -- The customer's usual items: bought in 2 or more orders in 120 days; due when it has been about as
  -- long as their usual gap since they last bought it.
  mine as (
    select oi.product_id, count(distinct o.id) as times, max(o.delivered_at) as last_at,
           extract(epoch from max(o.delivered_at) - min(o.delivered_at)) / 86400 / nullif(count(distinct o.id) - 1, 0) as gap_days
      from public.real_delivered_orders(now() - interval '120 days') o join public.order_items oi on oi.order_id = o.id
     where v_personal and o.user_id = v_uid
     group by oi.product_id having count(distinct o.id) >= 2
  ),
  usual as (
    select m.product_id, 'usual'::text as kind,
           case when m.gap_days is not null and m.gap_days >= 1
                then 'You buy this about every ' || round(m.gap_days) || ' days; last time ' || greatest(0, core.ist_today() - (m.last_at at time zone 'Asia/Kolkata')::date) || ' days ago'
                else 'You often buy this' end as reason,
           (2.0 + m.times)::numeric as score
      from mine m join sellable s on s.product_id = m.product_id
     where m.gap_days is null or (now() - m.last_at) >= make_interval(secs => m.gap_days * 86400 * 0.8)
  ),
  -- Often bought together (last 90 days, at least 3 orders) with something in the cart.
  base as (
    select o.id, oi.product_id from public.real_delivered_orders(now() - interval '90 days') o join public.order_items oi on oi.order_id = o.id
  ),
  together as (
    select b2.product_id, 'together'::text as kind, 'Often bought with ' || max(p.name) as reason,
           (count(distinct b1.id)::numeric / greatest(1, (select count(distinct x.id) from base x where x.product_id = any (v_cart)))) as score
      from base b1 join base b2 on b2.id = b1.id and b2.product_id <> b1.product_id
      join public.products p on p.id = b1.product_id
      join sellable s on s.product_id = b2.product_id
     where b1.product_id = any (v_cart)
     group by b2.product_id having count(distinct b1.id) >= 3
  )
  select x.product_id, x.kind, x.reason
    from (select distinct on (u.product_id) u.* from (select * from usual union all select * from together) u order by u.product_id, u.score desc) x
   order by (x.kind = 'usual') desc, x.score desc
   limit least(coalesce(p_limit, 8), 20);
end;
$$;

-- public.ration_plan_suggest: latest was 0041_usp.sql.
create or replace function public.ration_plan_suggest(p_store_id uuid, p_budget bigint, p_people integer)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_left bigint := greatest(coalesce(p_budget, 0), 0);
  v_people integer := least(greatest(coalesce(p_people, 1), 1), 20);
  v_items jsonb := '[]'::jsonb;
  v_out jsonb := '[]'::jsonb;
  v_used uuid[] := '{}';
  st record;
  c record;
  u record;
  v_packs integer;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  for st in select * from public.ration_staples where active order by priority, label loop
    -- Candidates in the staple's category (or its shelves), in stock here: the customer's usual first, then value.
    select x.* into c from (
      select p.id, p.name, p.unit_label, coalesce(i.price_override, p.price) as price, ua.amount,
             (select count(*) from public.real_delivered_orders(now() - interval '180 days') o join public.order_items oi on oi.order_id = o.id
               where o.user_id = v_uid and oi.product_id = p.id) as mine
        from public.products p
        join public.inventory i on i.product_id = p.id and i.store_id = p_store_id
        cross join lateral public.unit_amount(p.unit_label) ua
       where p.is_active and p.orderable and public.available(i) > 0 and ua.base = st.base and ua.amount > 0
         and exists (select 1 from public.categories cat
                      where cat.slug = st.category_slug
                        and (p.category_id = cat.id or exists (select 1 from public.product_categories pc where pc.product_id = p.id and pc.category_id = cat.id)))
         and (st.name_like is null or p.name ilike '%' || st.name_like || '%')
    ) x
    order by (x.mine > 0) desc, x.mine desc, x.price::numeric / x.amount, x.price
    limit 1;
    if not found then
      v_out := v_out || jsonb_build_array(jsonb_build_object('label', st.label, 'why', 'Not in stock here'));
      continue;
    end if;
    v_packs := greatest(1, ceil(st.per_person_month * v_people / c.amount)::int);
    if c.price * v_packs > v_left then
      v_packs := (v_left / c.price)::int;
    end if;
    if v_packs < 1 then
      v_out := v_out || jsonb_build_array(jsonb_build_object('label', st.label, 'why', 'Over the budget'));
      continue;
    end if;
    v_items := v_items || jsonb_build_array(jsonb_build_object('product_id', c.id, 'name', c.name, 'unit', c.unit_label, 'price', c.price, 'quantity', v_packs,
                 'reason', st.label || ' for ' || v_people || case when v_people = 1 then ' person' else ' people' end
                           || case when c.mine > 0 then ' · the one you usually buy' else ' · best value' end));
    v_used := v_used || c.id;
    v_left := v_left - c.price * v_packs;
  end loop;
  -- Other things the customer buys every month.
  for u in
    select p.id, p.name, p.unit_label, coalesce(i.price_override, p.price) as price,
           ceil(sum(oi.quantity)::numeric / greatest(1, count(distinct date_trunc('month', o.delivered_at at time zone 'Asia/Kolkata'))))::int as per_month,
           count(distinct date_trunc('month', o.delivered_at at time zone 'Asia/Kolkata')) as months
      from public.real_delivered_orders(now() - interval '180 days') o
      join public.order_items oi on oi.order_id = o.id
      join public.products p on p.id = oi.product_id
      join public.inventory i on i.product_id = p.id and i.store_id = p_store_id
     where o.user_id = v_uid and p.is_active and p.orderable and public.available(i) > 0 and not (p.id = any (v_used))
     group by p.id, p.name, p.unit_label, i.price_override, p.price
    having count(distinct date_trunc('month', o.delivered_at at time zone 'Asia/Kolkata')) >= 2
     order by months desc, sum(oi.quantity) desc
     limit 20
  loop
    continue when u.price * u.per_month > v_left;
    v_items := v_items || jsonb_build_array(jsonb_build_object('product_id', u.id, 'name', u.name, 'unit', u.unit_label, 'price', u.price, 'quantity', least(u.per_month, 20),
                 'reason', 'You buy this most months'));
    v_left := v_left - u.price * least(u.per_month, 20);
  end loop;
  return jsonb_build_object('items', v_items, 'left_out', v_out, 'total', greatest(coalesce(p_budget, 0), 0) - v_left, 'budget', greatest(coalesce(p_budget, 0), 0));
end;
$$;
