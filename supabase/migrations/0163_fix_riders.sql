-- 0163 (build "riders", 5 Dec 2026): the scheduled fixes from the 4 Dec code check for rider offers,
-- rider cash, push tokens, the Console's alerts and the admins' second step. Fixed rules, nothing AI.
--
-- 1. P1: the offer check could deadlock with a rider's Decline or a staff assignment.
--    run_rider_offer_jobs (0085) locked the offer, then the order; Decline and a staff assignment
--    update the order first (its row locked) and the trigger orders_close_offers then updates the
--    offer. Each waited for the other and Postgres failed one of them: the person's press or the whole
--    offer run. Now the run takes the order's row first, then the offer, both with skip locked (as 0158
--    did for the rider run): an order being changed right now is left to that change and to the next
--    run. (Review point 101's 15-second check is not built here.)
-- 2. R54: a rider's Emergency rings in the Console. console_alerts_to_ring (0156) also returns the open
--    Emergency alerts (admins only, kind 'sos'); the Console chimes for them at every check until an
--    admin marks them handled on the red banner. (No push: the Console has no push path for staff.)
-- 3. R11: cash collected late at night no longer disappears after midnight. The rider's "In hand" and
--    the Console's cash sheet carry the cash still with the rider at the end of the day before
--    ("from yesterday"). Only one day back: the running balance across days is review point 128.
-- 4. R12: a handover is checked against the cash the rider holds (everything collected minus
--    everything handed over), and an admin can correct one, only with a reason; each correction is
--    kept in cash_handover_corrections under the admin who made it.
-- 5. R13: a throw-out that leaves less stock than placed orders hold now says so (short_for_orders);
--    the Console warns the person. It is not refused: the units are spoiled either way.
-- 6. R14: the dashboard's "Low stock lines" counts listed items at or below their own stock level
--    (0087: the admin's level, else the worked-out one, else Settings' default level), not every row
--    with 5 or fewer.
-- 7. R16: "Acknowledge" on the Orders board is kept on the server (order_acks), with who and when, so
--    a reload or a second screen does not ring again for an order someone acknowledged.
-- 8. R3: a phone's push token belongs to one account: saving it removes it from every other account.
-- 9. R22: an admin (or the accountant) whose login has not passed the second step is not an admin in
--    the database even before they set up an authenticator: until then they are sent to set one up,
--    and a phone code alone gives no admin power. Calls without an "aal" claim (the database, the
--    runner, Console 2's service) and a database without Auth (CI) are as before. This also makes the
--    delivery app even for admins: a phone-code session of any admin is a rider there.
-- 10. r2: staff_assign_rider gives or takes a rider only before pickup, and only a rider who serves the
--    store; it locks the order first.
--
-- Replaced: public.run_rider_offer_jobs (0085), public.console_alerts_to_ring (0156),
-- public.rider_cash_today (0089), public.cash_reconciliation (0020; new column cash_carried, so
-- dropped and made again), public.staff_record_handover (0020), public.staff_throw_out (0130),
-- public.report_staff_dashboard_core (0085), public.two_step_ok (0067), public.staff_assign_rider (0020).
-- Altered: public.cash_handovers (correction columns). New: public.cash_handover_corrections,
-- public.order_acks, public.admin_correct_handover, public.staff_cash_handovers,
-- public.staff_ack_orders, public.staff_order_acks, trigger push_tokens_one_account.

-- ---------------------------------------------------------------------------------------------
-- 1. P1: the offer run takes the order's row first
-- ---------------------------------------------------------------------------------------------
create or replace function public.run_rider_offer_jobs()
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_order uuid;
  f public.rider_offers%rowtype;
  o public.orders%rowtype;
  v_n integer := 0;
begin
  for v_id, v_order in select r.id, r.order_id from public.rider_offers r where r.status = 'offered' and r.expires_at <= now() order by r.expires_at loop
    -- riders build (0163): the order's row first, then the offer, as Decline and a staff assignment take
    -- them (the update, then the trigger orders_close_offers). Skip locked on both: an order being changed
    -- right now is left to that change and to the next run, so the run never waits in a cycle.
    select * into o from public.orders where id = v_order for update skip locked;
    continue when not found;
    select * into f from public.rider_offers where id = v_id and status = 'offered' for update skip locked;
    continue when not found;
    if o.rider_id = f.rider_id and o.status in ('accepted', 'packing', 'ready') then
      update public.rider_offers set status = 'missed', closed_at = now() where id = f.id;
      insert into public.order_rider_declines (order_id, rider_id, reason) values (o.id, f.rider_id, 'Did not accept in time')
      on conflict (order_id, rider_id) do nothing;
      update public.orders set rider_id = null where id = o.id;
      perform public.append_order_event(o.id, o.status, 'Rider did not accept in time', null);
      perform public.auto_assign_rider(o.id);
      v_n := v_n + 1;
    else
      update public.rider_offers set status = case when o.rider_id = f.rider_id then 'accepted' else 'cancelled' end, closed_at = now() where id = f.id;
    end if;
  end loop;
  return v_n;
end;
$$;
revoke execute on function public.run_rider_offer_jobs() from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- 2. R54: the rider's Emergency in the Console's ring
-- ---------------------------------------------------------------------------------------------
-- As 0161 (0156 plus failed refunds), with the riders' open Emergency alerts for admins (kind 'sos', the alert's own id).
create or replace function public.console_alerts_to_ring()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_admin boolean := public.is_admin();
begin
  if not (v_admin or public.current_role() = 'store_staff') then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return coalesce((
    select jsonb_agg(x.j order by x.at) from (
      select jsonb_build_object('id', a.id, 'kind', a.kind, 'store_id', a.store_id, 'store_code', s.code, 'store_name', s.name,
                                'details', a.details, 'opened_at', a.opened_at) as j, a.opened_at as at
        from public.console_alerts a
        left join public.stores s on s.id = a.store_id
       -- refund_failed rings for admins (money build, 0161), kept here.
       where a.closed_at is null and a.seen_at is null and a.kind in ('cold_wait', 'road_map', 'no_rider', 'refund_failed')
         and (v_admin or (a.kind in ('cold_wait', 'no_rider') and public.is_location_staff(a.store_id)))
      union all
      -- riders build (0163): an Emergency rings until an admin marks it handled (admin_handle_sos).
      select jsonb_build_object('id', e.id, 'kind', 'sos', 'store_id', o.store_id, 'store_code', s.code, 'store_name', s.name,
                                'details', jsonb_build_object('rider', coalesce(nullif(trim(p.full_name), ''), 'A rider'),
                                                              'order_id', e.order_id, 'order_number', o.order_number, 'since', e.created_at),
                                'opened_at', e.created_at), e.created_at
        from public.rider_sos_alerts e
        join public.profiles p on p.id = e.rider_id
        left join public.orders o on o.id = e.order_id
        left join public.stores s on s.id = o.store_id
       where v_admin and e.status = 'open') x), '[]'::jsonb);
end;
$$;
revoke execute on function public.console_alerts_to_ring() from public, anon, service_role;
grant execute on function public.console_alerts_to_ring() to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 3 and 4. R11, R12: rider cash
-- ---------------------------------------------------------------------------------------------
alter table public.cash_handovers
  add column corrected_at timestamptz,
  add column corrected_by uuid references public.profiles (id) on delete set null,
  add column correction_reason text;
-- A handover recorded by mistake is corrected to nothing (0), never deleted.
alter table public.cash_handovers drop constraint cash_handovers_amount_check;
alter table public.cash_handovers add constraint cash_handovers_amount_check check (amount >= 0);

create table public.cash_handover_corrections (
  id uuid primary key default gen_random_uuid(),
  handover_id uuid not null references public.cash_handovers (id) on delete cascade,
  old_amount bigint not null,
  new_amount bigint not null,
  reason text not null,
  corrected_by uuid references public.profiles (id) on delete set null,
  corrected_at timestamptz not null default now()
);
create index cash_handover_corrections_handover on public.cash_handover_corrections (handover_id, corrected_at);
alter table public.cash_handover_corrections enable row level security;  -- read through staff_cash_handovers
revoke all on table public.cash_handover_corrections from public, anon, authenticated;
grant select on table public.cash_handover_corrections to service_role;

-- The cash a rider holds now: every cash payment they collected minus every handover (all locations).
create or replace function core.rider_cash_held(p_rider_id uuid)
returns bigint language sql stable security definer set search_path = public as $$
  select coalesce((select sum(p.amount) from public.payments p
                    where p.provider = 'cod' and p.collected_via = 'cash' and p.collected_by = p_rider_id), 0)::bigint
       - coalesce((select sum(h.amount) from public.cash_handovers h where h.rider_id = p_rider_id), 0)::bigint;
$$;
revoke execute on function core.rider_cash_held(uuid) from public, anon, authenticated, service_role;

-- As 0089, with the cash still with the rider at the end of yesterday (India time) carried into "In hand".
create or replace function public.rider_cash_today()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_day date := (now() at time zone 'Asia/Kolkata')::date;
  v_from timestamptz := (v_day::timestamp at time zone 'Asia/Kolkata');
  v_yday timestamptz := ((v_day - 1)::timestamp at time zone 'Asia/Kolkata');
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
  -- riders build (0163, R11): yesterday's cash not handed over yesterday stays in hand after midnight.
  v_carried := greatest(0,
    (select coalesce(sum(p.amount), 0) from public.payments p
      where p.provider = 'cod' and p.collected_via = 'cash' and p.collected_by = auth.uid() and p.collected_at >= v_yday and p.collected_at < v_from)
    - (select coalesce(sum(h.amount), 0) from public.cash_handovers h where h.rider_id = auth.uid() and h.created_at >= v_yday and h.created_at < v_from));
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

-- As 0020, with cash_carried: the rider's cash at this location (or all) not handed over by the end of
-- the day before; cash_due counts it. Dropped and made again for the new column.
drop function public.cash_reconciliation(date, uuid);
create function public.cash_reconciliation(p_day date default null, p_store_id uuid default null)
returns table (rider_id uuid, rider_name text, rider_phone text, orders integer, cash_collected bigint, upi_collected bigint,
               cash_handed_over bigint, cash_due bigint, cash_carried bigint)
language sql stable security definer set search_path = public as $$
  -- money build (0161, P7), kept here: times are compared with the India day's start and end.
  with d0 as (select coalesce(p_day, (now() at time zone 'Asia/Kolkata')::date) as day),
  d as (select d0.day, core.ist_day_start(d0.day - 1) as prev_start, core.ist_day_start(d0.day) as day_start,
               core.ist_day_start(d0.day + 1) as day_end from d0),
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
  -- riders build (0163, R11): the day before, the same way; what was left with the rider carries over.
  prev as (
    select x.rider_id, greatest(0, sum(x.cash))::bigint as amount from (
      select p.collected_by as rider_id, p.amount as cash
        from public.payments p join public.orders o on o.id = p.order_id, d
       where p.provider = 'cod' and p.collected_via = 'cash' and p.collected_at >= d.prev_start and p.collected_at < d.day_start
         and (p_store_id is null or o.store_id = p_store_id) and public.is_location_staff(o.store_id)
      union all
      select h.rider_id, -h.amount
        from public.cash_handovers h, d
       where h.created_at >= d.prev_start and h.created_at < d.day_start and (p_store_id is null or h.store_id = p_store_id)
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

-- As 0020, checked against the cash the rider holds (R12).
create or replace function public.staff_record_handover(p_store_id uuid, p_rider_id uuid, p_amount bigint, p_note text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_held bigint;
begin
  if not public.is_location_staff(p_store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  -- riders build (0163, R12): never more than the rider holds (a ₹50,000 typed for ₹5,000 is refused).
  perform 1 from public.profiles where id = p_rider_id for update;  -- two handovers at once for one rider: one after the other
  v_held := core.rider_cash_held(p_rider_id);
  if p_amount > v_held then
    raise exception 'MORE_THAN_HELD:%', greatest(v_held, 0) using errcode = 'P0001';
  end if;
  insert into public.cash_handovers (store_id, rider_id, amount, received_by, note)
  values (p_store_id, p_rider_id, p_amount, auth.uid(), nullif(trim(p_note), '')) returning id into v_id;
  return v_id;
end;
$$;
revoke execute on function public.staff_record_handover(uuid, uuid, bigint, text) from public, anon;
grant execute on function public.staff_record_handover(uuid, uuid, bigint, text) to authenticated;

-- An admin corrects a handover (0 = recorded by mistake), only with a reason; logged under the admin.
create or replace function public.admin_correct_handover(p_id uuid, p_amount bigint, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  h public.cash_handovers%rowtype;
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_amount is null or p_amount < 0 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if v_reason is null or char_length(v_reason) < 3 then
    raise exception 'REASON_REQUIRED' using errcode = 'P0001';
  end if;
  if char_length(v_reason) > 300 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  select * into h from public.cash_handovers where id = p_id;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  perform 1 from public.profiles where id = h.rider_id for update;
  select * into h from public.cash_handovers where id = p_id for update;
  if p_amount = h.amount then
    raise exception 'NO_CHANGE' using errcode = 'P0001';
  end if;
  -- Raising it is checked as a new handover would be: never more than the rider holds.
  if p_amount > h.amount and p_amount - h.amount > core.rider_cash_held(h.rider_id) then
    raise exception 'MORE_THAN_HELD:%', greatest(core.rider_cash_held(h.rider_id) + h.amount, 0) using errcode = 'P0001';
  end if;
  insert into public.cash_handover_corrections (handover_id, old_amount, new_amount, reason, corrected_by)
  values (h.id, h.amount, p_amount, v_reason, auth.uid());
  update public.cash_handovers set amount = p_amount, corrected_at = now(), corrected_by = auth.uid(), correction_reason = v_reason
   where id = h.id;
  return jsonb_build_object('id', h.id, 'old_amount', h.amount, 'amount', p_amount);
end;
$$;
revoke execute on function public.admin_correct_handover(uuid, bigint, text) from public, anon, service_role;
grant execute on function public.admin_correct_handover(uuid, bigint, text) to authenticated;

-- One rider's handovers on a day (India time) at a location (or all), with their corrections.
create or replace function public.staff_cash_handovers(p_day date, p_rider_id uuid, p_store_id uuid default null)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', h.id, 'store_id', h.store_id, 'amount', h.amount, 'note', h.note, 'created_at', h.created_at,
      'received_by', coalesce(nullif(trim(rb.full_name), ''), 'Staff'),
      'corrections', coalesce((select jsonb_agg(jsonb_build_object('old_amount', c.old_amount, 'new_amount', c.new_amount, 'reason', c.reason,
                                                                   'by', coalesce(nullif(trim(cb.full_name), ''), 'Admin'), 'at', c.corrected_at)
                                                order by c.corrected_at)
                                 from public.cash_handover_corrections c left join public.profiles cb on cb.id = c.corrected_by
                                where c.handover_id = h.id), '[]'::jsonb)) order by h.created_at), '[]'::jsonb)
    from public.cash_handovers h left join public.profiles rb on rb.id = h.received_by
   where h.rider_id = p_rider_id and (h.created_at at time zone 'Asia/Kolkata')::date = p_day
     and (p_store_id is null or h.store_id = p_store_id) and public.is_location_staff(h.store_id);
$$;
revoke execute on function public.staff_cash_handovers(date, uuid, uuid) from public, anon, service_role;
grant execute on function public.staff_cash_handovers(date, uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 5. R13: a throw-out below what orders hold says so
-- ---------------------------------------------------------------------------------------------
-- As 0130; the answer also carries short_for_orders (units placed orders hold that are no longer there).
create or replace function public.staff_throw_out(p_batch_id uuid, p_quantity integer, p_reason text, p_note text default null, p_photo_path text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  b public.stock_batches%rowtype;
  v_today date := core.ist_today();
  v_reason text := lower(trim(coalesce(p_reason, '')));
  v_note text := nullif(trim(coalesce(p_note, '')), '');
  v_photo text := nullif(trim(coalesce(p_photo_path, '')), '');
  v_label text;
  v_movement uuid;
  v_id uuid;
  v_short integer;
begin
  select * into b from public.stock_batches where id = p_batch_id for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if auth.uid() is null or not public.is_location_staff(b.store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if (select kind from public.stores where id = b.store_id) not in ('dark_store', 'godown') then
    raise exception 'NOT_A_RATION_LOCATION' using errcode = 'P0001';
  end if;
  if b.status <> 'active' then
    raise exception 'BATCH_NOT_ACTIVE' using errcode = 'P0001';
  end if;
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'INVALID_QUANTITY' using errcode = 'P0001';
  end if;
  if p_quantity > b.quantity_left then
    raise exception 'MORE_THAN_LEFT:%', b.quantity_left using errcode = 'P0001';
  end if;
  -- Expired is set by itself once the batch's expiry has passed.
  if b.expiry_date is not null and b.expiry_date < v_today then
    v_reason := 'expired';
  elsif v_reason not in ('spoiled', 'expired', 'damaged', 'other') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  elsif v_reason = 'expired' and b.expiry_date is not null then
    raise exception 'NOT_EXPIRED_YET' using errcode = 'P0001';
  end if;
  if v_reason = 'other' and v_note is null then
    raise exception 'NOTE_REQUIRED' using errcode = 'P0001';
  end if;
  if v_note is not null and char_length(v_note) > 300 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if v_photo is not null and (v_photo not like b.store_id::text || '/%' or char_length(v_photo) > 300) then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;

  v_label := 'Batch ' || coalesce(b.batch_code, 'without a code') || coalesce(' (expires ' || to_char(b.expiry_date, 'DD Mon YYYY') || ')', '');
  perform set_config('ration.batch_id', b.id::text, true);
  -- Forced on purpose: spoiled units are gone whatever orders hold; the answer says how many are short.
  perform public.apply_stock_change(b.store_id, b.product_id, -p_quantity, 'damage', 'Thrown out',
    'Thrown out: ' || case v_reason when 'spoiled' then 'Spoiled' when 'expired' then 'Expired' when 'damaged' then 'Damaged' else 'Other' end
      || coalesce(' (' || v_note || ')', '') || '. ' || v_label, null, true);
  perform set_config('ration.batch_id', '', true);
  select a.movement_id into v_movement from public.batch_allocations a join public.stock_movements m on m.id = a.movement_id
   where a.batch_id = b.id and m.kind = 'damage' order by m.created_at desc, a.id desc limit 1;

  insert into public.throw_outs (store_id, product_id, batch_id, movement_id, supplier_id, quantity, reason, note, photo_path,
                                 arrived_at, expiry_date, days_held, recorded_by)
  values (b.store_id, b.product_id, b.id, v_movement, core.batch_supplier(b.id), p_quantity, v_reason, v_note, v_photo,
          b.received_at, b.expiry_date, greatest(0, v_today - (b.received_at at time zone 'Asia/Kolkata')::date), auth.uid())
  returning id into v_id;
  -- riders build (0163, R13): units placed orders hold beyond what is left on the shelf now.
  v_short := greatest(0, coalesce((select i.reserved - i.quantity from public.inventory i where i.store_id = b.store_id and i.product_id = b.product_id), 0));
  return (select to_jsonb(t) || jsonb_build_object('quantity_left', (select quantity_left from public.stock_batches where id = b.id),
                                                   'short_for_orders', v_short)
            from public.throw_outs t where t.id = v_id);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 6. R14: Low stock lines by each item's own level
-- ---------------------------------------------------------------------------------------------
-- As 0085; low_stock counts listed, active items whose free stock is at or below their level.
create or replace function public.report_staff_dashboard_core(p_store_id uuid default null, p_exclude uuid[] default null, p_only uuid[] default null)
returns jsonb language sql stable security definer set search_path = public as $$
  with s as (
    select id from public.stores
     where public.is_location_staff(id) and (p_store_id is null or id = p_store_id)
  )
  select jsonb_build_object(
    'active_orders', (select count(*) from public.orders o where o.status in ('placed','accepted','packing','ready','picked_up','out_for_delivery') and o.store_id in (select id from s)
                         and public.report_order_passes(o.id, p_exclude, p_only)),
    'orders_today', (select count(*) from public.orders o where o.created_at >= core.ist_day_start() and o.status not in ('cancelled','pending_payment') and o.store_id in (select id from s)
                        and public.report_order_passes(o.id, p_exclude, p_only)),
    'revenue_today', (select coalesce(sum(o.total), 0) from public.orders o where o.created_at >= core.ist_day_start() and o.status not in ('cancelled','pending_payment','refunded') and o.store_id in (select id from s)
                         and public.report_order_passes(o.id, p_exclude, p_only)),
    'delivered_today', (select count(*) from public.orders o where o.delivered_at >= core.ist_day_start() and o.store_id in (select id from s)
                           and public.report_order_passes(o.id, p_exclude, p_only)),
    'failed_today', (select count(*) from public.failed_deliveries f where f.failed_at >= core.ist_day_start() and f.store_id in (select id from s)
                        and public.report_order_passes(f.order_id, p_exclude, p_only)),
    'failed_value_today', (select coalesce(sum(f.order_total), 0) from public.failed_deliveries f where f.failed_at >= core.ist_day_start() and f.store_id in (select id from s)
                              and public.report_order_passes(f.order_id, p_exclude, p_only)),
    -- Not about orders: none with p_only. riders build (0163, R14): the item's own level (0087), else
    -- Settings' default level; unlisted rows (a default list's zero rows) and inactive items are not counted.
    'low_stock', case when p_only is null then (
      select count(*) from public.inventory i
        join public.products p on p.id = i.product_id and p.is_active
        left join public.stock_levels l on l.store_id = i.store_id and l.product_id = i.product_id
       where i.listed and i.store_id in (select id from s)
         and i.quantity - i.reserved <= coalesce(l.override, l.level, (select default_level from public.stock_level_settings where id), 5)) end,
    'customers', case when p_only is null and public.is_admin() then (select count(*) from public.profiles where role = 'customer') end
  );
$$;
revoke execute on function public.report_staff_dashboard_core(uuid, uuid[], uuid[]) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- 7. R16: Acknowledge on the Orders board, kept on the server
-- ---------------------------------------------------------------------------------------------
create table public.order_acks (
  order_id uuid primary key references public.orders (id) on delete cascade,
  acked_by uuid references public.profiles (id) on delete set null,
  acked_at timestamptz not null default now()
);
alter table public.order_acks enable row level security;  -- read and written through the functions below
revoke all on table public.order_acks from public, anon, authenticated;
grant select on table public.order_acks to service_role;

-- Marks new orders acknowledged (the first person counts); answers how many were the caller's to mark.
create or replace function public.staff_ack_orders(p_order_ids uuid[])
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_n integer;
begin
  if not (public.is_admin() or public.current_role() = 'store_staff') then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_order_ids is null or cardinality(p_order_ids) > 500 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  insert into public.order_acks (order_id, acked_by)
  select o.id, auth.uid() from public.orders o where o.id = any (p_order_ids) and public.is_location_staff(o.store_id)
  on conflict (order_id) do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- Which of these orders someone has acknowledged (only orders the caller may see).
create or replace function public.staff_order_acks(p_order_ids uuid[])
returns uuid[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(a.order_id), '{}')
    from public.order_acks a join public.orders o on o.id = a.order_id
   where a.order_id = any (coalesce(p_order_ids, '{}')) and public.is_location_staff(o.store_id);
$$;
revoke execute on function public.staff_ack_orders(uuid[]), public.staff_order_acks(uuid[]) from public, anon, service_role;
grant execute on function public.staff_ack_orders(uuid[]), public.staff_order_acks(uuid[]) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 8. R3: a push token belongs to one account
-- ---------------------------------------------------------------------------------------------
-- The apps save their token as the person (row rules: own rows only), so the clean-up of other
-- accounts' rows runs here, with the owner's rights.
create or replace function public.push_tokens_one_account()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  delete from public.push_tokens where token = new.token and user_id <> new.user_id;
  return null;
end;
$$;
revoke execute on function public.push_tokens_one_account() from public, anon, authenticated, service_role;
create trigger push_tokens_one_account after insert or update of token, user_id on public.push_tokens
  for each row execute function public.push_tokens_one_account();
-- Tokens already on two accounts: the account that saved it last keeps it.
delete from public.push_tokens t
 where exists (select 1 from public.push_tokens n where n.token = t.token and n.user_id <> t.user_id
                 and (n.updated_at > t.updated_at or (n.updated_at = t.updated_at and n.user_id > t.user_id)));

-- ---------------------------------------------------------------------------------------------
-- 9. R22: no admin power before the second step, authenticator or not
-- ---------------------------------------------------------------------------------------------
-- As 0067, but a real login (its token carries "aal") that has not passed the second step is refused
-- also when the person has no authenticator yet: the Console sends them to set one up first.
create or replace function public.two_step_ok(p_uid uuid default auth.uid())
returns boolean language plpgsql stable security definer set search_path = public as $$
declare
  v_claims text := nullif(current_setting('request.jwt.claims', true), '');
  v_aal text;
begin
  if p_uid is null then
    return true;
  end if;
  v_aal := coalesce(case when v_claims is not null then v_claims::jsonb ->> 'aal' end, nullif(current_setting('request.jwt.claim.aal', true), ''));
  if v_aal is null or v_aal = 'aal2' then
    return true;
  end if;
  -- A database without Auth (CI): nobody can have passed a second step, so nothing to check against.
  if to_regclass('auth.mfa_factors') is null then
    return true;
  end if;
  -- riders build (0163, R22): before, "no authenticator yet" counted as passed.
  return false;
end;
$$;
revoke execute on function public.two_step_ok(uuid) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- 10. r2: staff_assign_rider checks the order and the rider
-- ---------------------------------------------------------------------------------------------
-- As 0020: before pickup only (after it the goods are with the rider), and a rider who serves the store.
create or replace function public.staff_assign_rider(p_order_id uuid, p_rider_id uuid default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  o public.orders%rowtype;
begin
  -- The order's row first (then the trigger closes its offer), as every change to the order.
  select * into o from public.orders where id = p_order_id for update;
  if not found then
    raise exception '%', case when public.is_admin() or public.current_role() = 'store_staff' then 'ORDER_NOT_FOUND' else 'FORBIDDEN' end
      using errcode = 'P0001';
  end if;
  if not public.is_location_staff(o.store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_rider_id is not null and not exists (select 1 from public.profiles where id = p_rider_id and role = 'rider') then
    raise exception 'NOT_A_RIDER' using errcode = 'P0001';
  end if;
  if o.status not in ('placed', 'accepted', 'packing', 'ready') then
    raise exception 'ORDER_PICKED_UP' using errcode = 'P0001';
  end if;
  if p_rider_id is not null and not public.rider_serves_store(p_rider_id, o.store_id) then
    raise exception 'RIDER_NOT_FOR_STORE' using errcode = 'P0001';
  end if;
  update public.orders set rider_id = p_rider_id where id = p_order_id;
  perform public.append_order_event(p_order_id, o.status,
    case when p_rider_id is null then 'Rider unassigned' else 'Rider assigned' end, auth.uid());
end;
$$;
revoke execute on function public.staff_assign_rider(uuid, uuid) from public, anon;
grant execute on function public.staff_assign_rider(uuid, uuid) to authenticated;
