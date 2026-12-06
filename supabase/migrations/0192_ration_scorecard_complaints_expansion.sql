-- 0192: the monthly ration scorecard, complaints per 100 units sold and the expansion map (next-level review points
-- 153, 155 and 157; owner, 6 Dec 2026: "yes, your suggestion"). Plain counting and fixed rules: nothing here is AI,
-- nothing here changes an order, a product, a supplier or a store by itself; a person reads and decides.
--
-- 1. Point 153, Reports > Monthly ration scorecard. Built on Reports > Usage's weekly cohorts (0080, the same way of
--    counting: a customer's live orders, not cancelled and not waiting for payment, within the filters) and on the 17
--    staple groups (notify_item_groups, 0143; a product's group through its shelf, core.notify_category_groups).
--    Customers only (10-minute, 2-day and morning orders): B2B never counts. public.report_ration_scorecard_core takes
--    Console 2's lists (p_exclude / p_only); public.admin_ration_scorecard is the Console's.
--      (1) of the families whose first order was in a month, how many ordered again in each of the next 12 months;
--      (2) each month, how many of the 17 groups each family that ordered bought from us: 1 to 3 (topping up), 4 to 9
--          (part of the ration), 10 or more (the full monthly ration); a family that bought none of them is shown too.
-- 2. Point 155, Reports > Complaints. Built on support_ticket_items (0017: the items and units each complaint names),
--    the ticket's playbook category for the type, and batches and supplier deliveries for the supplier (the batch the
--    order's sale line took the most units from, 0036 and 0052; its delivery's purchase order, core.batch_supplier
--    from 0130). Units sold: the units on customers' delivered orders (not B2B) in the dates; units complained about:
--    of those, the units a complaint named (the most any one complaint named, so a duplicate ticket is not counted
--    twice), by type: damaged, stale or expired (the freshness promise), wrong item, missing, quality. Per product,
--    per supplier and per store, worst first. A product is above the complaint line when it sold at least
--    complaint_settings.min_sold units (50) and had more than complaint_settings.line_per_100 complaints per 100 sold
--    (2); both in Settings > Reports, logged. The supplier scorecard shows the same figure (its page reads this
--    report). Needs you today (core.needs_you_today, group Stock) gains "N products above the complaint line" (the
--    last 30 days). Nothing automatic: no product is hidden and no supplier stopped.
-- 3. Point 157, where people want us. Customers only (10-minute and 2-day), never B2B. The location check
--    (serving_store, serving_locations; 0141) now notes, when it finds no store for a section, only a rough cell of
--    about 500 m (0.0045 degrees each way), the India day and the section: no person, phone, device or exact spot.
--    One record per cell, day and section, however many times it is checked (out_of_area_checks). Only checks by a
--    visitor or a customer count (not a business, not RATION's people), only inside India, and at most 5,000 new cells
--    a day (so a flood of made-up points cannot fill the table). It starts now, before launch: while "opening soon"
--    hides the stores, every customer's check notes its cell. The Console's map "Where people want us" (Stores) shows
--    them as a heat map for a date range, beside the waitlist spots (open_waitlist, 0139 and 0175; households only)
--    and how busy today's store areas are (today's customer orders in each dark store's and godown's area).
--    public.report_expansion_map_core takes Console 2's lists for those orders; public.admin_expansion_map is the
--    Console's.
--
-- New: tables complaint_settings, out_of_area_checks; functions report_ration_scorecard_core, admin_ration_scorecard,
-- core.complaint_lines, core.complaint_products_above, report_complaints_core, admin_complaints_report,
-- admin_complaint_settings, admin_set_complaint_settings, core.note_out_of_area, report_expansion_map_core,
-- admin_expansion_map; trigger log_setting_change on complaint_settings.
-- Replaced (from their latest definitions): public.serving_store and public.serving_locations (0141: the same answers;
-- now plpgsql, volatile, security definer with search_path public, so a check can note its cell; the stores they read
-- are dark stores and godowns, which everyone may read, so the answers do not change), core.needs_you_today (0188: the
-- complaint line added under Stock, nothing else changed).
-- As in 0062, nothing here runs without a login except the two location checks, which were open before.

-- ---------------------------------------------------------------------------------------------
-- 1. Point 153: the monthly ration scorecard (no AI)
-- ---------------------------------------------------------------------------------------------
-- p_month: any day of the last month shown (this month when none; never a later one); the 12 months up to it.
create or replace function public.report_ration_scorecard_core(p_month date default null, p_store_id uuid default null,
                                                               p_exclude uuid[] default null, p_only uuid[] default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_this date := date_trunc('month', core.ist_today()::timestamp)::date;
  v_last date := least(date_trunc('month', coalesce(p_month, core.ist_today())::timestamp)::date, date_trunc('month', core.ist_today()::timestamp)::date);
  v_first date;
begin
  if v_last < date '2020-01-01' then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  v_first := (v_last - interval '11 months')::date;
  return (
    with lo as (
      -- Customers' live orders (as Reports > Usage counts them), not B2B, in the filters.
      select o.id, o.user_id, date_trunc('month', o.created_at at time zone 'Asia/Kolkata')::date as month
        from public.orders o join public.profiles p on p.id = o.user_id and p.role = 'customer'
       where o.channel is distinct from 'b2b' and o.status not in ('cancelled', 'pending_payment')
         and (p_store_id is null or o.store_id = p_store_id)
         and public.report_order_passes(o.id, p_exclude, p_only)
    ), firsts as (
      select lo.user_id, min(lo.month) as first_month from lo group by lo.user_id
    ), um as (
      select distinct lo.user_id, lo.month from lo
    ), months as (
      select (v_first + make_interval(months => g))::date as month from generate_series(0, 11) g
    ), cg as (
      select * from core.notify_category_groups()
    ), fam as (
      -- Each family that ordered in a month shown, and how many of the staple groups it bought from us that month (an
      -- order whose items all went is still an order: the family counts, with no staples).
      select lo.user_id, lo.month, count(distinct cg.group_key) as groups
        from lo
        left join public.order_items oi on oi.order_id = lo.id and oi.quantity > 0
        left join public.products pr on pr.id = oi.product_id
        left join cg on cg.category_id = pr.category_id
       where lo.month between v_first and v_last
       group by lo.user_id, lo.month
    ), bands as (
      select m.month,
             count(f.user_id) as families,
             count(f.user_id) filter (where f.groups = 0) as none,
             count(f.user_id) filter (where f.groups between 1 and 3) as topping_up,
             count(f.user_id) filter (where f.groups between 4 and 9) as part,
             count(f.user_id) filter (where f.groups >= 10) as full_ration,
             round(avg(f.groups), 1) as avg_groups
        from months m left join fam f on f.month = m.month
       group by m.month
    )
    select jsonb_build_object(
      'month', v_last, 'this_month', v_this, 'months', (select jsonb_agg(m.month order by m.month) from months m),
      'store_id', p_store_id, 'lists', p_exclude is not null or p_only is not null,
      'groups', (select count(*) from public.notify_item_groups),
      -- (1) Month by month: the families whose first order was in it, and how many ordered in each of the next 12
      -- months (null: that month has not begun).
      'cohorts', (select jsonb_agg(jsonb_build_object(
                    'month', m.month,
                    'families', (select count(*) from firsts f where f.first_month = m.month),
                    'again', (select jsonb_agg(case when (m.month + make_interval(months => k))::date > v_this then null
                                                    else (select count(*) from firsts f join um on um.user_id = f.user_id
                                                           where f.first_month = m.month and um.month = (m.month + make_interval(months => k))::date) end
                                               order by k)
                                from generate_series(1, 12) k))
                  order by m.month) from months m),
      -- (2) Each month: the families that ordered, in the three bands (and none of the groups), and the average.
      'bands', (select jsonb_agg(jsonb_build_object('month', b.month, 'families', b.families, 'none', b.none, 'topping_up', b.topping_up,
                                                    'part', b.part, 'full_ration', b.full_ration, 'avg_groups', b.avg_groups)
                                 order by b.month) from bands b)
    )
  );
end;
$$;

create or replace function public.admin_ration_scorecard(p_month date default null, p_store_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform core.require_admin();
  return public.report_ration_scorecard_core(p_month, p_store_id, null, null);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 2. Point 155: complaints per 100 units sold (no AI)
-- ---------------------------------------------------------------------------------------------
create table public.complaint_settings (
  id boolean primary key default true check (id),
  -- Above this many complaints per 100 units sold, a product, supplier or store is highlighted.
  line_per_100 numeric(5, 2) not null default 2 check (line_per_100 > 0 and line_per_100 <= 100),
  -- ...once at least this many units were sold in the dates (fewer say too little).
  min_sold integer not null default 50 check (min_sold between 1 and 100000),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);
insert into public.complaint_settings (id) values (true);
alter table public.complaint_settings enable row level security;  -- read and written through the functions below
revoke all on table public.complaint_settings from public, anon, authenticated, service_role;
create trigger log_setting_change after update on public.complaint_settings
  for each row execute function core.log_setting_change('complaint_settings');
comment on table public.complaint_settings is 'The complaint line (0192, point 155): complaints per 100 units sold above which a product, supplier or store is highlighted, once enough were sold (Console > Settings > Reports).';

-- Every item line of customers' delivered orders in the dates (India days, by delivery; not B2B), with the units sold,
-- the units a complaint named and its type. The supplier only when asked (it reads the stock lines).
create or replace function core.complaint_lines(p_from date, p_to date, p_store_id uuid, p_exclude uuid[], p_only uuid[], p_with_supplier boolean)
returns table (order_id uuid, store_id uuid, product_id uuid, supplier_id uuid, sold integer, complained integer, kind text)
language sql stable security definer set search_path = public as $$
  with it as (
    select oi.id, o.id as order_id, o.store_id, o.order_number, oi.product_id, oi.quantity
      from public.orders o join public.order_items oi on oi.order_id = o.id and oi.quantity > 0
     where o.channel is distinct from 'b2b' and o.status in ('delivered', 'refunded')
       and o.delivered_at >= core.ist_day_start(p_from) and o.delivered_at < core.ist_day_start(p_to + 1)
       and (p_store_id is null or o.store_id = p_store_id)
       and public.report_order_passes(o.id, p_exclude, p_only)
  ), c as (
    -- Each item's complaint: the most units any one complaint named, the type of the first.
    select distinct on (ti.order_item_id) ti.order_item_id,
           max(ti.quantity) over (partition by ti.order_item_id) as units,
           case t.category when 'damaged_item' then 'damaged' when 'freshness' then 'stale' when 'wrong_item' then 'wrong'
                           when 'missing_item' then 'missing' else 'quality' end as kind
      from public.support_ticket_items ti join public.support_tickets t on t.id = ti.ticket_id
     where t.category in ('damaged_item', 'freshness', 'wrong_item', 'missing_item', 'quality')
       and ti.order_item_id in (select it.id from it)
     order by ti.order_item_id, t.created_at, t.id
  )
  select it.order_id, it.store_id, it.product_id,
         case when b.batch_id is not null then core.batch_supplier(b.batch_id) end,
         it.quantity, (case when c.units is null then 0 else least(c.units, it.quantity) end)::int, c.kind
    from it
    left join c on c.order_item_id = it.id
    -- The batch the order's sale line for the item took the most units from (a loose size's line names it).
    left join lateral (
      select a.batch_id
        from public.stock_movements m join public.batch_allocations a on a.movement_id = m.id
       where p_with_supplier and m.reference = it.order_number and m.store_id = it.store_id and m.kind = 'sale'
         and (m.product_id = it.product_id or m.size_product_id = it.product_id)
       group by a.batch_id
       order by abs(sum(a.quantity)) desc, a.batch_id  -- signed like the stock line (- out); by size either way
       limit 1
    ) b on true;
$$;

-- The products above the complaint line in the last 30 days (Needs you today), worst first.
create or replace function core.complaint_products_above(p_store_id uuid default null)
returns table (product_id uuid, sold integer, complained integer, per_100 numeric)
language sql stable security definer set search_path = public as $$
  select l.product_id, sum(l.sold)::int, sum(l.complained)::int, round(100.0 * sum(l.complained) / sum(l.sold), 2)
    from core.complaint_lines(core.ist_today() - 29, core.ist_today(), p_store_id, null, null, false) l
   cross join public.complaint_settings s
   group by l.product_id, s.min_sold, s.line_per_100
  having sum(l.sold) >= s.min_sold and 100.0 * sum(l.complained) / sum(l.sold) > s.line_per_100
   order by 4 desc, 3 desc, 1;
$$;

-- Reports > Complaints: per product, per supplier and per store, worst first (the dates: India days of delivery; the
-- last 30 days when none). p_exclude / p_only: Console 2's lists.
create or replace function public.report_complaints_core(p_from date default null, p_to date default null, p_store_id uuid default null,
                                                         p_exclude uuid[] default null, p_only uuid[] default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_to date := coalesce(p_to, core.ist_today());
  v_from date := coalesce(p_from, coalesce(p_to, core.ist_today()) - 29);
  s public.complaint_settings%rowtype;
begin
  if v_from > v_to or v_to - v_from > 366 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  select * into s from public.complaint_settings where id;
  return (
    with l as (
      select * from core.complaint_lines(v_from, v_to, p_store_id, p_exclude, p_only, true)
    ), g as (
      -- One row per product, supplier and store, with the units by type.
      select 'product' as by, l.product_id::text as key, sum(l.sold)::int as sold, sum(l.complained)::int as complained,
             count(distinct l.order_id) filter (where l.complained > 0) as orders,
             coalesce(sum(l.complained) filter (where l.kind = 'damaged'), 0)::int as damaged,
             coalesce(sum(l.complained) filter (where l.kind = 'stale'), 0)::int as stale,
             coalesce(sum(l.complained) filter (where l.kind = 'wrong'), 0)::int as wrong,
             coalesce(sum(l.complained) filter (where l.kind = 'missing'), 0)::int as missing,
             coalesce(sum(l.complained) filter (where l.kind = 'quality'), 0)::int as quality
        from l group by l.product_id
      union all
      select 'supplier', l.supplier_id::text, sum(l.sold)::int, sum(l.complained)::int,
             count(distinct l.order_id) filter (where l.complained > 0),
             coalesce(sum(l.complained) filter (where l.kind = 'damaged'), 0)::int, coalesce(sum(l.complained) filter (where l.kind = 'stale'), 0)::int,
             coalesce(sum(l.complained) filter (where l.kind = 'wrong'), 0)::int, coalesce(sum(l.complained) filter (where l.kind = 'missing'), 0)::int,
             coalesce(sum(l.complained) filter (where l.kind = 'quality'), 0)::int
        from l group by l.supplier_id
      union all
      select 'store', l.store_id::text, sum(l.sold)::int, sum(l.complained)::int,
             count(distinct l.order_id) filter (where l.complained > 0),
             coalesce(sum(l.complained) filter (where l.kind = 'damaged'), 0)::int, coalesce(sum(l.complained) filter (where l.kind = 'stale'), 0)::int,
             coalesce(sum(l.complained) filter (where l.kind = 'wrong'), 0)::int, coalesce(sum(l.complained) filter (where l.kind = 'missing'), 0)::int,
             coalesce(sum(l.complained) filter (where l.kind = 'quality'), 0)::int
        from l group by l.store_id
    ), r as (
      select g.*, round(100.0 * g.complained / nullif(g.sold, 0), 2) as per_100,
             g.sold >= s.min_sold and 100.0 * g.complained / nullif(g.sold, 0) > s.line_per_100 as above
        from g
    ), j as (
      select r.by, r.key, r.sold, r.complained, r.per_100, coalesce(r.above, false) as above,
             jsonb_build_object('sold', r.sold, 'complained', r.complained, 'orders', r.orders, 'per_100', r.per_100, 'above', coalesce(r.above, false),
                                'types', jsonb_build_object('damaged', r.damaged, 'stale', r.stale, 'wrong', r.wrong, 'missing', r.missing, 'quality', r.quality)) as fig
        from r
    )
    select jsonb_build_object(
      'from', v_from, 'to', v_to, 'store_id', p_store_id, 'lists', p_exclude is not null or p_only is not null,
      'line_per_100', s.line_per_100, 'min_sold', s.min_sold,
      'totals', (select jsonb_build_object('sold', coalesce(sum(l.sold), 0), 'complained', coalesce(sum(l.complained), 0),
                                           'per_100', round(100.0 * sum(l.complained) / nullif(sum(l.sold), 0), 2),
                                           'products_sold', count(distinct l.product_id),
                                           'types', jsonb_build_object(
                                             'damaged', coalesce(sum(l.complained) filter (where l.kind = 'damaged'), 0),
                                             'stale', coalesce(sum(l.complained) filter (where l.kind = 'stale'), 0),
                                             'wrong', coalesce(sum(l.complained) filter (where l.kind = 'wrong'), 0),
                                             'missing', coalesce(sum(l.complained) filter (where l.kind = 'missing'), 0),
                                             'quality', coalesce(sum(l.complained) filter (where l.kind = 'quality'), 0)))
                    from l),
      'products_above', (select count(*) from j where j.by = 'product' and j.above),
      -- Products with a complaint (the worst 300), worst first: above the line, then complaints per 100, then units.
      'products', coalesce((select jsonb_agg(z.fig || jsonb_build_object('product_id', p.id, 'name', p.name, 'unit_label', p.unit_label, 'item_code', p.item_code)
                                            order by z.above desc, z.per_100 desc nulls last, z.complained desc, p.name)
                              from (select * from j where j.by = 'product' and j.complained > 0
                                     order by j.above desc, j.per_100 desc nulls last, j.complained desc limit 300) z
                              join public.products p on p.id = z.key::uuid), '[]'::jsonb),
      -- Every supplier the sold units came from ("No supplier on record": stock added by hand), worst first.
      'suppliers', coalesce((select jsonb_agg(j.fig || jsonb_build_object('supplier_id', sp.id, 'name', coalesce(sp.name, 'No supplier on record'))
                                             order by j.above desc, j.per_100 desc nulls last, j.complained desc, sp.name nulls last)
                               from j left join public.suppliers sp on sp.id = j.key::uuid where j.by = 'supplier'), '[]'::jsonb),
      'stores', coalesce((select jsonb_agg(j.fig || jsonb_build_object('store_id', st.id, 'name', st.name, 'code', st.code)
                                          order by j.above desc, j.per_100 desc nulls last, j.complained desc, st.name)
                            from j join public.stores st on st.id = j.key::uuid where j.by = 'store'), '[]'::jsonb)
    )
  );
end;
$$;

create or replace function public.admin_complaints_report(p_from date default null, p_to date default null, p_store_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform core.require_admin();
  return public.report_complaints_core(p_from, p_to, p_store_id, null, null);
end;
$$;

create or replace function public.admin_complaint_settings()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform core.require_admin();
  return (select jsonb_build_object('line_per_100', s.line_per_100, 'min_sold', s.min_sold, 'updated_at', s.updated_at,
                                    'updated_by_name', (select coalesce(p.full_name, p.phone) from public.profiles p where p.id = s.updated_by))
            from public.complaint_settings s where s.id);
end;
$$;

create or replace function public.admin_set_complaint_settings(p_line_per_100 numeric, p_min_sold integer)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  perform core.require_admin();
  if p_line_per_100 is null or p_line_per_100 <= 0 or p_line_per_100 > 100 or p_min_sold is null or p_min_sold not between 1 and 100000 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  update public.complaint_settings
     set line_per_100 = round(p_line_per_100, 2), min_sold = p_min_sold, updated_by = auth.uid(), updated_at = now()
   where id and (line_per_100, min_sold) is distinct from (round(p_line_per_100, 2), p_min_sold);
  return public.admin_complaint_settings();
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 3. Point 157: where people want us (no AI)
-- ---------------------------------------------------------------------------------------------
-- One record per rough cell, India day and section where a location check found no store. A cell is about 500 m:
-- floor(lat / 0.0045) and floor(lng / 0.0045). Nothing about who checked or the exact spot.
create table public.out_of_area_checks (
  day date not null,
  section text not null check (section in ('ten_min', 'two_day')),
  cell_lat integer not null,
  cell_lng integer not null,
  primary key (day, section, cell_lat, cell_lng)
);
alter table public.out_of_area_checks enable row level security;  -- written and read through the functions below
revoke all on table public.out_of_area_checks from public, anon, authenticated, service_role;
comment on table public.out_of_area_checks is 'Where people want us (0192, point 157): a rough cell of about 500 m (0.0045 degrees), the India day and the section (10-minute or 2-day) of a customer''s location check that found no store. Nothing personal: no person, phone, device or exact spot.';

-- Notes the cell of a check that found no store for the sections given. Never stops the check itself.
create or replace function core.note_out_of_area(p_lat double precision, p_lng double precision, p_sections text[])
returns void language plpgsql volatile security definer set search_path = public as $$
declare
  v_day date := core.ist_today();
begin
  if p_lat is null or p_lng is null or coalesce(cardinality(p_sections), 0) = 0
     -- Inside India only (a made-up point elsewhere says nothing about where to open).
     or p_lat not between 6 and 37.5 or p_lng not between 68 and 98 then
    return;
  end if;
  -- Customers only: a visitor, or a household account; never a business or RATION's own people.
  if auth.uid() is not null and (coalesce((select p.role::text from public.profiles p where p.id = auth.uid()), 'customer') <> 'customer'
                                 or exists (select 1 from public.business_profiles b where b.user_id = auth.uid())) then
    return;
  end if;
  -- At most 5,000 new cells a day.
  if (select count(*) from public.out_of_area_checks where day = v_day) >= 5000 then
    return;
  end if;
  insert into public.out_of_area_checks (day, section, cell_lat, cell_lng)
  select v_day, s, floor(p_lat / 0.0045)::int, floor(p_lng / 0.0045)::int
    from unnest(p_sections) s where s in ('ten_min', 'two_day')
  on conflict do nothing;
exception when others then
  -- A read-only call or anything else: the check answers as before, without its note.
  return;
end;
$$;

-- As 0141, the same answers; a check that finds no dark store notes its cell (10-minute).
create or replace function public.serving_store(lat double precision, lng double precision)
returns table (
  id uuid, name text, code text, is_open boolean, promised_minutes integer,
  min_order_amount bigint, delivery_fee bigint, free_delivery_above bigint,
  opens_at time, closes_at time, distance_m double precision
)
language plpgsql volatile security definer set search_path = public
as $$
begin
  return query
  select s.id, s.name, s.code, s.is_open, s.promised_minutes,
         (f.r->>'legacy_min_order_amount')::bigint, (f.r->>'legacy_delivery_fee')::bigint, (f.r->>'legacy_free_delivery_above')::bigint,
         s.opens_at, s.closes_at,
         extensions.st_distance(s.location, extensions.st_point(serving_store.lng, serving_store.lat)::extensions.geography)
  from public.find_serving_store(serving_store.lat, serving_store.lng) s
  cross join lateral (select public.pricing_fee_rules(array[s.id])->0 as r) f
  where s.id is not null;
  if not found then
    perform core.note_out_of_area(serving_store.lat, serving_store.lng, array['ten_min']);
  end if;
end;
$$;

-- As 0141, the same answers; the sections with no location here note the cell.
create or replace function public.serving_locations(p_lat double precision, p_lng double precision)
returns table (
  channel text, id uuid, name text, code text, kind text, is_open boolean, promised_minutes integer,
  min_order_amount bigint, delivery_fee bigint, free_delivery_above bigint,
  opens_at time, closes_at time, distance_m double precision
)
language plpgsql volatile security definer set search_path = public
as $$
declare
  v_found text[];
begin
  return query
  select public.channel_of(s.kind), s.id, s.name, s.code, s.kind, s.is_open, s.promised_minutes,
         (f.r->>'legacy_min_order_amount')::bigint, (f.r->>'legacy_delivery_fee')::bigint, (f.r->>'legacy_free_delivery_above')::bigint,
         s.opens_at, s.closes_at,
         extensions.st_distance(s.location, extensions.st_point(p_lng, p_lat)::extensions.geography)
    from unnest(array['dark_store', 'godown']) k
    cross join lateral public.find_serving_location(k, p_lat, p_lng) s
    cross join lateral (select public.pricing_fee_rules(array[s.id])->0 as r) f
   where s.id is not null;
  select coalesce(array_agg(public.channel_of(k)), '{}') into v_found
    from unnest(array['dark_store', 'godown']) k
   where (public.find_serving_location(k, p_lat, p_lng)).id is not null;
  if cardinality(v_found) < 2 then
    perform core.note_out_of_area(p_lat, p_lng, array(select x from unnest(array['ten_min', 'two_day']) x where not (x = any (v_found))));
  end if;
end;
$$;

-- The map "Where people want us": the cells in the dates (India days), the waitlist spots of households who signed up
-- in them, and today's customer orders in each dark store's and godown's area (the orders follow Console 2's lists).
create or replace function public.report_expansion_map_core(p_from date default null, p_to date default null,
                                                            p_exclude uuid[] default null, p_only uuid[] default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_today date := core.ist_today();
  v_to date := coalesce(p_to, core.ist_today());
  v_from date := coalesce(p_from, coalesce(p_to, core.ist_today()) - 29);
begin
  if v_from > v_to or v_to - v_from > 366 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  return (
    with c as (
      select x.cell_lat, x.cell_lng, count(distinct x.day) as days,
             count(*) filter (where x.section = 'ten_min') as ten_min, count(*) filter (where x.section = 'two_day') as two_day
        from public.out_of_area_checks x
       where x.day between v_from and v_to
       group by x.cell_lat, x.cell_lng
    ), w as (
      select w.lat, w.lng, w.created_at, w.open_message is not null or w.open_store_id is not null as told
        from public.open_waitlist w
       where not w.for_business and w.lat is not null and w.lng is not null
         and w.created_at >= core.ist_day_start(v_from) and w.created_at < core.ist_day_start(v_to + 1)
    ), st as (
      select s.id, s.name, s.code, s.kind, s.lat, s.lng,
             extensions.st_asgeojson(coalesce(s.service_area, extensions.st_buffer(s.location, s.service_radius_m)), 5)::jsonb as area,
             (select count(*) from public.orders o
               where o.store_id = s.id and o.channel is distinct from 'b2b' and o.status not in ('cancelled', 'pending_payment')
                 and o.created_at >= core.ist_day_start(v_today) and public.report_order_passes(o.id, p_exclude, p_only)) as orders_today
        from public.stores s
       where s.kind in ('dark_store', 'godown') and not coalesce(s.is_demo, false) and s.location is not null
    )
    select jsonb_build_object(
      'from', v_from, 'to', v_to, 'today', v_today, 'lists', p_exclude is not null or p_only is not null,
      'cell_degrees', 0.0045,
      -- Each cell by its centre, with the days someone checked it and found no store, per section (the busiest 5,000).
      'cells', coalesce((select jsonb_agg(jsonb_build_object('lat', round(((z.cell_lat + 0.5) * 0.0045)::numeric, 5), 'lng', round(((z.cell_lng + 0.5) * 0.0045)::numeric, 5),
                                                             'days', z.days, 'ten_min', z.ten_min, 'two_day', z.two_day) order by z.days desc, z.cell_lat, z.cell_lng)
                           from (select * from c order by c.days desc, c.cell_lat, c.cell_lng limit 5000) z), '[]'::jsonb),
      'totals', (select jsonb_build_object('cells', count(*), 'ten_min', coalesce(sum(c.ten_min), 0), 'two_day', coalesce(sum(c.two_day), 0)) from c),
      -- Households on the waitlist: the spot only (no name or phone), and whether a store's opening has told them.
      'waitlist', coalesce((select jsonb_agg(jsonb_build_object('lat', w.lat, 'lng', w.lng, 'at', w.created_at, 'told', w.told) order by w.created_at) from w), '[]'::jsonb),
      'stores', coalesce((select jsonb_agg(jsonb_build_object('id', st.id, 'name', st.name, 'code', st.code, 'kind', st.kind, 'lat', st.lat, 'lng', st.lng,
                                                              'area', st.area, 'orders_today', st.orders_today) order by st.kind, st.code) from st), '[]'::jsonb)
    )
  );
end;
$$;

create or replace function public.admin_expansion_map(p_from date default null, p_to date default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform core.require_admin();
  return public.report_expansion_map_core(p_from, p_to, null, null);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 4. Needs you today: the complaint line (as 0188, one block added under Stock)
-- ---------------------------------------------------------------------------------------------
create or replace function core.needs_you_today(p_store_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_now timestamptz := now();
  v_today date := core.ist_today();
  v_lines jsonb := '[]'::jsonb;
  n integer;
  v_oldest timestamptz;
  v_amount bigint;
  v_store uuid;
  v_items jsonb;
begin
  -- ===================================================================== Money
  -- Refunds the gateway could not make (six errors, or cancelled by it): Support > Failed refunds lists them first.
  select count(*), min(r.updated_at), sum(r.amount) into n, v_oldest, v_amount
    from public.refunds r join public.payments p on p.id = r.payment_id join public.orders o on o.id = p.order_id
   where r.status = 'failed' and (p_store_id is null or o.store_id = p_store_id);
  if n > 0 then
    v_lines := v_lines || jsonb_build_object('group', 'money', 'key', 'refunds_failed', 'count', n, 'oldest_at', v_oldest, 'amount', v_amount,
                                             'href', '/support/refunds');
  end if;
  -- Customers' dues (failed or refused deliveries) still open: Orders > At the door, dues.
  select count(*), min(d.created_at), sum(d.owed) into n, v_oldest, v_amount
    from public.customer_dues d join public.orders o on o.id = d.order_id
   where d.status = 'open' and d.owed > 0 and (p_store_id is null or o.store_id = p_store_id);
  if n > 0 then
    v_lines := v_lines || jsonb_build_object('group', 'money', 'key', 'dues_open', 'count', n, 'oldest_at', v_oldest, 'amount', v_amount,
                                             'href', '/orders/door#dues');
  end if;
  -- B2B prices held by the move check (more than the setting's 30 %): Inventory > B2B prices, Waiting for you.
  select count(*), min(h.created_at) into n, v_oldest
    from public.b2b_price_holds h
   where h.status = 'pending' and (p_store_id is null or h.store_id = p_store_id);
  if n > 0 then
    v_lines := v_lines || jsonb_build_object('group', 'money', 'key', 'b2b_prices_held', 'count', n, 'oldest_at', v_oldest,
                                             'href', '/inventory/b2b-prices');
  end if;
  -- Cash handovers not confirmed in time: the rider's (in the app) and the admin's (cash a store handed over).
  select count(*), min((w.details->>'at')::timestamptz), sum((w.details->>'amount')::bigint) into n, v_oldest, v_amount
    from core.cash_alerts_wanted(v_now) w
   where w.what in ('rider_unconfirmed', 'admin_unconfirmed') and (p_store_id is null or w.store_id = p_store_id);
  if n > 0 then
    v_lines := v_lines || jsonb_build_object('group', 'money', 'key', 'cash_unconfirmed', 'count', n, 'oldest_at', v_oldest, 'amount', v_amount,
                                             'href', '/ops/cash?view=unconfirmed');
  end if;
  -- Cash above the rider limit, or above a store's alert amount; waiting since its alert opened.
  select count(*), min(a.opened_at) into n, v_oldest
    from core.cash_alerts_wanted(v_now) w
    left join public.console_alerts a on a.kind = 'cash' and a.closed_at is null and a.details->>'what' = w.what and a.details->>'key' = w.key
   where w.what in ('rider_limit', 'store_amount') and (p_store_id is null or w.store_id = p_store_id);
  if n > 0 then
    v_lines := v_lines || jsonb_build_object('group', 'money', 'key', 'cash_over', 'count', n, 'oldest_at', v_oldest,
                                             'href', '/ops/cash?view=over');
  end if;

  -- ===================================================================== Orders and delivery
  select count(*), min(a.created_at) into n, v_oldest
    from public.support_approvals a join public.support_tickets t on t.id = a.ticket_id left join public.orders o on o.id = t.order_id
   where a.status = 'pending' and a.kind in ('refund', 'missing_items') and (p_store_id is null or o.store_id = p_store_id);
  if n > 0 then
    v_lines := v_lines || jsonb_build_object('group', 'orders', 'key', 'approvals', 'count', n, 'oldest_at', v_oldest,
                                             'href', '/support/approvals?view=refunds');
  end if;
  select count(*), min(a.created_at) into n, v_oldest
    from public.support_approvals a join public.support_tickets t on t.id = a.ticket_id left join public.orders o on o.id = t.order_id
   where a.status = 'pending' and a.kind = 'failed_delivery' and (p_store_id is null or o.store_id = p_store_id);
  if n > 0 then
    v_lines := v_lines || jsonb_build_object('group', 'orders', 'key', 'failed_deliveries', 'count', n, 'oldest_at', v_oldest,
                                             'href', '/support/approvals?view=failed_delivery');
  end if;
  -- B2B orders the shop has not confirmed: the answer is due within 30 minutes, or late (cancelled by the
  -- 5-minute job once past it).
  select count(*), min(o.created_at) into n, v_oldest
    from public.orders o
   where o.status = 'awaiting_confirmation' and o.channel = 'b2b' and o.respond_by < v_now + interval '30 minutes'
     and (p_store_id is null or o.store_id = p_store_id);
  if n > 0 then
    v_lines := v_lines || jsonb_build_object('group', 'orders', 'key', 'b2b_late', 'count', n, 'oldest_at', v_oldest,
                                             'href', '/orders/history?view=b2b_waiting');
  end if;

  -- ===================================================================== Stock
  -- Low stock: the open alerts. "Open" goes to the store with the most (or the store asked for).
  select count(*), min(a.opened_at) into n, v_oldest
    from public.console_alerts a
   where a.kind = 'low_stock' and a.closed_at is null and (p_store_id is null or a.store_id = p_store_id);
  if n > 0 then
    select a.store_id into v_store from public.console_alerts a
     where a.kind = 'low_stock' and a.closed_at is null and a.store_id is not null and (p_store_id is null or a.store_id = p_store_id)
     group by a.store_id order by count(*) desc, min(a.opened_at) limit 1;
    v_lines := v_lines || jsonb_build_object('group', 'stock', 'key', 'low_stock', 'count', n, 'oldest_at', v_oldest,
                                             'href', '/inventory/levels' || coalesce('?store=' || v_store, ''));
  end if;
  -- (Built on the forecast build's 0188 definition, which kept the messages build's 0186 line; all its lines are kept.)
  -- forecast build (0188, point 144): items falling short before the supplier can deliver (booked mornings plus
  -- the forecast, or the 28-day average, pass stock plus what is on order within the lead time): the item, the
  -- store and the shortfall of the five largest; "Open" goes to the "what to buy" list of the store with the most.
  select coalesce(jsonb_agg(jsonb_build_object('store_id', f.store_id, 'store_code', s.code, 'name', f.name, 'unit_label', f.unit_label, 'short_by', f.short_by)
                            order by f.short_by desc, f.name, s.code), '[]'::jsonb)
    into v_items
    from core.falling_short(p_store_id) f join public.stores s on s.id = f.store_id;
  n := jsonb_array_length(v_items);
  if n > 0 then
    select (e->>'store_id')::uuid into v_store from jsonb_array_elements(v_items) e
     group by 1 order by count(*) desc, sum((e->>'short_by')::int) desc limit 1;
    v_lines := v_lines || jsonb_build_object('group', 'stock', 'key', 'falling_short', 'count', n, 'oldest_at', null,
                                             'items', (select jsonb_agg(e - 'store_id' order by k) from jsonb_array_elements(v_items) with ordinality x(e, k) where k <= 5),
                                             'href', '/buying/suggestions?view=short&store=' || v_store);
  end if;
  -- reports build (0192, point 155): products above the complaint line in the last 30 days (Settings > Reports >
  -- Complaint line); "Open" goes to Reports > Complaints. Nothing is hidden or stopped by itself: a person decides.
  select count(*) into n from core.complaint_products_above(p_store_id);
  if n > 0 then
    v_lines := v_lines || jsonb_build_object('group', 'stock', 'key', 'complaints_above', 'count', n, 'oldest_at', null,
                                             'href', '/reports/complaints' || coalesce('?store=' || p_store_id, ''));
  end if;
  -- Supplier orders due (expected today or before) and not received; waiting since the expected day began.
  select count(*), core.ist_day_start(min(po.expected_at)) into n, v_oldest
    from public.purchase_orders po
   where po.status in ('sent', 'partly_received') and po.expected_at <= v_today and (p_store_id is null or po.store_id = p_store_id);
  if n > 0 then
    v_lines := v_lines || jsonb_build_object('group', 'stock', 'key', 'purchase_orders', 'count', n, 'oldest_at', v_oldest,
                                             'href', '/buying/orders?view=due' || coalesce('&store=' || p_store_id, ''));
  end if;
  -- Transfer sheets sent and not received yet (from or to the store).
  select count(*), min(t.sent_at) into n, v_oldest
    from public.stock_transfers t
   where t.status = 'on_the_way' and (p_store_id is null or p_store_id in (t.from_store_id, t.to_store_id));
  if n > 0 then
    v_lines := v_lines || jsonb_build_object('group', 'stock', 'key', 'transfers_on_the_way', 'count', n, 'oldest_at', v_oldest,
                                             'href', '/stock/transfers?view=on_the_way' || coalesce('&store=' || p_store_id, ''));
  end if;
  -- Transfer lines received short, not settled yet.
  select count(*), min(g.received_at) into n, v_oldest
    from core.transfer_open_gaps() g
   where p_store_id is null or p_store_id in (g.from_store_id, g.to_store_id);
  if n > 0 then
    v_lines := v_lines || jsonb_build_object('group', 'stock', 'key', 'transfer_gaps', 'count', n, 'oldest_at', v_oldest,
                                             'href', '/stock/transfers?view=gaps' || coalesce('&store=' || p_store_id, ''));
  end if;
  -- Items found out of stock while packing (the register said they were there): Stock checks, to recount.
  select count(*), min(f.created_at) into n, v_oldest
    from public.pick_failures f
   where f.kind = 'out_of_stock' and f.resolved_at is null and (p_store_id is null or f.store_id = p_store_id);
  if n > 0 then
    select f.store_id into v_store from public.pick_failures f
     where f.kind = 'out_of_stock' and f.resolved_at is null and (p_store_id is null or f.store_id = p_store_id)
     group by f.store_id order by count(*) desc, min(f.created_at) limit 1;
    v_lines := v_lines || jsonb_build_object('group', 'stock', 'key', 'packing_mismatch', 'count', n, 'oldest_at', v_oldest,
                                             'href', '/stock/checks?view=out_of_stock&store=' || v_store);
  end if;

  -- ===================================================================== Customers
  select count(*), min(t.created_at) into n, v_oldest
    from public.support_tickets t left join public.orders o on o.id = t.order_id
   where t.status not in ('resolved', 'closed') and t.first_response_at is null and t.first_response_due < v_now
     and (p_store_id is null or coalesce(t.store_id, o.store_id) = p_store_id);
  if n > 0 then
    v_lines := v_lines || jsonb_build_object('group', 'customers', 'key', 'tickets_overdue', 'count', n, 'oldest_at', v_oldest,
                                             'href', '/support?view=overdue');
  end if;
  -- messages build (0186, point 150): messages of the last 24 hours that reached no phone and went by no SMS
  -- (core.message_not_reached): Admin > Notifications > Messages in Account lists them.
  select count(*), min(x.planned_at) into n, v_oldest
    from public.notify_sends x
   where x.planned_at >= v_now - interval '24 hours' and (x.status in ('failed', 'dropped') or x.sms = 'failed')
     and core.message_not_reached(x.kind, x.status, x.error, x.sms) and (p_store_id is null or x.store_id = p_store_id);
  if n > 0 then
    v_lines := v_lines || jsonb_build_object('group', 'customers', 'key', 'messages_not_reached', 'count', n, 'oldest_at', v_oldest,
                                             'href', '/notifications?view=not_reached');
  end if;

  -- ===================================================================== Stores
  -- Paused now by the busy rule, worked out as the Store log's busy section shows it (core.store_busy; the last
  -- written state can be stale until something asks again). Since when: the last written change, when it is this.
  select count(*), min(case when w.state = b.state then w.since end) into n, v_oldest
    from public.stores s cross join lateral core.store_busy(s.id) b
    left join public.store_busy_now w on w.store_id = s.id
   where s.kind = 'dark_store' and b.state in ('paused_busy', 'paused_no_riders') and (p_store_id is null or s.id = p_store_id);
  if n > 0 then
    v_lines := v_lines || jsonb_build_object('group', 'stores', 'key', 'paused_stores', 'count', n, 'oldest_at', v_oldest,
                                             'href', '/stores/log?view=paused' || coalesce('&store=' || p_store_id, '') || '#busy');
  end if;

  -- ===================================================================== Checks (they belong to no store)
  if p_store_id is null then
    -- Pricing and margins: the city-wide values still marked "to review" (no row yet counts as to review, as
    -- the page shows it).
    select count(*), min(v.updated_at) into n, v_oldest
      from public.pricing_keys k left join public.pricing_values v on v.key = k.key and v.store_id is null
     where coalesce(v.to_review, true);
    if n > 0 then
      v_lines := v_lines || jsonb_build_object('group', 'checks', 'key', 'pricing_to_review', 'count', n, 'oldest_at', v_oldest,
                                               'href', '/pricing?view=to_review');
    end if;
    -- Account deletions past their date (the hourly job is two hours late, or something is still open) or a
    -- delivery partner's, which an admin deletes.
    select count(*), min(coalesce(d.erase_after, d.requested_at)) into n, v_oldest
      from public.account_deletions d
     where d.status = 'waiting' and (d.erase_after is null or d.erase_after < v_now - interval '2 hours');
    if n > 0 then
      v_lines := v_lines || jsonb_build_object('group', 'checks', 'key', 'deletions_stuck', 'count', n, 'oldest_at', v_oldest,
                                               'href', '/people/deletions?view=late');
    end if;
    -- Catalogue pages Cloudflare has not forgotten after the speed settings' minutes (only once a token was
    -- seen, as the purge alert: without one the pages expire after 5 minutes by themselves).
    select count(*), min(c.queued_at) into n, v_oldest
      from public.catalog_purges c cross join public.speed_settings s cross join public.catalog_purge_state st
     where c.status = 'waiting' and c.queued_at < v_now - make_interval(mins => s.purge_alert_minutes) and st.token_seen_at is not null;
    if n > 0 then
      v_lines := v_lines || jsonb_build_object('group', 'checks', 'key', 'purges_stuck', 'count', n, 'oldest_at', v_oldest,
                                               'href', '/reports/speed#purge');
    end if;
  end if;

  return v_lines;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 5. Grants (as in 0062: nothing without a login; the cores only for the database owner, Console 2)
-- ---------------------------------------------------------------------------------------------
revoke execute on function core.complaint_lines(date, date, uuid, uuid[], uuid[], boolean), core.complaint_products_above(uuid),
  core.note_out_of_area(double precision, double precision, text[])
  from public, anon, authenticated, service_role;
revoke execute on function public.report_ration_scorecard_core(date, uuid, uuid[], uuid[]),
  public.report_complaints_core(date, date, uuid, uuid[], uuid[]),
  public.report_expansion_map_core(date, date, uuid[], uuid[])
  from public, anon, authenticated, service_role;
revoke execute on function public.admin_ration_scorecard(date, uuid), public.admin_complaints_report(date, date, uuid),
  public.admin_complaint_settings(), public.admin_set_complaint_settings(numeric, integer), public.admin_expansion_map(date, date)
  from public, anon, service_role;
grant execute on function public.admin_ration_scorecard(date, uuid), public.admin_complaints_report(date, date, uuid),
  public.admin_complaint_settings(), public.admin_set_complaint_settings(numeric, integer), public.admin_expansion_map(date, date)
  to authenticated;
-- serving_store and serving_locations stay open to visitors, as before (now with their owner's rights: listed in
-- supabase/tests/no-login.sql).
grant execute on function public.serving_store(double precision, double precision), public.serving_locations(double precision, double precision)
  to anon, authenticated, service_role;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'ai_service') then
    execute 'revoke execute on function public.report_ration_scorecard_core(date, uuid, uuid[], uuid[]) from ai_service';
    execute 'revoke execute on function public.report_complaints_core(date, date, uuid, uuid[], uuid[]) from ai_service';
    execute 'revoke execute on function public.report_expansion_map_core(date, date, uuid[], uuid[]) from ai_service';
  end if;
end $$;
