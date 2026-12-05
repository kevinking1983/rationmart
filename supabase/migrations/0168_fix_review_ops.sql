-- 0168: fixes from the review of the business orders, riders and cash code (fixer "rvops", 5 Dec 2026).
--
-- 1. The cash a rider carries into a day (R11 again). 0163 carried "yesterday's cash minus yesterday's
--    handovers": a handover after midnight of the day before's cash cancelled yesterday's evening cash
--    (collect ₹5,000 on day -2 at 20:00, hand it over on day -1 at 01:30, collect ₹4,000 on day -1 at
--    20:00: today carried 0, the rider was not on today's sheet and the handover could not be recorded).
--    Now the carried amount is a running balance, as core.rider_cash_held: all cash collected before the
--    day's start minus all handovers before it, never below 0; on the cash sheet per location as before
--    (the location filter), with the money build's India day boundaries (0161, P7).
-- 2. Console > Stores > Edit saves with an upsert (packages/api admin.stores.upsert). The BEFORE INSERT
--    trigger ran for it as an INSERT and set a shop's auto_assign_riders off, and the update took that
--    value: the box could never be saved on, and any edit of a shop switched it off. Now it is set off
--    only for a truly new shop (no row with that id yet), a location becoming a shop, or a godown.
--
-- Replaced (latest definitions): public.rider_cash_today (0163), public.cash_reconciliation (0163; same
-- signature and columns, so create or replace), public.stores_kind_defaults (0162). No tables altered.

-- ---------------------------------------------------------------------------------------------
-- 1. Cash carried into the day: a running balance
-- ---------------------------------------------------------------------------------------------
-- As 0163, with the carried cash all cash collected before today (India time) minus all handovers before it.
create or replace function public.rider_cash_today()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_day date := (now() at time zone 'Asia/Kolkata')::date;
  v_from timestamptz := (v_day::timestamp at time zone 'Asia/Kolkata');
  v_cash bigint;
  v_upi bigint;
  v_cash_n integer;
  v_upi_n integer;
  v_handed bigint;
  v_carried bigint;
begin
  if public.current_role() <> 'rider' then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select coalesce(sum(p.amount) filter (where p.collected_via = 'cash'), 0), coalesce(sum(p.amount) filter (where p.collected_via = 'upi'), 0),
         count(*) filter (where p.collected_via = 'cash'), count(*) filter (where p.collected_via = 'upi')
    into v_cash, v_upi, v_cash_n, v_upi_n
    from public.payments p
   where p.provider = 'cod' and p.collected_by = auth.uid() and p.collected_at >= v_from;
  v_handed := (select coalesce(sum(h.amount), 0) from public.cash_handovers h where h.rider_id = auth.uid() and h.created_at >= v_from);
  -- rvops (0168, R11 review): everything still with the rider at midnight, however many days back it
  -- was collected or handed over (a handover after midnight of the day before's cash cancelled
  -- yesterday's evening cash when only yesterday was counted).
  v_carried := greatest(0,
    (select coalesce(sum(p.amount), 0) from public.payments p
      where p.provider = 'cod' and p.collected_via = 'cash' and p.collected_by = auth.uid() and p.collected_at < v_from)
    - (select coalesce(sum(h.amount), 0) from public.cash_handovers h where h.rider_id = auth.uid() and h.created_at < v_from));
  return jsonb_build_object(
    'day', v_day,
    'collected_cash', v_cash, 'cash_orders', v_cash_n,
    'collected_upi', v_upi, 'upi_orders', v_upi_n,
    'to_collect', (select coalesce(sum(public.order_cash_to_collect(o.id)), 0) from public.orders o
                    where o.rider_id = auth.uid() and o.status in ('accepted', 'packing', 'ready', 'picked_up', 'out_for_delivery') and o.payment_method = 'cod'),
    'to_collect_orders', (select count(*) from public.orders o
                           where o.rider_id = auth.uid() and o.status in ('accepted', 'packing', 'ready', 'picked_up', 'out_for_delivery') and o.payment_method = 'cod'
                             and public.order_cash_to_collect(o.id) > 0),
    'handed_over', v_handed,
    'carried', v_carried,
    'cash_in_hand', greatest(0, v_carried + v_cash - v_handed));
end;
$$;
revoke execute on function public.rider_cash_today() from public, anon, service_role;
grant execute on function public.rider_cash_today() to authenticated;

-- As 0163, with cash_carried the rider's cash at this location (or all the person's locations) not
-- handed over by the day's start, counted from the beginning (a running balance), never below 0.
create or replace function public.cash_reconciliation(p_day date default null, p_store_id uuid default null)
returns table (rider_id uuid, rider_name text, rider_phone text, orders integer, cash_collected bigint, upi_collected bigint,
               cash_handed_over bigint, cash_due bigint, cash_carried bigint)
language sql stable security definer set search_path = public as $$
  -- money build (0161, P7), kept here: times are compared with the India day's start and end.
  with d0 as (select coalesce(p_day, (now() at time zone 'Asia/Kolkata')::date) as day),
  d as (select d0.day, core.ist_day_start(d0.day) as day_start, core.ist_day_start(d0.day + 1) as day_end from d0),
  coll as (
    select p.collected_by as rider_id, count(*)::integer as orders,
           coalesce(sum(p.amount) filter (where p.collected_via = 'cash'), 0)::bigint as cash,
           coalesce(sum(p.amount) filter (where p.collected_via = 'upi'), 0)::bigint as upi
      from public.payments p join public.orders o on o.id = p.order_id, d
     where p.provider = 'cod' and p.collected_at >= d.day_start and p.collected_at < d.day_end
       and (p_store_id is null or o.store_id = p_store_id) and public.is_location_staff(o.store_id)
     group by p.collected_by
  ),
  hand as (
    select h.rider_id, sum(h.amount)::bigint as amount
      from public.cash_handovers h, d
     where h.created_at >= d.day_start and h.created_at < d.day_end and (p_store_id is null or h.store_id = p_store_id)
       and public.is_location_staff(h.store_id)
     group by h.rider_id
  ),
  -- rvops (0168, R11 review): everything before the day's start, not only the day before (a handover
  -- after midnight of older cash no longer cancels the day before's evening cash).
  prev as (
    select x.rider_id, greatest(0, sum(x.cash))::bigint as amount from (
      select p.collected_by as rider_id, p.amount as cash
        from public.payments p join public.orders o on o.id = p.order_id, d
       where p.provider = 'cod' and p.collected_via = 'cash' and p.collected_at < d.day_start
         and (p_store_id is null or o.store_id = p_store_id) and public.is_location_staff(o.store_id)
      union all
      select h.rider_id, -h.amount
        from public.cash_handovers h, d
       where h.created_at < d.day_start and (p_store_id is null or h.store_id = p_store_id)
         and public.is_location_staff(h.store_id)) x
     group by x.rider_id
    having sum(x.cash) > 0
  )
  select r.id, r.full_name, r.phone, coalesce(c.orders, 0), coalesce(c.cash, 0), coalesce(c.upi, 0), coalesce(h.amount, 0),
         coalesce(v.amount, 0) + coalesce(c.cash, 0) - coalesce(h.amount, 0), coalesce(v.amount, 0)
    from public.profiles r
    left join coll c on c.rider_id = r.id
    left join hand h on h.rider_id = r.id
    left join prev v on v.rider_id = r.id
   where c.rider_id is not null or h.rider_id is not null or v.rider_id is not null
   order by r.full_name;
$$;
revoke execute on function public.cash_reconciliation(date, uuid) from public, anon;
grant execute on function public.cash_reconciliation(date, uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- 2. A shop's "Assign riders automatically" box saved through the Console's upsert
-- ---------------------------------------------------------------------------------------------
-- As 0162: a new shop, or a location becoming a shop, starts with it off; godowns stay off. rvops (0168):
-- an upsert of an existing shop (the Console's Save) runs this as an INSERT first and the update then
-- takes its row, so "new" is checked by the id (only admins and the server write stores, and both see every row).
create or replace function public.stores_kind_defaults()
returns trigger language plpgsql as $$
begin
  if new.kind = 'godown'
     or (new.kind = 'retailer' and tg_op = 'INSERT' and not exists (select 1 from public.stores s where s.id = new.id))
     or (new.kind = 'retailer' and tg_op = 'UPDATE' and old.kind is distinct from 'retailer') then
    new.auto_assign_riders := false;
  end if;
  return new;
end;
$$;
