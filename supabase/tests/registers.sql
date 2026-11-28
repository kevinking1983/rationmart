-- Runs after the other tests (0128, registers build). The stock registers read only the period's lines
-- now, and give the same rows as before. The old functions (report_stock_lines_core and
-- report_stock_net_core as 0094 left them, report_stock_inward_core and report_stock_outward_core as
-- 0052 did) are copied below as pg_temp.old_*; for a location with lines before and inside the
-- periods (some moved back in time without their balances, as the database owner's hand can), every
-- register must give the same rows, old and new:
-- A. In, out and net: current and past periods, one location and all, one item and all, with and
--    without Console 2's lists (orders hidden, lines taken off, both, a list hiding nothing).
-- B. report_stock_lines_core: the same period lines; one opening line per item carrying what the
--    lines before the period showed.
-- C. The cases are not empty: lines in and out, an opening, the lists change the figures.
-- D. The new helpers are callable by no one.
-- Everything rolled back.
\set ON_ERROR_STOP on
begin;

-- The old functions, word for word but for their names (and no security definer: they run as the test).
create or replace function pg_temp.old_lines_core(p_from date, p_to date, p_store_id uuid default null, p_product_id uuid default null,
                                                          p_exclude_orders uuid[] default null, p_adjust jsonb default null)
returns table (line public.stock_register_line, in_period boolean, raw_quantity integer, raw_after integer)
language plpgsql stable set search_path = public as $$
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

-- pg_temp.old_net_core: latest was 0061_report_speed.sql.
create or replace function pg_temp.old_net_core(p_from date, p_to date, p_store_id uuid default null, p_product_id uuid default null,
                                                        p_exclude_orders uuid[] default null, p_adjust jsonb default null)
returns setof public.stock_net_line language plpgsql stable set search_path = public as $$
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
          from pg_temp.old_lines_core(p_from, p_to, p_store_id, p_product_id, p_exclude_orders, p_adjust) x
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
create or replace function pg_temp.old_inward_core(p_from date, p_to date, p_store_id uuid default null, p_product_id uuid default null,
                                                           p_exclude_orders uuid[] default null, p_adjust jsonb default null)
returns setof public.stock_register_line language sql stable set search_path = public as $$
  select (x.line).* from pg_temp.old_lines_core(p_from, p_to, p_store_id, p_product_id, p_exclude_orders, p_adjust) x
   where x.in_period and (x.line).quantity > 0
   order by (x.line).created_at desc, (x.line).movement_id;
$$;
create or replace function pg_temp.old_outward_core(p_from date, p_to date, p_store_id uuid default null, p_product_id uuid default null,
                                                            p_exclude_orders uuid[] default null, p_adjust jsonb default null)
returns setof public.stock_register_line language sql stable set search_path = public as $$
  select (x.line).* from pg_temp.old_lines_core(p_from, p_to, p_store_id, p_product_id, p_exclude_orders, p_adjust) x
   where x.in_period and (x.line).quantity < 0
   order by (x.line).created_at desc, (x.line).movement_id;
$$;


do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_addr uuid := (select id from public.addresses where user_id = (select id from public.profiles where phone = '919999900001') order by created_at limit 1);
  v_store uuid;
  v_dal uuid := (select id from public.products where slug = 'toor-dal');
  v_two uuid;
  v_today date := core.ist_today();
  v_o1 uuid;
  v_o2 uuid;
  v_o3 uuid;
  v_mid uuid;
  v_sale1 uuid;
  v_c record;
  v_k text;
  v_n bigint;
  v_cases int := 0;
  v_none uuid[] := array[gen_random_uuid()];  -- a non-empty list that hides nothing: Console 2's path
begin
  select s.id into v_store from public.find_serving_store((select lat from public.addresses where id = v_addr), (select lng from public.addresses where id = v_addr)) s;
  select i.product_id into v_two from public.inventory i join public.products p on p.id = i.product_id
   where i.store_id = v_store and i.product_id <> v_dal and p.is_active and i.listed and i.quantity - i.reserved >= 5 order by p.item_code limit 1;
  if v_admin is null or v_user is null or v_addr is null or v_store is null or v_dal is null or v_two is null then
    raise exception 'test data missing (run after smoke.sql)';
  end if;

  -- History: lines 40 days back, 11 and 10 days back and now ------------------------------------
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.staff_record_stock(v_store, v_dal, 'intake', 30, 'registers old in', 'BILL-REG-1', 9000);
  perform public.staff_record_stock(v_store, v_two, 'intake', 12, 'registers old in 2', 'BILL-REG-2', 5000);
  perform public.staff_record_stock(v_store, v_dal, 'damage', 2, 'registers old damage');
  v_o1 := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 2)), 'cod')->>'order_id')::uuid;
  perform public.advance_order(v_o1, 'delivered', v_admin, null);
  perform public.staff_record_stock(v_store, v_dal, 'intake', 8, 'registers mid in', 'BILL-REG-3', 9100);
  perform public.staff_record_stock(v_store, v_dal, 'damage', 1, 'registers mid damage');
  v_o2 := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 1),
                                                                            jsonb_build_object('product_id', v_two, 'quantity', 1)), 'cod')->>'order_id')::uuid;
  perform public.advance_order(v_o2, 'delivered', v_admin, null);
  v_o3 := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_dal, 'quantity', 3)), 'cod')->>'order_id')::uuid;
  perform public.advance_order(v_o3, 'delivered', v_admin, null);
  perform public.staff_record_stock(v_store, v_dal, 'intake', 5, 'registers late in', 'BILL-REG-4', 9200);
  perform set_config('request.jwt.claim.sub', '', true);
  -- Moved back in time as the database owner can (their balances stay as recorded).
  update public.stock_movements set created_at = core.ist_day_start(v_today - 40) + interval '9 hours' + (case note when 'registers old in' then 0 when 'registers old in 2' then 1 else 2 end) * interval '1 minute'
   where store_id = v_store and note in ('registers old in', 'registers old in 2', 'registers old damage');
  update public.stock_movements set created_at = core.ist_day_start(v_today - 39) + interval '23 hours 30 minutes' where reference = (select order_number from public.orders where id = v_o1);
  update public.stock_movements set created_at = core.ist_day_start(v_today - 10) + interval '10 hours' + (case note when 'registers mid in' then 0 else 1 end) * interval '1 minute'
   where store_id = v_store and note in ('registers mid in', 'registers mid damage');
  update public.stock_movements set created_at = core.ist_day_start(v_today - 9) + interval '30 minutes' where reference = (select order_number from public.orders where id = v_o2);
  -- o3 went out after the mid delivery but is moved before it.
  update public.stock_movements set created_at = core.ist_day_start(v_today - 11) + interval '12 hours' where reference = (select order_number from public.orders where id = v_o3);
  select id into v_mid from public.stock_movements where store_id = v_store and note = 'registers mid in';
  select id into v_sale1 from public.stock_movements where reference = (select order_number from public.orders where id = v_o2) and product_id = v_dal and quantity < 0 limit 1;
  if v_mid is null or v_sale1 is null then
    raise exception 'test lines missing';
  end if;

  create temp table reg_cases on commit drop as
    select * from (values (v_today - 12, v_today), (v_today - 12, v_today - 5), (v_today - 39, v_today - 39), (v_today - 2, v_today), (v_today - 45, v_today - 41)) d(f, t)
    cross join (values (v_store), (null::uuid)) s(store)
    cross join (values (v_dal), (null::uuid)) p(product)
    cross join (values (null::uuid[], null::jsonb), ('{}'::uuid[], '[]'::jsonb), (v_none, null::jsonb), (array[v_o2], null::jsonb),
                       (null::uuid[], jsonb_build_array(jsonb_build_object('movement_id', v_mid, 'quantity', 3))),
                       (array[v_o1, v_o2], jsonb_build_array(jsonb_build_object('movement_id', v_mid, 'quantity', 8), jsonb_build_object('movement_id', v_sale1, 'quantity', -1))),
                       (null::uuid[], jsonb_build_array(jsonb_build_object('movement_id', v_sale1, 'quantity', -1)))) l(ex, adj);

  -- A. In, out and net, old and new: the same rows (in the same order for in and out) -------------------
  for v_c in select * from reg_cases loop
    foreach v_k in array array['inward', 'outward'] loop
      execute format('select count(*) from (select o.ord, to_jsonb(o) - ''ord'' as j from pg_temp.old_%1$s_core($1, $2, $3, $4, $5, $6) with ordinality o(movement_id, created_at, store_id, store_code, store_name, product_id, item_code, product_name, unit_label, kind, quantity, recorded_quantity, stock_after, unit_cost, influx_id, reference, note, order_id, order_number, ticket_id, ticket_number, supplier, po_number, bill, taken_from, batch_codes, recorded_by, raised_by, entered_by, approved_by, ord)) a
                       full join (select n.ord, to_jsonb(n) - ''ord'' as j from public.report_stock_%1$s_core($1, $2, $3, $4, $5, $6) with ordinality n(movement_id, created_at, store_id, store_code, store_name, product_id, item_code, product_name, unit_label, kind, quantity, recorded_quantity, stock_after, unit_cost, influx_id, reference, note, order_id, order_number, ticket_id, ticket_number, supplier, po_number, bill, taken_from, batch_codes, recorded_by, raised_by, entered_by, approved_by, ord)) b
                         on a.ord = b.ord and a.j = b.j
                      where a.ord is null or b.ord is null', v_k)
        into v_n using v_c.f, v_c.t, v_c.store, v_c.product, v_c.ex, v_c.adj;
      if v_n <> 0 then
        raise exception '% register differs from the old one (% rows) for %', v_k, v_n, to_jsonb(v_c);
      end if;
    end loop;
    select count(*) into v_n from (
      (select * from pg_temp.old_net_core(v_c.f, v_c.t, v_c.store, v_c.product, v_c.ex, v_c.adj)
       except all select * from public.report_stock_net_core(v_c.f, v_c.t, v_c.store, v_c.product, v_c.ex, v_c.adj))
      union all
      (select * from public.report_stock_net_core(v_c.f, v_c.t, v_c.store, v_c.product, v_c.ex, v_c.adj)
       except all select * from pg_temp.old_net_core(v_c.f, v_c.t, v_c.store, v_c.product, v_c.ex, v_c.adj))) z;
    if v_n <> 0 then
      raise exception 'net register differs from the old one (% rows) for %', v_n, to_jsonb(v_c);
    end if;
    -- B. The lines core: the period's lines the same; one opening line per item for the lines before.
    select count(*) into v_n from (
      (select to_jsonb(x.line), x.raw_quantity, x.raw_after from pg_temp.old_lines_core(v_c.f, v_c.t, v_c.store, v_c.product, v_c.ex, v_c.adj) x where x.in_period
       except all select to_jsonb(x.line), x.raw_quantity, x.raw_after from public.report_stock_lines_core(v_c.f, v_c.t, v_c.store, v_c.product, v_c.ex, v_c.adj) x where x.in_period)
      union all
      (select to_jsonb(x.line), x.raw_quantity, x.raw_after from public.report_stock_lines_core(v_c.f, v_c.t, v_c.store, v_c.product, v_c.ex, v_c.adj) x where x.in_period
       except all select to_jsonb(x.line), x.raw_quantity, x.raw_after from pg_temp.old_lines_core(v_c.f, v_c.t, v_c.store, v_c.product, v_c.ex, v_c.adj) x where x.in_period)) z;
    if v_n <> 0 then
      raise exception 'lines core: period lines differ (% rows) for %', v_n, to_jsonb(v_c);
    end if;
    select count(*) into v_n from (
      (select (x.line).store_id, (x.line).product_id, sum((x.line).quantity)::int as q from pg_temp.old_lines_core(v_c.f, v_c.t, v_c.store, v_c.product, v_c.ex, v_c.adj) x
        where not x.in_period group by 1, 2 having sum((x.line).quantity) <> 0
       except all
       select (x.line).store_id, (x.line).product_id, (x.line).quantity from public.report_stock_lines_core(v_c.f, v_c.t, v_c.store, v_c.product, v_c.ex, v_c.adj) x where not x.in_period)
      union all
      (select (x.line).store_id, (x.line).product_id, (x.line).quantity from public.report_stock_lines_core(v_c.f, v_c.t, v_c.store, v_c.product, v_c.ex, v_c.adj) x where not x.in_period
       except all
       select (x.line).store_id, (x.line).product_id, sum((x.line).quantity)::int from pg_temp.old_lines_core(v_c.f, v_c.t, v_c.store, v_c.product, v_c.ex, v_c.adj) x
        where not x.in_period group by 1, 2 having sum((x.line).quantity) <> 0)) z;
    if v_n <> 0 then
      raise exception 'lines core: opening lines differ (% rows) for %', v_n, to_jsonb(v_c);
    end if;
    if exists (select 1 from public.report_stock_lines_core(v_c.f, v_c.t, v_c.store, v_c.product, v_c.ex, v_c.adj) x
                where not x.in_period and ((x.line).kind <> 'opening_balance' or (x.line).movement_id is not null or (x.line).quantity = 0
                   or (x.line).created_at >= core.ist_day_start(v_c.f) or (x.line).stock_after <> (x.line).quantity)) then
      raise exception 'lines core: an opening line is wrong for %', to_jsonb(v_c);
    end if;
    v_cases := v_cases + 1;
  end loop;
  raise notice 'A, B. % cases: old and new give the same rows', v_cases;

  -- C. The cases are not empty -----------------------------------------------------------------------
  -- 12 days back to today at the location for dal: in 8 (mid) and 5 (late), out 1 (damage), 1 (o2), 3 (o3).
  if (select array_agg(quantity order by quantity) from public.report_stock_inward_core(v_today - 12, v_today, v_store, v_dal, null, null)) <> array[5, 8]
     or (select array_agg(quantity order by quantity) from public.report_stock_outward_core(v_today - 12, v_today, v_store, v_dal, null, null)) <> array[-3, -1, -1] then
    raise exception 'the test lines are not where they should be: % / %',
      (select array_agg(quantity) from public.report_stock_inward_core(v_today - 12, v_today, v_store, v_dal, null, null)),
      (select array_agg(quantity) from public.report_stock_outward_core(v_today - 12, v_today, v_store, v_dal, null, null));
  end if;
  if not exists (select 1 from public.report_stock_lines_core(v_today - 12, v_today, v_store, v_dal, null, null) x where not x.in_period) then
    raise exception 'no opening line before the period';
  end if;
  -- Hiding o2 takes its sale out; taking 3 off the mid delivery shows 5.
  if exists (select 1 from public.report_stock_outward_core(v_today - 12, v_today, v_store, v_dal, array[v_o2], null) where order_id = v_o2)
     or (select quantity from public.report_stock_inward_core(v_today - 12, v_today, v_store, v_dal, null, jsonb_build_array(jsonb_build_object('movement_id', v_mid, 'quantity', 3))) where movement_id = v_mid) <> 5 then
    raise exception 'the lists do not change the registers';
  end if;
  if (select opening from public.report_stock_net_core(v_today - 2, v_today, v_store, v_dal, array[v_o1, v_o2], null))
     <> (select opening from public.report_stock_net_core(v_today - 2, v_today, v_store, v_dal, null, null)) + 3 then
    raise exception 'hidden orders before the period should raise the opening by what they took (2 + 1)';
  end if;
  -- The past period ends before the late delivery: its stock held is the last balance before its end.
  if (select count(*) from public.report_stock_net_core(v_today - 12, v_today - 5, v_store, v_dal, null, null)) <> 1 then
    raise exception 'net register for a past period should have the item';
  end if;
  -- The moved lines' recorded balances no longer add up: the registers still go by the lines themselves.
  if not exists (select 1 from (select m.quantity_after, sum(m.quantity) over (order by m.created_at, m.id) as adds_up_to
                                  from public.stock_movements m where m.store_id = v_store and m.product_id = v_dal) x
                  where x.quantity_after <> x.adds_up_to) then
    raise exception 'the moved lines should leave recorded balances that do not add up';
  end if;
  raise notice 'C. the cases have lines in, out, openings and lists OK';

  -- D. Callable by no one ----------------------------------------------------------------------------
  if has_function_privilege('anon', 'public.report_stock_item_sums(uuid, uuid, timestamptz, timestamptz)', 'execute')
     or has_function_privilege('authenticated', 'public.report_stock_item_sums(uuid, uuid, timestamptz, timestamptz)', 'execute')
     or has_function_privilege('service_role', 'public.report_stock_item_sums(uuid, uuid, timestamptz, timestamptz)', 'execute')
     or has_function_privilege('anon', 'public.report_stock_fixes(uuid, uuid, timestamptz, uuid[], jsonb)', 'execute')
     or has_function_privilege('authenticated', 'public.report_stock_fixes(uuid, uuid, timestamptz, uuid[], jsonb)', 'execute')
     or has_function_privilege('service_role', 'public.report_stock_fixes(uuid, uuid, timestamptz, uuid[], jsonb)', 'execute')
     or has_function_privilege('anon', 'public.report_stock_lines_build(date, date, uuid, uuid, uuid[], jsonb, boolean, integer)', 'execute')
     or has_function_privilege('authenticated', 'public.report_stock_lines_build(date, date, uuid, uuid, uuid[], jsonb, boolean, integer)', 'execute')
     or has_function_privilege('service_role', 'public.report_stock_lines_build(date, date, uuid, uuid, uuid[], jsonb, boolean, integer)', 'execute')
     or has_function_privilege('authenticated', 'public.report_stock_inward_core(date, date, uuid, uuid, uuid[], jsonb)', 'execute')
     or has_function_privilege('authenticated', 'public.report_stock_net_core(date, date, uuid, uuid, uuid[], jsonb)', 'execute') then
    raise exception 'the register helpers must be callable by no one';
  end if;
  raise notice 'D. helpers closed OK';
end $$;

rollback;
