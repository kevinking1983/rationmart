-- 0128: the stock registers on a big history (registers build, 28 Nov 2026).
-- On the test system with Test Set 1 (three years, ~300,000 orders, ~3.2 million stock lines) Console >
-- Inventory > Stock registers stopped with "canceling statement due to statement timeout". With
-- Console 2's lists (its own and pushed orders hidden, raised lines taken off) every stock line since
-- the beginning was built in full (orders, tickets, purchase orders, batches, approvals, names) only to
-- keep the period's; the net register built them all a second time; with nothing hidden the lines
-- before the period were still read from the table, and the net register sorted every item's history.
--
-- Same results, faster. Nothing is built for a line outside the period now:
-- * What an item's lines before the period add up to (the opening, and the running balance it starts)
--   is summed from a covering index alone (stock_movements_item_time_idx: no table reads). The sum
--   stays the sum of the lines, as before: the recorded balance (quantity_after) is not used for it,
--   because a line moved in time without its balances (the database owner's own hand, the tests'
--   back-dating) would then change the registers' figures.
-- * What Console 2's lists take off (report_stock_fixes) is read only from the hidden orders' lines (by
--   reference) and the raised lines (by id), then subtracted from those sums and the period's lines.
-- * Only the period's lines are read in full, through (store_id, created_at), or (created_at) for all
--   locations (a new index), and only they get their names, orders, tickets and batches.
-- * The net register adds up the period's lines from the table and the rest from the index; the last
--   recorded balance (for the check against the stock held) is one index read per item.
-- * The inward and outward registers no longer work out the opening lines they never show, and build
--   only their own lines in full (the others are only added to the running balance).
-- * Each function plans for the location and item asked (plan_cache_mode = force_custom_plan), so a
--   cached plan made for "All locations" is never used for one location, or the other way round.
--
-- New (internal, callable by no one, like the other report cores): report_stock_item_sums,
-- report_stock_fixes, report_stock_lines_build.
-- Replaced, each from its latest definition: report_stock_lines_core and report_stock_net_core (0094),
-- report_stock_inward_core and report_stock_outward_core (0052).
-- Indexes: stock_movements_item_time_idx (store_id, product_id, created_at, id) including quantity and
-- quantity_after, in place of stock_movements_product_idx (store_id, product_id, created_at desc, 0013:
-- the new one serves every query that one did); stock_movements_created_idx (created_at).
-- Tests: supabase/tests/registers.sql (the old and the new functions give the same rows).

create index if not exists stock_movements_item_time_idx on public.stock_movements (store_id, product_id, created_at, id)
  include (quantity, quantity_after);
drop index if exists public.stock_movements_product_idx;
create index if not exists stock_movements_created_idx on public.stock_movements (created_at);

-- Per location and item with lines before p_to: what its lines before p_from and before p_to add up
-- to, as recorded, and when its last line before p_from was. Read from the covering index only.
create or replace function public.report_stock_item_sums(p_store_id uuid, p_product_id uuid, p_from timestamptz, p_to timestamptz)
returns table (store_id uuid, product_id uuid, before_from integer, before_to integer, last_before_from timestamptz)
language plpgsql stable security definer set search_path = public set plan_cache_mode = force_custom_plan as $$
begin
  if p_product_id is not null and p_store_id is null then
    -- One item at every location: the index read once per location (it starts with the location).
    return query
      select s.id, p_product_id, x.before_from, x.before_to, x.last_at
        from public.stores s
        cross join lateral (
          select coalesce(sum(m.quantity) filter (where m.created_at < p_from), 0)::int as before_from, sum(m.quantity)::int as before_to,
                 max(m.created_at) filter (where m.created_at < p_from) as last_at, count(*) as n
            from public.stock_movements m
           where m.store_id = s.id and m.product_id = p_product_id and m.created_at < p_to
        ) x
       where x.n > 0;
  else
    return query
      select m.store_id, m.product_id, coalesce(sum(m.quantity) filter (where m.created_at < p_from), 0)::int, sum(m.quantity)::int,
             max(m.created_at) filter (where m.created_at < p_from)
        from public.stock_movements m
       where (p_store_id is null or m.store_id = p_store_id) and (p_product_id is null or m.product_id = p_product_id)
         and m.created_at < p_to
       group by m.store_id, m.product_id;
  end if;
end;
$$;

-- What Console 2's lists take off each line before p_to: all of a line naming a hidden order (its
-- sale, and anything back or lost from it), else the quantity p_adjust ([{movement_id, quantity}])
-- takes off it. A line shows its quantity less this (0 hides it), as 0052 defined.
create or replace function public.report_stock_fixes(p_store_id uuid, p_product_id uuid, p_to timestamptz, p_exclude_orders uuid[], p_adjust jsonb)
returns table (movement_id uuid, store_id uuid, product_id uuid, created_at timestamptz, quantity integer)
language plpgsql stable security definer set search_path = public set plan_cache_mode = force_custom_plan as $$
begin
  if coalesce(cardinality(p_exclude_orders), 0) = 0
     and coalesce(jsonb_array_length(case when jsonb_typeof(p_adjust) = 'array' then p_adjust else '[]'::jsonb end), 0) = 0 then
    return;  -- nothing hidden or taken off (Console 1)
  end if;
  return query
    with hidden as (
      select m.id, m.store_id, m.product_id, m.created_at, m.quantity
        from public.orders o
        join public.stock_movements m on m.reference = o.order_number
       where o.id = any (coalesce(p_exclude_orders, '{}'))
         and (p_store_id is null or m.store_id = p_store_id) and (p_product_id is null or m.product_id = p_product_id)
         and m.created_at < p_to
    ), adj as (
      select (e->>'movement_id')::uuid as movement_id, sum((e->>'quantity')::int)::int as quantity
        from jsonb_array_elements(case when jsonb_typeof(p_adjust) = 'array' then p_adjust else '[]'::jsonb end) e
       group by 1
    )
    select h.id, h.store_id, h.product_id, h.created_at, h.quantity from hidden h
    union all
    select m.id, m.store_id, m.product_id, m.created_at, a.quantity
      from adj a
      join public.stock_movements m on m.id = a.movement_id
     where (p_store_id is null or m.store_id = p_store_id) and (p_product_id is null or m.product_id = p_product_id)
       and m.created_at < p_to
       and not exists (select 1 from hidden h where h.id = m.id);  -- a hidden line shows 0 whatever is taken off
end;
$$;

-- The period's lines in full, each with what it shows and the running balance of what is shown (the
-- opening plus the period's lines so far); p_direction 1 keeps only the lines showing goods in, -1
-- those showing goods out (null: both), so the other lines are added to the balance but not built.
-- With p_openings, also one line per item carrying what its lines before the period show (in_period
-- false), as report_stock_lines_core always gave.
create or replace function public.report_stock_lines_build(p_from date, p_to date, p_store_id uuid, p_product_id uuid,
                                                           p_exclude_orders uuid[], p_adjust jsonb, p_openings boolean, p_direction integer)
returns table (line public.stock_register_line, in_period boolean, raw_quantity integer, raw_after integer)
language plpgsql stable security definer set search_path = public set plan_cache_mode = force_custom_plan as $$
declare
  v_from timestamptz := core.ist_day_start(p_from);
  v_to timestamptz := core.ist_day_start(p_to + 1);
begin
  return query
  with fixes as (
    select * from public.report_stock_fixes(p_store_id, p_product_id, v_to, p_exclude_orders, p_adjust)
  ), fixed_before as (
    select f.store_id, f.product_id, sum(f.quantity)::int as quantity from fixes f where f.created_at < v_from group by 1, 2
  ), pre as (
    -- Before the period: what each item's lines add up to (from the index), less what the lists take off.
    select x.store_id, x.product_id, x.before_from - coalesce(fb.quantity, 0) as opening, x.before_from as raw_opening, x.last_before_from as last_at
      from public.report_stock_item_sums(p_store_id, p_product_id, v_from, v_from) x
      left join fixed_before fb on fb.store_id = x.store_id and fb.product_id = x.product_id
  ), run as (
    select m.*, m.quantity - coalesce(f.quantity, 0) as shown,
           coalesce(pr.opening, 0) + sum(m.quantity - coalesce(f.quantity, 0)) over (partition by m.store_id, m.product_id order by m.created_at, m.id) as after_shown
      from public.stock_movements m
      left join fixes f on f.movement_id = m.id
      left join pre pr on pr.store_id = m.store_id and pr.product_id = m.product_id
     where (p_store_id is null or m.store_id = p_store_id) and (p_product_id is null or m.product_id = p_product_id)
       and m.created_at >= v_from and m.created_at < v_to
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
   where r.shown <> 0 and (p_direction is null or sign(r.shown) = p_direction)
  union all
  select row(null, pr.last_at, pr.store_id, s.code, s.name, pr.product_id, p.item_code, p.name, p.unit_label,
             'opening_balance', pr.opening, pr.raw_opening, pr.opening, null, null, null, null,
             null, null, null, null, null, null, null, null, null, null, null, null, null)::public.stock_register_line,
         false, pr.raw_opening, pr.raw_opening
    from pre pr
    join public.stores s on s.id = pr.store_id
    join public.products p on p.id = pr.product_id
   where p_openings and pr.opening <> 0;
end;
$$;

-- public.report_stock_lines_core: latest was 0094_india_days.sql. Same columns; the lines before the
-- period come as one opening line per item (in_period false) with Console 2's lists too.
create or replace function public.report_stock_lines_core(p_from date, p_to date, p_store_id uuid default null, p_product_id uuid default null,
                                                          p_exclude_orders uuid[] default null, p_adjust jsonb default null)
returns table (line public.stock_register_line, in_period boolean, raw_quantity integer, raw_after integer)
language sql stable security definer set search_path = public as $$
  select * from public.report_stock_lines_build(p_from, p_to, p_store_id, p_product_id, p_exclude_orders, p_adjust, true, null);
$$;

-- public.report_stock_inward_core and report_stock_outward_core: latest were 0052_stock_rules.sql.
create or replace function public.report_stock_inward_core(p_from date, p_to date, p_store_id uuid default null, p_product_id uuid default null,
                                                           p_exclude_orders uuid[] default null, p_adjust jsonb default null)
returns setof public.stock_register_line language sql stable security definer set search_path = public as $$
  select (x.line).* from public.report_stock_lines_build(p_from, p_to, p_store_id, p_product_id, p_exclude_orders, p_adjust, false, 1) x
   where x.in_period and (x.line).quantity > 0
   order by (x.line).created_at desc, (x.line).movement_id;
$$;
create or replace function public.report_stock_outward_core(p_from date, p_to date, p_store_id uuid default null, p_product_id uuid default null,
                                                            p_exclude_orders uuid[] default null, p_adjust jsonb default null)
returns setof public.stock_register_line language sql stable security definer set search_path = public as $$
  select (x.line).* from public.report_stock_lines_build(p_from, p_to, p_store_id, p_product_id, p_exclude_orders, p_adjust, false, -1) x
   where x.in_period and (x.line).quantity < 0
   order by (x.line).created_at desc, (x.line).movement_id;
$$;

-- public.report_stock_net_core: latest was 0094_india_days.sql. Opening, closing and the lines' own sum
-- from the index (less what the lists take off), in and out from the period's lines, the last
-- recorded balance one index read per item; the check against the stock held as before.
create or replace function public.report_stock_net_core(p_from date, p_to date, p_store_id uuid default null, p_product_id uuid default null,
                                                        p_exclude_orders uuid[] default null, p_adjust jsonb default null)
returns setof public.stock_net_line language plpgsql stable security definer set search_path = public set plan_cache_mode = force_custom_plan as $$
declare
  v_from timestamptz := core.ist_day_start(p_from);
  v_to timestamptz := core.ist_day_start(p_to + 1);
begin
  return query
  with fixes as (
    select * from public.report_stock_fixes(p_store_id, p_product_id, v_to, p_exclude_orders, p_adjust)
  ), fixed as (
    select f.store_id, f.product_id, coalesce(sum(f.quantity) filter (where f.created_at < v_from), 0)::int as before_from,
           coalesce(sum(f.quantity), 0)::int as before_to
      from fixes f group by 1, 2
  ), sums as (
    -- Every line as recorded up to the period's end (the lines' sum, for the check) and before it.
    select * from public.report_stock_item_sums(p_store_id, p_product_id, v_from, v_to)
  ), per as (
    select m.store_id, m.product_id,
           coalesce(sum(m.quantity - coalesce(f.quantity, 0)) filter (where m.quantity - coalesce(f.quantity, 0) > 0), 0)::int as inward,
           coalesce(-sum(m.quantity - coalesce(f.quantity, 0)) filter (where m.quantity - coalesce(f.quantity, 0) < 0), 0)::int as outward
      from public.stock_movements m
      left join fixes f on f.movement_id = m.id
     where (p_store_id is null or m.store_id = p_store_id) and (p_product_id is null or m.product_id = p_product_id)
       and m.created_at >= v_from and m.created_at < v_to
     group by m.store_id, m.product_id
  ), keys as (
    select x.store_id, x.product_id from sums x
    union
    select i.store_id, i.product_id from public.inventory i
     where i.quantity <> 0 and (p_store_id is null or i.store_id = p_store_id) and (p_product_id is null or i.product_id = p_product_id)
  ), held as (
    select k.store_id, k.product_id,
           coalesce(x.before_from, 0) - coalesce(fx.before_from, 0) as opening,
           coalesce(pe.inward, 0) as inward, coalesce(pe.outward, 0) as outward,
           coalesce(x.before_to, 0) - coalesce(fx.before_to, 0) as closing,
           coalesce(x.before_to, 0) as raw_total,
           case when v_to > now() then coalesce(i.quantity, 0) else coalesce(la.quantity_after, 0) end as held_raw
      from keys k
      left join sums x on x.store_id = k.store_id and x.product_id = k.product_id
      left join fixed fx on fx.store_id = k.store_id and fx.product_id = k.product_id
      left join per pe on pe.store_id = k.store_id and pe.product_id = k.product_id
      left join public.inventory i on i.store_id = k.store_id and i.product_id = k.product_id
      left join lateral (
        -- A past period: the balance recorded on the item's last line before its end.
        select m.quantity_after from public.stock_movements m
         where v_to <= now() and m.store_id = k.store_id and m.product_id = k.product_id and m.created_at < v_to
         order by m.created_at desc, m.id desc
         limit 1
      ) la on true
  )
  select h.store_id, s.code, s.name, h.product_id, p.item_code, p.name, p.unit_label,
         h.opening, h.inward, h.outward, h.closing,
         (h.held_raw + h.closing - h.raw_total)::int,  -- what is held, less what the lists hide
         h.raw_total = h.held_raw
    from held h join public.stores s on s.id = h.store_id join public.products p on p.id = h.product_id
   where h.opening <> 0 or h.inward <> 0 or h.outward <> 0 or h.closing <> 0 or h.held_raw <> 0 or h.raw_total <> h.held_raw
   order by s.name, p.name;
end;
$$;

revoke execute on function public.report_stock_item_sums(uuid, uuid, timestamptz, timestamptz) from public, anon, authenticated, service_role;
revoke execute on function public.report_stock_fixes(uuid, uuid, timestamptz, uuid[], jsonb) from public, anon, authenticated, service_role;
revoke execute on function public.report_stock_lines_build(date, date, uuid, uuid, uuid[], jsonb, boolean, integer) from public, anon, authenticated, service_role;
revoke execute on function public.report_stock_lines_core(date, date, uuid, uuid, uuid[], jsonb) from public, anon, authenticated, service_role;
revoke execute on function public.report_stock_inward_core(date, date, uuid, uuid, uuid[], jsonb) from public, anon, authenticated, service_role;
revoke execute on function public.report_stock_outward_core(date, date, uuid, uuid, uuid[], jsonb) from public, anon, authenticated, service_role;
revoke execute on function public.report_stock_net_core(date, date, uuid, uuid, uuid[], jsonb) from public, anon, authenticated, service_role;
