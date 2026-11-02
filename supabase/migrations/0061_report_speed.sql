-- 0061: the reports at scale. Test Set 1 (three years, 300,000 orders, 3.2 million stock lines)
-- showed the margin report and the stock registers taking 11-13 s, past what Console requests may
-- take. Same results, faster:
-- * Margin report: each figure worked out once for all locations (grouped), not once per location;
--   refunds summed per order in one pass.
-- * Stock registers (inward, outward, net): with nothing hidden or taken off (Console 1), the lines
--   before the period are only added up per item (the opening); the period's lines get their
--   names, orders, tickets and batches as before, their balances the opening plus the running sum.
--   With Console 2's lists every line is read as before (hidden lines change every balance after
--   them).
-- * Net register's check against the stock held: the lines' sum and the last balance per item in
--   two passes instead of sorting every item's history into an array.
-- * Indexes: delivered orders by delivery time, refunds by order and payment.

create index if not exists orders_delivered_at_idx on public.orders (delivered_at) where status = 'delivered';
create index if not exists support_refunds_order_idx on public.support_refunds (order_id) where order_id is not null;
create index if not exists support_refunds_refund_idx on public.support_refunds (refund_id) where refund_id is not null;
create index if not exists refunds_payment_idx on public.refunds (payment_id);
create index if not exists stock_movements_kind_time_idx on public.stock_movements (kind, created_at);

create or replace function public.report_admin_margin_report_core(p_from date, p_to date, p_store_id uuid default null,
                                                                   p_exclude uuid[] default null, p_only uuid[] default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_from timestamptz := p_from::timestamptz;
  v_to timestamptz := (p_to + 1)::timestamptz;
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
                    where r.status = 'processed' and not exists (select 1 from public.support_refunds x where x.refund_id = r.id) group by 1) rf on rf.order_id = o.id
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
         and m.created_at < p_from::timestamptz
       group by m.store_id, m.product_id
    ), run as (
      select m.*, m.quantity as shown,
             coalesce(pr.opening, 0) + sum(m.quantity) over (partition by m.store_id, m.product_id order by m.created_at, m.id) as after_shown
        from public.stock_movements m
        left join pre pr on pr.store_id = m.store_id and pr.product_id = m.product_id
       where (p_store_id is null or m.store_id = p_store_id) and (p_product_id is null or m.product_id = p_product_id)
         and m.created_at >= p_from::timestamptz and m.created_at < (p_to + 1)::timestamptz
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
           and m.created_at < (p_to + 1)::timestamptz
      ), run as (
        select m.*, sum(m.shown) over (partition by m.store_id, m.product_id order by m.created_at, m.id) as after_shown
          from m
      )
      select row(r.id, r.created_at, r.store_id, s.code, s.name, r.product_id, p.item_code, p.name, p.unit_label,
                 r.kind, r.shown, r.quantity, r.after_shown::int, r.unit_cost,
                 r.influx_id, r.reference, r.note, o.id, o.order_number, coalesce(r.ticket_id, tr.id), coalesce(t.ticket_number, tr.ticket_number),
                 sup.name, po.po_number, substring(r.reference from ' · bill (.*)$'), src.influx, src.codes,
                 actor.full_name, raiser.full_name, asker.full_name, approver.full_name)::public.stock_register_line,
             r.created_at >= p_from::timestamptz, r.quantity, r.quantity_after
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
               coalesce(sum(m.quantity) filter (where m.created_at < p_from::timestamptz), 0)::int as opening,
               coalesce(sum(m.quantity) filter (where m.created_at >= p_from::timestamptz and m.quantity > 0), 0)::int as inward,
               coalesce(-sum(m.quantity) filter (where m.created_at >= p_from::timestamptz and m.quantity < 0), 0)::int as outward,
               sum(m.quantity)::int as total
          from public.stock_movements m
         where (p_store_id is null or m.store_id = p_store_id) and (p_product_id is null or m.product_id = p_product_id)
           and m.created_at < (p_to + 1)::timestamptz
         group by m.store_id, m.product_id
      ), last as (
        select distinct on (m.store_id, m.product_id) m.store_id, m.product_id, m.quantity_after
          from public.stock_movements m
         where (p_store_id is null or m.store_id = p_store_id) and (p_product_id is null or m.product_id = p_product_id)
           and m.created_at < (p_to + 1)::timestamptz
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
               case when (p_to + 1)::timestamptz > now() then coalesce(i.quantity, 0) else coalesce(r.last_after, 0) end as held_raw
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
                   and m.created_at < (p_to + 1)::timestamptz
                 group by m.store_id, m.product_id) a
          join (select distinct on (m.store_id, m.product_id) m.store_id, m.product_id, m.quantity_after from public.stock_movements m
                 where (p_store_id is null or m.store_id = p_store_id) and (p_product_id is null or m.product_id = p_product_id)
                   and m.created_at < (p_to + 1)::timestamptz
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
               case when (p_to + 1)::timestamptz > now() then coalesce(i.quantity, 0) else coalesce(r.last_after, 0) end as held_raw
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
