-- 0182 (review rv-money2, 5 Dec 2026 evening): fixes in the money builds of this pause. Fixed rules, nothing AI.
--
-- Rider cash at the stores (0171, cash build) counted every rider handover ever recorded as cash "still at the
-- store". Stores had no way to record handing cash to the admin before 0171, so on a system with history every
-- store showed all its past rider cash as still there (e.g. a month of Rs 1,000 a day: Rs 30,000 at the store), and
-- the timed job opened "store_late" and "store_amount" alerts for every such store at once (Dashboard > Alerts,
-- Needs you today), which only fake "handed to the admin" records could close. The rider's side already starts
-- from this build: handovers recorded before it are not asked (cash_handovers.rider_confirm is false for exactly
-- those, true for every one since). The store's side now starts there too: a store's "received from riders" counts
-- the handovers recorded from 0171 on (rider_confirm), in core.store_cash_at (the "never more than the store
-- holds" check), the Ops > Cash figures (cash_overview) and the alerts (core.cash_alerts_wanted). The riders' own
-- cash (collected minus handed over) is unchanged.
--
-- Replaced (latest definitions in brackets): core.store_cash_at (0171), public.cash_overview (0171),
-- core.cash_alerts_wanted (0171). Grants as 0171 (replacing keeps them; stated again below).

-- As 0171, counting the handovers recorded from 0171 on (rv-money2).
create or replace function core.store_cash_at(p_store_id uuid)
returns bigint language sql stable security definer set search_path = public as $$
  select coalesce((select sum(h.amount) from public.cash_handovers h where h.store_id = p_store_id and h.rider_confirm), 0)::bigint  -- rv-money2: from 0171 on
       - coalesce((select sum(coalesce(s.admin_amount, s.amount)) from public.store_cash_handovers s where s.store_id = p_store_id), 0)::bigint;
$$;

-- As 0171, with a store's rider cash counted from 0171 on (rv-money2: h.rider_confirm, marked below).
create or replace function public.cash_overview(p_store_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  r public.cash_rules%rowtype := core.cash_rules();
  v_admin boolean := public.is_admin();
  v_rider_cut timestamptz := now() - make_interval(hours => r.rider_handover_hours);
  v_store_cut timestamptz := now() - make_interval(hours => r.store_handover_hours);
begin
  if not (v_admin or public.current_role() = 'store_staff') then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'rules', to_jsonb(r) - 'id' - 'updated_by' - 'updated_at',
    -- Per store: received from riders, handed to the admin (and how much of it the admin confirmed), still there.
    'stores', coalesce((
      select jsonb_agg(jsonb_build_object(
               'store_id', x.id, 'name', x.name, 'code', x.code, 'received', x.received, 'handed', x.handed,
               'confirmed', x.confirmed, 'waiting', x.waiting, 'at_store', x.received - x.handed,
               'late', greatest(x.received_old - x.handed, 0), 'over', x.received - x.handed > r.store_alert_amount)
             order by x.received - x.handed desc, x.name)
        from (select s.id, s.name, s.code,
                     coalesce((select sum(h.amount) from public.cash_handovers h where h.store_id = s.id and h.rider_confirm), 0)::bigint as received,  -- rv-money2
                     coalesce((select sum(h.amount) from public.cash_handovers h where h.store_id = s.id and h.rider_confirm and h.created_at < v_store_cut), 0)::bigint as received_old,  -- rv-money2
                     coalesce((select sum(coalesce(c.admin_amount, c.amount)) from public.store_cash_handovers c where c.store_id = s.id), 0)::bigint as handed,
                     coalesce((select sum(c.admin_amount) from public.store_cash_handovers c where c.store_id = s.id and c.admin_answered_at is not null), 0)::bigint as confirmed,
                     coalesce((select sum(c.amount) from public.store_cash_handovers c where c.store_id = s.id and c.admin_answered_at is null), 0)::bigint as waiting
                from public.stores s
               where (p_store_id is null or s.id = p_store_id) and public.is_location_staff(s.id)
                 and (exists (select 1 from public.cash_handovers h where h.store_id = s.id and h.rider_confirm)  -- rv-money2
                      or exists (select 1 from public.store_cash_handovers c where c.store_id = s.id))) x), '[]'::jsonb),
    -- Handings to the admin: every one still waiting, and the last 30 days' answered ones.
    'to_admin', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', c.id, 'store_id', c.store_id, 'store', s.name, 'amount', c.amount, 'note', c.note, 'recorded_at', c.recorded_at,
               'recorded_by', coalesce(nullif(trim(rb.full_name), ''), 'Staff'), 'mine', c.recorded_by = auth.uid(),
               'admin_answered_at', c.admin_answered_at, 'admin_amount', c.admin_amount, 'admin_note', c.admin_note,
               'admin_by', case when c.admin_by is not null then coalesce(nullif(trim(ab.full_name), ''), 'Admin') end,
               'late', c.admin_answered_at is null and c.recorded_at < v_store_cut,
               'match', case when c.admin_answered_at is null then 'waiting' when c.admin_amount = c.amount then 'confirmed' else 'mismatch' end)
             order by c.admin_answered_at is null desc, c.recorded_at desc)
        from public.store_cash_handovers c join public.stores s on s.id = c.store_id
        left join public.profiles rb on rb.id = c.recorded_by left join public.profiles ab on ab.id = c.admin_by
       where (p_store_id is null or c.store_id = p_store_id) and public.is_location_staff(c.store_id)
         and (c.admin_answered_at is null or c.recorded_at >= now() - interval '30 days')), '[]'::jsonb),
    -- Admins: each rider's cash held now (above 0), the part older than the handover time, the limit, a pause.
    'riders', case when v_admin then coalesce((
      select jsonb_agg(jsonb_build_object(
               'rider_id', y.rider_id, 'name', coalesce(nullif(trim(p.full_name), ''), 'Rider'), 'phone', p.phone,
               'held', y.held, 'late', greatest(y.old - y.handed, 0), 'over', y.held > r.rider_cash_limit,
               'paused', (select jsonb_build_object('reason', f.reason, 'at', f.frozen_at, 'held', f.held,
                                                     'by', coalesce(nullif(trim(fb.full_name), ''), 'Admin'))
                            from public.rider_cash_freezes f left join public.profiles fb on fb.id = f.frozen_by
                           where f.rider_id = y.rider_id and f.unfrozen_at is null))
             order by y.held > r.rider_cash_limit desc, y.held desc)
        from (select z.rider_id, sum(z.cash)::bigint as held, sum(z.cash) filter (where z.at < v_rider_cut or z.cash < 0)::bigint as old,
                     0::bigint as handed
                from (select p.collected_by as rider_id, p.amount as cash, p.collected_at as at
                        from public.payments p where p.provider = 'cod' and p.collected_via = 'cash' and p.collected_by is not null
                      union all
                      select h.rider_id, -h.amount, h.created_at from public.cash_handovers h) z
               group by z.rider_id) y
        join public.profiles p on p.id = y.rider_id
       where y.held > 0 or core.rider_frozen(y.rider_id)), '[]'::jsonb) end,
    -- Admins: handovers the rider answered with another amount or another store, not checked yet.
    'mismatches', case when v_admin then coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', h.id, 'rider_id', h.rider_id, 'rider', coalesce(nullif(trim(rp.full_name), ''), 'Rider'), 'store_id', h.store_id, 'store', s.name,
               'amount', h.amount, 'created_at', h.created_at, 'received_by', coalesce(nullif(trim(rb.full_name), ''), 'Staff'),
               'rider_amount', h.rider_amount, 'rider_store_ok', h.rider_store_ok, 'rider_note', h.rider_note, 'rider_answered_at', h.rider_answered_at,
               'corrections', (select count(*) from public.cash_handover_corrections c where c.handover_id = h.id))
             order by h.rider_answered_at desc)
        from public.cash_handovers h join public.stores s on s.id = h.store_id
        left join public.profiles rp on rp.id = h.rider_id left join public.profiles rb on rb.id = h.received_by
       where h.rider_answered_at is not null and not (h.rider_store_ok and h.rider_amount = h.amount) and h.checked_at is null
         and (p_store_id is null or h.store_id = p_store_id)), '[]'::jsonb) end,
    -- Admins: handovers still waiting for the rider's answer, the late ones first.
    'waiting', case when v_admin then coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', h.id, 'rider_id', h.rider_id, 'rider', coalesce(nullif(trim(rp.full_name), ''), 'Rider'), 'store', s.name,
               'amount', h.amount, 'created_at', h.created_at, 'late', h.created_at < v_rider_cut) order by h.created_at)
        from public.cash_handovers h join public.stores s on s.id = h.store_id left join public.profiles rp on rp.id = h.rider_id
       where h.rider_confirm and h.rider_answered_at is null and h.amount > 0 and (p_store_id is null or h.store_id = p_store_id)), '[]'::jsonb) end);
end;
$$;

-- As 0171, with a store's rider cash counted from 0171 on (rv-money2: h.rider_confirm, marked below).
create or replace function core.cash_alerts_wanted(p_now timestamptz)
returns table (what text, key text, store_id uuid, details jsonb)
language sql stable security definer set search_path = public as $$
  with r as (select * from core.cash_rules()),
  cut as (select p_now - make_interval(hours => r.rider_handover_hours) as rider_cut, p_now - make_interval(hours => r.store_handover_hours) as store_cut from r),
  rider as (
    select z.rider_id, sum(z.cash)::bigint as held,
           -- the cash collected before the handover time not handed over since (handovers pay the oldest cash first)
           (sum(z.cash) filter (where z.at < (select rider_cut from cut) or z.cash < 0))::bigint as late
      from (select p.collected_by as rider_id, p.amount as cash, p.collected_at as at
              from public.payments p where p.provider = 'cod' and p.collected_via = 'cash' and p.collected_by is not null
            union all
            select h.rider_id, -h.amount, h.created_at from public.cash_handovers h) z
     group by z.rider_id
  ),
  store as (
    select s.id, s.name, s.code,
           coalesce((select sum(h.amount) from public.cash_handovers h where h.store_id = s.id and h.rider_confirm), 0)::bigint as received,  -- rv-money2
           coalesce((select sum(h.amount) from public.cash_handovers h where h.store_id = s.id and h.rider_confirm and h.created_at < (select store_cut from cut)), 0)::bigint as received_old,  -- rv-money2
           coalesce((select sum(coalesce(c.admin_amount, c.amount)) from public.store_cash_handovers c where c.store_id = s.id), 0)::bigint as handed
      from public.stores s
     where exists (select 1 from public.cash_handovers h where h.store_id = s.id and h.rider_confirm)  -- rv-money2
  )
  select 'rider_late', x.rider_id::text, null::uuid,
         jsonb_build_object('what', 'rider_late', 'key', x.rider_id, 'rider_id', x.rider_id, 'rider', coalesce(nullif(trim(p.full_name), ''), 'Rider'),
                            'amount', x.late, 'held', x.held, 'hours', (select rider_handover_hours from r))
    from rider x join public.profiles p on p.id = x.rider_id where x.late > 0
  union all
  select 'rider_limit', x.rider_id::text, null::uuid,
         jsonb_build_object('what', 'rider_limit', 'key', x.rider_id, 'rider_id', x.rider_id, 'rider', coalesce(nullif(trim(p.full_name), ''), 'Rider'),
                            'held', x.held, 'limit', (select rider_cash_limit from r), 'paused', core.rider_frozen(x.rider_id))
    from rider x join public.profiles p on p.id = x.rider_id where x.held > (select rider_cash_limit from r)
  union all
  select 'rider_unconfirmed', h.id::text, h.store_id,
         jsonb_build_object('what', 'rider_unconfirmed', 'key', h.id, 'handover_id', h.id, 'rider_id', h.rider_id,
                            'rider', coalesce(nullif(trim(p.full_name), ''), 'Rider'), 'store', s.name, 'amount', h.amount, 'at', h.created_at,
                            'hours', (select rider_handover_hours from r))
    from public.cash_handovers h join public.stores s on s.id = h.store_id left join public.profiles p on p.id = h.rider_id
   where h.rider_confirm and h.rider_answered_at is null and h.amount > 0 and h.created_at < (select rider_cut from cut)
  union all
  select 'store_late', x.id::text, x.id,
         jsonb_build_object('what', 'store_late', 'key', x.id, 'store', x.name, 'amount', x.received_old - x.handed, 'at_store', x.received - x.handed,
                            'hours', (select store_handover_hours from r))
    from store x where x.received_old - x.handed > 0
  union all
  select 'store_amount', x.id::text, x.id,
         jsonb_build_object('what', 'store_amount', 'key', x.id, 'store', x.name, 'at_store', x.received - x.handed, 'alert_amount', (select store_alert_amount from r))
    from store x where x.received - x.handed > (select store_alert_amount from r)
  union all
  select 'admin_unconfirmed', c.id::text, c.store_id,
         jsonb_build_object('what', 'admin_unconfirmed', 'key', c.id, 'store_handover_id', c.id, 'store', s.name, 'amount', c.amount, 'at', c.recorded_at,
                            'recorded_by', coalesce(nullif(trim(p.full_name), ''), 'Staff'), 'hours', (select store_handover_hours from r))
    from public.store_cash_handovers c join public.stores s on s.id = c.store_id left join public.profiles p on p.id = c.recorded_by
   where c.admin_answered_at is null and c.recorded_at < (select store_cut from cut);
$$;

revoke execute on function core.store_cash_at(uuid), core.cash_alerts_wanted(timestamptz) from public, anon, authenticated, service_role;
revoke execute on function public.cash_overview(uuid) from public, anon, service_role;
grant execute on function public.cash_overview(uuid) to authenticated;
