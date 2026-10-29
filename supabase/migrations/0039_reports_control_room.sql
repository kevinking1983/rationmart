-- 0039: reports and the control room (no AI). Fixed definitions, admins only. Simulated orders are
-- left out of every figure.
--
-- * admin_margin_report: per location over a period: delivered orders, item sales, fees, tips,
--   discounts, cost of the items sold (from order_item_costs; with how much of it had a cost),
--   gross margin, refunds and credits, and stock written off at cost. Also the items with the most
--   margin and the least.
-- * admin_stock_health: availability now (listed items in stock), hours out of stock in the
--   period, waste by reason at cost, the most-wasted items.
-- * admin_control_room: what needs a person now, by kind, with a count and up to five examples.

-- Metric definitions, one place (used by the reports and later by "ask your data").
create table public.metric_definitions (
  key text primary key,
  name text not null,
  definition text not null
);
alter table public.metric_definitions enable row level security;
create policy "metric_definitions admin read" on public.metric_definitions for select using (public.is_admin());
insert into public.metric_definitions (key, name, definition) values
  ('orders', 'Delivered orders', 'Orders delivered in the period (by delivery time), simulated orders excluded.'),
  ('item_sales', 'Item sales', 'Sum of the delivered orders'' item line totals (prices paid, GST included).'),
  ('fees', 'Fees', 'Delivery and handling fees on delivered orders.'),
  ('discounts', 'Discounts', 'Coupon discounts on delivered orders.'),
  ('cogs', 'Cost of items sold', 'Units sold times the location''s last goods-received cost when each line was ordered (order_item_costs). Lines without a cost are left out; cost coverage shows the share of item sales that had one.'),
  ('gross_margin', 'Gross margin', 'Item sales with a cost, minus their cost (GST not separated).'),
  ('refunds', 'Refunds and credits', 'Support refunds (wallet, original method, manual) plus other processed payment refunds, for orders delivered in the period.'),
  ('write_offs', 'Written off', 'Damage lines in the stock register in the period, valued at the last goods-received cost.'),
  ('availability', 'Availability', 'Share of listed items with units available (stock minus held for orders) right now.'),
  ('hours_out', 'Hours out of stock', 'Time listed items spent out of stock in the period (stock_outages).')
on conflict (key) do update set name = excluded.name, definition = excluded.definition;

create or replace function public.admin_margin_report(p_from date, p_to date, p_store_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_from timestamptz := p_from::timestamptz;
  v_to timestamptz := (p_to + 1)::timestamptz;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return (
    with o as (
      select o.* from public.orders o
       where o.status = 'delivered' and o.delivered_at >= v_from and o.delivered_at < v_to
         and (p_store_id is null or o.store_id = p_store_id)
         and not exists (select 1 from public.simulated_orders s where s.order_id = o.id)
    ), lines as (
      select o.store_id, i.product_id, i.quantity, i.line_total, c.unit_cost
        from o join public.order_items i on i.order_id = o.id
        left join public.order_item_costs c on c.order_item_id = i.id
       where i.quantity > 0
    ), refunds as (
      select o.store_id,
             coalesce((select sum(sr.amount) from public.support_refunds sr where sr.order_id = o.id), 0)
             + coalesce((select sum(r.amount) from public.refunds r join public.payments p on p.id = r.payment_id
                          where p.order_id = o.id and r.status = 'processed'
                            and not exists (select 1 from public.support_refunds sr where sr.refund_id = r.id)), 0) as amount
        from o
    ), writeoffs as (
      select m.store_id, sum(-m.quantity * coalesce(c.last_unit_cost, 0))::bigint as value, sum(-m.quantity)::int as units
        from public.stock_movements m left join public.inventory_costs c on c.store_id = m.store_id and c.product_id = m.product_id
       where m.kind = 'damage' and m.created_at >= v_from and m.created_at < v_to and (p_store_id is null or m.store_id = p_store_id)
       group by m.store_id
    ), per_store as (
      select s.id as store_id, s.name, s.code, s.kind,
             (select count(*) from o where o.store_id = s.id) as orders,
             (select coalesce(sum(line_total), 0) from lines l where l.store_id = s.id) as item_sales,
             (select coalesce(sum(line_total), 0) from lines l where l.store_id = s.id and l.unit_cost is not null) as costed_sales,
             (select coalesce(sum(unit_cost * quantity), 0) from lines l where l.store_id = s.id and l.unit_cost is not null) as cogs,
             (select coalesce(sum(delivery_fee + handling_fee), 0) from o where o.store_id = s.id) as fees,
             (select coalesce(sum(tip), 0) from o where o.store_id = s.id) as tips,
             (select coalesce(sum(discount), 0) from o where o.store_id = s.id) as discounts,
             (select coalesce(sum(amount), 0) from refunds r where r.store_id = s.id) as refunds,
             coalesce((select value from writeoffs w where w.store_id = s.id), 0) as write_offs
        from public.stores s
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
          'avg_order', case when ps.orders > 0 then round((ps.item_sales + ps.fees - ps.discounts)::numeric / ps.orders) end)
          order by ps.item_sales desc) from per_store ps where ps.orders > 0 or ps.write_offs > 0), '[]'::jsonb),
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

create or replace function public.admin_stock_health(p_days integer default 30, p_store_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_from timestamptz := now() - make_interval(days => greatest(1, least(coalesce(p_days, 30), 365)));
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'availability', coalesce((select jsonb_agg(jsonb_build_object('store_id', s.id, 'name', s.name, 'listed', x.listed, 'in_stock', x.in_stock,
                                                                  'pct', case when x.listed > 0 then round(x.in_stock * 100.0 / x.listed, 1) end) order by s.name)
                                from public.stores s
                                join lateral (select count(*) filter (where i.listed) as listed, count(*) filter (where i.listed and i.quantity - i.reserved > 0) as in_stock
                                                from public.inventory i where i.store_id = s.id) x on true
                               where public.tracks_stock(s.id) and (p_store_id is null or s.id = p_store_id)), '[]'::jsonb),
    'hours_out', coalesce((select jsonb_agg(jsonb_build_object('store', st.name, 'product_id', y.product_id, 'name', p.name, 'item_code', p.item_code, 'hours', y.hours, 'out_now', y.out_now) order by y.hours desc)
                             from (select o.store_id, o.product_id,
                                          round((sum(extract(epoch from (least(coalesce(o.ended_at, now()), now()) - greatest(o.started_at, v_from)))) / 3600.0)::numeric, 1) as hours,
                                          bool_or(o.ended_at is null) as out_now
                                     from public.stock_outages o
                                     join public.inventory i on i.store_id = o.store_id and i.product_id = o.product_id
                                    where coalesce(o.ended_at, now()) > v_from and (p_store_id is null or o.store_id = p_store_id)
                                      -- items that have sold at the location, so never-stocked catalogue items do not crowd the list
                                      and exists (select 1 from public.stock_movements m where m.store_id = o.store_id and m.product_id = o.product_id and m.kind = 'sale')
                                    group by o.store_id, o.product_id order by 3 desc limit 25) y
                             join public.products p on p.id = y.product_id join public.stores st on st.id = y.store_id), '[]'::jsonb),
    'waste_by_reason', coalesce((select jsonb_agg(jsonb_build_object('reason', z.reason, 'units', z.units, 'value', z.value) order by z.value desc) from (
        select case when m.note ilike '%expir%' or m.reference ilike 'batch%' then 'Expired or blocked batch' when m.kind = 'damage' then 'Damaged' else 'Sent out' end as reason,
               sum(-m.quantity)::int as units, sum(-m.quantity * coalesce(c.last_unit_cost, 0))::bigint as value
          from public.stock_movements m left join public.inventory_costs c on c.store_id = m.store_id and c.product_id = m.product_id
         where m.kind = 'damage' and m.created_at >= v_from and (p_store_id is null or m.store_id = p_store_id)
         group by 1) z), '[]'::jsonb),
    'waste_items', coalesce((select jsonb_agg(jsonb_build_object('name', p.name, 'item_code', p.item_code, 'units', w.units, 'value', w.value) order by w.value desc) from (
        select m.product_id, sum(-m.quantity)::int as units, sum(-m.quantity * coalesce(c.last_unit_cost, 0))::bigint as value
          from public.stock_movements m left join public.inventory_costs c on c.store_id = m.store_id and c.product_id = m.product_id
         where m.kind = 'damage' and m.created_at >= v_from and (p_store_id is null or m.store_id = p_store_id)
         group by m.product_id order by 3 desc limit 15) w join public.products p on p.id = w.product_id), '[]'::jsonb)
  );
end;
$$;

-- What needs a person now. Each kind: {kind, title, count, examples: [{label, href}]}.
create or replace function public.admin_control_room()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v jsonb := '[]'::jsonb;
  r record;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  for r in
    -- 10-minute orders late or close to their promise
    select 'late_orders' as kind, 'Orders late or about to be late' as title, count(*) as n,
           coalesce(jsonb_agg(jsonb_build_object('label', '#' || x.order_number || ' · ' || x.status || ' · ' || case when x.promised_at < now() then 'late by ' || ceil(extract(epoch from now() - x.promised_at) / 60) || ' min' else 'due in ' || ceil(extract(epoch from x.promised_at - now()) / 60) || ' min' end,
                                       'href', '/orders/' || x.id) order by x.promised_at) filter (where x.rn <= 5), '[]') as ex
      from (select o.*, row_number() over (order by o.promised_at) as rn from public.orders o
             where o.status in ('placed', 'accepted', 'packing', 'ready', 'picked_up', 'out_for_delivery') and o.promised_at is not null
               and o.promised_at < now() + interval '3 minutes' and o.channel = 'ten_min'
               and not exists (select 1 from public.simulated_orders s where s.order_id = o.id)) x
    union all
    select 'b2b_waiting', 'B2B orders waiting for the shop', count(*),
           coalesce(jsonb_agg(jsonb_build_object('label', '#' || x.order_number || ' · answer by ' || to_char(x.respond_by at time zone 'Asia/Kolkata', 'HH24:MI'), 'href', '/orders/' || x.id) order by x.respond_by) filter (where x.rn <= 5), '[]')
      from (select o.*, row_number() over (order by o.respond_by) as rn from public.orders o where o.status = 'awaiting_confirmation' and o.respond_by < now() + interval '30 minutes') x
    union all
    select 'no_riders', 'Open 10-minute orders but no rider online', count(*),
           coalesce(jsonb_agg(jsonb_build_object('label', s.name || ' · ' || s.open_orders || ' open order(s)', 'href', '/orders')) filter (where true), '[]')
      from (select st.name, (select count(*) from public.orders o where o.store_id = st.id and o.status in ('placed', 'accepted', 'packing', 'ready') and o.rider_id is null) as open_orders
              from public.stores st where st.kind = 'dark_store' and st.is_open) s
     where s.open_orders > 0 and not exists (select 1 from public.rider_locations rl where rl.is_online and rl.updated_at > now() - interval '10 minutes')
    union all
    select 'wanted_out', 'Out of stock and customers looked for it today', count(*),
           coalesce(jsonb_agg(jsonb_build_object('label', x.name || ' · ' || x.store || ' · ' || x.views || ' view(s)', 'href', '/reports/unmet-demand') order by x.views desc) filter (where x.rn <= 5), '[]')
      from (select p.name, st.name as store, count(*) as views, row_number() over (order by count(*) desc) as rn
              from public.analytics_events e join public.products p on p.id = e.product_id join public.stores st on st.id = e.store_id
              join public.inventory i on i.store_id = e.store_id and i.product_id = e.product_id
             where e.event = 'product_view' and e.created_at > now() - interval '24 hours' and i.quantity - i.reserved <= 0
             group by p.name, st.name) x
    union all
    select 'expiring', 'Batches expiring within 2 days', count(*),
           coalesce(jsonb_agg(jsonb_build_object('label', p.name || ' · ' || b.quantity_left || ' left · ' || to_char(b.expiry_date, 'DD Mon'), 'href', '/stock/batches') order by b.expiry_date) filter (where true), '[]')
      from public.stock_batches b join public.products p on p.id = b.product_id
     where b.status = 'active' and b.quantity_left > 0 and b.expiry_date <= current_date + 2
    union all
    select 'cant_find', 'Items pickers could not find', count(distinct (f.store_id, f.product_id)),
           coalesce(jsonb_agg(distinct jsonb_build_object('label', p.name, 'href', '/stock/checks')) filter (where true), '[]')
      from public.pick_failures f join public.products p on p.id = f.product_id where f.resolved_at is null
    union all
    select 'po_overdue', 'Purchase orders overdue', count(*),
           coalesce(jsonb_agg(jsonb_build_object('label', po.po_number || ' · ' || s.name || ' · expected ' || to_char(po.expected_at, 'DD Mon'), 'href', '/buying/orders') order by po.expected_at) filter (where true), '[]')
      from public.purchase_orders po join public.suppliers s on s.id = po.supplier_id
     where po.status in ('sent', 'partly_received') and po.expected_at < current_date
    union all
    select 'approvals', 'Waiting for an admin''s approval', (select count(*) from public.support_approvals where status = 'pending') + (select count(*) from public.support_order_edits where status = 'pending'),
           jsonb_build_array(jsonb_build_object('label', 'Refunds and order changes', 'href', '/support/approvals'))
    union all
    select 'tickets_overdue', 'Support tickets past their first-response time', count(*),
           coalesce(jsonb_agg(jsonb_build_object('label', t.ticket_number, 'href', '/support/' || t.id) order by t.first_response_due) filter (where true), '[]')
      from public.support_tickets t where t.status = 'new' and t.first_response_at is null and t.first_response_due < now()
    union all
    select 'unpaid', 'Orders waiting for online payment over 15 minutes', count(*),
           coalesce(jsonb_agg(jsonb_build_object('label', '#' || o.order_number, 'href', '/orders/' || o.id)) filter (where true), '[]')
      from public.orders o where o.status = 'pending_payment' and o.created_at < now() - interval '15 minutes'
  loop
    if r.n > 0 then
      v := v || jsonb_build_object('kind', r.kind, 'title', r.title, 'count', r.n,
                                   'examples', (select coalesce(jsonb_agg(e), '[]'::jsonb) from (select e from jsonb_array_elements(r.ex) e limit 5) z));
    end if;
  end loop;
  return jsonb_build_object('at', now(), 'items', v);
end;
$$;
