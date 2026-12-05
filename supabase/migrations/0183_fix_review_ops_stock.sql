-- 0183: fixes from the review of the stock and operations code of the 5 Dec 2026 evening pause (reviewer
-- "rv-ops"): stock transfers (0172) and the riders' online log (0179).
--
-- 1. Stock arriving on a transfer sheet was refused when the store it arrives at already had less than its
--    open orders hold (STOCK_BELOW_RESERVED). core.transfer_arrive called apply_stock_change without force,
--    and apply_stock_change refuses any change that leaves the stock below what is held, even one that adds
--    units. So:
--    - a dark store that ran short of an item its customers had ordered (quantity 0, 5 held) could not confirm
--      the 3 the godown sent to fix exactly that: "Confirm receipt" failed and the sheet stayed on the way;
--    - an admin's send is forced (0027, 0172), so the godown is left below what its orders hold whenever it
--      sends held stock; a gap on that sheet could then never be settled "went back to the sender".
--    Units coming in never take anything from an order, so the arrival is now forced (the sending side keeps
--    its own rule: forced for admins, refused for support without force).
-- 2. The online log (Reports > Rider scorecard) counted a rider as online from the "online" switch until the
--    "offline" switch. A rider whose phone died or who closed the app without going offline stayed online in
--    the log for hours or days, while assignment, the busy rule and the no-rider alert count a rider online
--    only when the app was heard from in the last 10 minutes (the app sends the position every 30-60 s while
--    online). Now the log follows the same rule:
--    - when an online rider is heard from again after more than 10 minutes, the gap is logged: offline 10
--      minutes after the last position, online again now (trigger rider_online_log_gap; its WHEN clause is
--      checked in the row update itself, so the location path calls nothing unless there was a gap);
--    - an "offline" switch after such a silence is logged at the silence (last position + 10 minutes);
--    - report_online_log_core ends a rider's last open online stretch 10 minutes after the last position.
--
-- Replaced (latest definitions): core.transfer_arrive (0172), core.rider_online_log_switch (0179, the trigger
-- function), public.report_online_log_core (0179; same signature and result). New: function
-- core.rider_online_log_gap and its trigger rider_online_log_gap on public.rider_locations. No table altered.

-- ---------------------------------------------------------------------------------------------
-- 1. Units arriving on a sheet are never refused
-- ---------------------------------------------------------------------------------------------
-- As 0172, with the arrival forced (adding units never goes below what open orders hold by itself).
create or replace function core.transfer_arrive(p_line_id uuid, p_store_id uuid, p_quantity integer, p_how text, p_note text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  l public.stock_transfer_lines%rowtype;
  v_number text;
  m public.stock_movements%rowtype;
  v_left integer;
  v_take integer;
  v_new uuid;
  b record;
begin
  select * into l from public.stock_transfer_lines where id = p_line_id;
  select transfer_number into v_number from public.stock_transfers where id = l.transfer_id;
  if p_quantity is null or p_quantity <= 0 then
    return null;
  end if;
  perform set_config('ration.batch_skip', 'on', true);
  -- rv-ops (0183): forced, so a store already below what its orders hold can still take the units in.
  perform public.apply_stock_change(p_store_id, l.product_id, p_quantity, 'transfer_in', v_number, p_note, null, true);
  perform set_config('ration.batch_skip', '', true);
  select * into m from public.stock_movements x
   where x.store_id = p_store_id and x.kind = 'transfer_in' and x.reference = v_number and coalesce(x.size_product_id, x.product_id) = l.product_id
   order by x.created_at desc, x.id desc limit 1;
  v_left := m.quantity;
  for b in
    select * from public.stock_transfer_batches where line_id = p_line_id and quantity_left > 0
     order by expiry_date nulls last, received_at, id
     for update
  loop
    exit when v_left <= 0;
    v_take := least(v_left, b.quantity_left);
    if p_how = 'back' and b.from_batch_id is not null and exists (select 1 from public.stock_batches where id = b.from_batch_id) then
      perform public.batch_move(b.from_batch_id, m.id, v_take);
    elsif b.batch_code is not null or b.expiry_date is not null then
      insert into public.stock_batches (store_id, product_id, batch_code, expiry_date, reference, unit_cost, quantity_received, received_at)
      values (p_store_id, m.product_id, b.batch_code, b.expiry_date, b.reference, b.unit_cost, v_take, coalesce(b.received_at, m.created_at))
      returning id into v_new;
      perform public.batch_move(v_new, m.id, v_take);
    else
      perform public.batch_move(public.stock_pool(p_store_id, m.product_id), m.id, v_take);
    end if;
    update public.stock_transfer_batches set quantity_left = quantity_left - v_take where id = b.id;
    v_left := v_left - v_take;
  end loop;
  if v_left > 0 then
    perform public.batch_move(public.stock_pool(p_store_id, m.product_id), m.id, v_left);
  end if;
  return m.id;
end;
$$;
revoke execute on function core.transfer_arrive(uuid, uuid, integer, text, text) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- 2. The online log counts a rider online as the rest of the system does (heard from in 10 minutes)
-- ---------------------------------------------------------------------------------------------
-- As 0179; an "offline" switch after more than 10 minutes without a position is logged at the silence.
create or replace function core.rider_online_log_switch()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and old.is_online and not new.is_online and old.updated_at < new.updated_at - interval '10 minutes' then
    insert into public.rider_online_log (rider_id, online, at) values (new.rider_id, false, old.updated_at + interval '10 minutes');
  else
    insert into public.rider_online_log (rider_id, online) values (new.rider_id, new.is_online);
  end if;
  return null;
end;
$$;

-- An online rider heard from again after more than 10 minutes: offline from 10 minutes after the last
-- position, online again now.
create or replace function core.rider_online_log_gap()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.rider_online_log (rider_id, online, at)
  values (new.rider_id, false, old.updated_at + interval '10 minutes'), (new.rider_id, true, new.updated_at);
  return null;
end;
$$;
create trigger rider_online_log_gap after update of updated_at on public.rider_locations
  for each row when (old.is_online and new.is_online and new.updated_at > old.updated_at + interval '10 minutes')
  execute function core.rider_online_log_gap();
revoke execute on function core.rider_online_log_switch(), core.rider_online_log_gap() from public, anon, authenticated, service_role;

-- As 0179; a rider's last open online stretch ends 10 minutes after the last position (rider_locations).
create or replace function public.report_online_log_core(p_day date default null, p_store_id uuid default null,
                                                         p_exclude uuid[] default null, p_only uuid[] default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_day date := coalesce(p_day, core.ist_today());
  v_from timestamptz := core.ist_day_start(v_day);
  v_to timestamptz := core.ist_day_start(v_day + 1);
  v_store public.stores%rowtype;
begin
  select * into v_store from public.stores
   where kind = 'dark_store' and (p_store_id is null or id = p_store_id)
   order by name, id limit 1;
  if p_store_id is not null and v_store.id is null then
    raise exception 'STORE_NOT_FOUND' using errcode = 'P0001';
  end if;
  return (
    with rd as (
      select p.id from public.profiles p
       where p.role = 'rider' and v_store.id is not null
         and (exists (select 1 from public.store_members m where m.user_id = p.id and m.store_id = v_store.id and m.role = 'delivery')
              or not exists (select 1 from public.store_members m where m.user_id = p.id and m.role = 'delivery'))
    ), sw as (
      select l.rider_id, l.online, l.at, l.id from public.rider_online_log l
       where l.rider_id in (select id from rd) and l.at >= v_from and l.at < v_to
      union all
      -- Each rider's state as the day began.
      select x.rider_id, x.online, v_from, 0 from (
        select distinct on (l.rider_id) l.rider_id, l.online from public.rider_online_log l
         where l.rider_id in (select id from rd) and l.at < v_from order by l.rider_id, l.at desc, l.id desc) x
    ), per as (
      select s.rider_id, s.at as f,
             least(coalesce(lead(s.at) over (partition by s.rider_id order by s.at, s.id), v_to), v_to, now(),
                   -- rv-ops (0183): the open stretch ends when the app was last heard from (+10 minutes).
                   case when lead(s.at) over (partition by s.rider_id order by s.at, s.id) is null
                        then (select rl.updated_at + interval '10 minutes' from public.rider_locations rl where rl.rider_id = s.rider_id) end) as t,
             s.online
        from sw s
    ), hrs as (
      select h, v_from + make_interval(hours => h) as hs, v_from + make_interval(hours => h + 1) as he from generate_series(0, 23) h
    ), cell as (
      select hrs.h, hrs.hs,
             (select count(distinct per.rider_id) from per where per.online and per.f < hrs.he and per.t > hrs.hs) as riders,
             (select coalesce(sum(extract(epoch from least(per.t, hrs.he) - greatest(per.f, hrs.hs))), 0) / 3600.0
                from per where per.online and per.f < hrs.he and per.t > hrs.hs) as avg_online,
             (select count(*) from public.orders o
               where o.store_id = v_store.id and o.created_at >= hrs.hs and o.created_at < hrs.he
                 and o.channel is distinct from 'morning' and o.status <> 'pending_payment'
                 and public.report_order_passes(o.id, p_exclude, p_only)) as orders
        from hrs
    )
    select jsonb_build_object(
      'day', v_day, 'today', core.ist_today(),
      'lists', p_exclude is not null or p_only is not null,
      'store', case when v_store.id is null then null else jsonb_build_object('id', v_store.id, 'name', v_store.name, 'code', v_store.code) end,
      'stores', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'code', s.code) order by s.name, s.id)
                            from public.stores s where s.kind = 'dark_store'), '[]'::jsonb),
      'log_from', (select min(at) from public.rider_online_log),
      'hours', coalesce((select jsonb_agg(jsonb_build_object('hour', c.h, 'starts', c.hs, 'future', c.hs > now(),
                                                            'riders', case when c.hs > now() then null else c.riders end,
                                                            'avg_online', case when c.hs > now() then null else round(c.avg_online::numeric, 1) end,
                                                            'orders', c.orders) order by c.h)
                           from cell c), '[]'::jsonb),
      'totals', (select jsonb_build_object('orders', coalesce(sum(c.orders), 0), 'riders', (select count(distinct rider_id) from per where online and t > f))
                   from cell c))
  );
end;
$$;
revoke execute on function public.report_online_log_core(date, uuid, uuid[], uuid[]) from public, anon, authenticated, service_role;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'ai_service') then
    execute 'revoke execute on function public.report_online_log_core(date, uuid, uuid[], uuid[]) from ai_service';
  end if;
end $$;
