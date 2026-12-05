-- 0171 (build "cash", 6 Dec 2026): review point 128, rider cash confirmed at every hand. Fixed rules the owner
-- sets in Settings; nothing here is AI.
--
-- Already there (0163, 0168): the cash a rider carries is a running balance, a handover above the cash held is
-- refused, and an admin corrects a handover only with a reason. New here, in the owner's words:
--
-- 1. The rider confirms each handover in the delivery app: the amount and the store. A handover the store records
--    now waits for the rider's answer (cash_handovers.rider_confirm; the ones recorded before this build are not
--    asked). An answer with another amount, or "not this store", shows as "Doesn't match" for an admin on Ops >
--    Cash; nothing is changed by itself. An admin corrects the store's record (0163, with a reason) or marks the
--    mismatch checked with a note (admin_check_handover), both under that admin.
-- 2. The store executive records "handed Rs X to the admin" (store_cash_handovers) and an admin confirms "I took
--    Rs X" (the admin's own record: the admin collects in person, no bank record). Another amount shows as
--    "Doesn't match"; once confirmed, the admin's amount is what left the store. Per store: received from riders,
--    handed to the admin, still at the store (cash_overview). The store cannot hand over more than it holds.
-- 3. Alerts for the admins (console_alerts kind 'cash', details.what), opened and closed by a timed job every 10
--    minutes (run_cash_checks): a rider still holding cash collected longer ago than the rider's handover time
--    (rider_late), a handover the rider has not confirmed in that time (rider_unconfirmed), a store still holding
--    rider cash received longer ago than the store's handover time (store_late), a handing to the admin not
--    confirmed in that time (admin_unconfirmed), a rider above the rider cash limit (rider_limit), a store whose
--    uncollected cash passes the alert amount (store_amount). Each closes by itself once it no longer holds
--    ('cash_settled'); Seen keeps it open but quiet, as the no-rider alert.
-- 4. Settings (cash_rules; Console > Riders > Delivery rules > Cash; settings log 'cash_rules'): the rider cash
--    limit, the store alert amount and the two handover times.
-- 5. Freeze: above the limit an admin may pause the rider from delivering, with a reason, logged under that admin
--    (rider_cash_freezes); an admin unfreezes. Never by itself. A paused rider gets no new orders: no offers, no
--    automatic assignment, nothing in the Available pool or the morning rounds, not given by staff, not planned
--    into new 2-day slots (rider_serves_store and core.two_day_plan_input leave them out). Orders already with
--    them carry on. The delivery app says plainly that they are paused, why, and to talk to the admin.
--
-- Replaced (latest definitions in brackets): public.rider_serves_store (0116), public.staff_assign_rider (0163),
-- public.staff_cash_handovers (0163), core.two_day_plan_input (0068).
-- Tables altered: cash_handovers (rider_confirm, rider_answered_at, rider_amount, rider_store_ok, rider_note,
-- checked_at, checked_by, check_note), console_alerts (kind check: 'cash'; close_reason check: 'cash_settled';
-- index console_alerts_open_cash).
-- New: tables cash_rules, store_cash_handovers, rider_cash_freezes; functions core.cash_rules, core.rider_frozen,
-- core.store_cash_at, core.cash_alerts_wanted, public.admin_cash_rules, public.admin_set_cash_rules,
-- public.rider_cash_status, public.rider_confirm_handover, public.admin_check_handover,
-- public.staff_record_store_cash, public.admin_confirm_store_cash, public.admin_freeze_rider,
-- public.admin_unfreeze_rider, public.cash_overview, public.run_cash_checks, public.schedule_cash_checks_job;
-- trigger log_setting_change on cash_rules; the timed job ration-cash-checks.
-- As in 0062: nothing here is callable without a login; the job functions are the database's own.

-- ---------------------------------------------------------------------------------------------
-- 4. The settings
-- ---------------------------------------------------------------------------------------------
create table public.cash_rules (
  id boolean primary key default true check (id),
  -- Paise. Above it the admins are alerted and may pause the rider.
  rider_cash_limit bigint not null default 500000 check (rider_cash_limit between 10000 and 10000000),
  -- Paise. A store's uncollected cash above it alerts the admins (no limit at the store).
  store_alert_amount bigint not null default 2500000 check (store_alert_amount between 10000 and 100000000),
  -- Hours a rider has to hand cash to a store (from collecting it) and to confirm a handover.
  rider_handover_hours integer not null default 12 check (rider_handover_hours between 1 and 72),
  -- Hours a store has to hand rider cash to the admin (from receiving it), and the admin to confirm.
  store_handover_hours integer not null default 48 check (store_handover_hours between 1 and 336),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);
insert into public.cash_rules (id) values (true);
alter table public.cash_rules enable row level security;  -- read through the functions below
revoke all on table public.cash_rules from public, anon, authenticated, service_role;
create trigger log_setting_change after update on public.cash_rules
  for each row execute function core.log_setting_change('cash_rules');

create or replace function core.cash_rules()
returns public.cash_rules language sql stable security definer set search_path = public as $$
  select r from public.cash_rules r where r.id;
$$;

create or replace function public.admin_cash_rules()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform core.require_admin();
  return (select to_jsonb(r) - 'id' - 'updated_by' || jsonb_build_object('updated_by_name', coalesce(p.full_name, p.phone))
            from public.cash_rules r left join public.profiles p on p.id = r.updated_by where r.id);
end;
$$;

-- Only the values sent change; a value outside its range is refused (BAD_RULES).
create or replace function public.admin_set_cash_rules(p_rules jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v public.cash_rules%rowtype := core.cash_rules();
begin
  perform core.require_admin();
  if p_rules is null or jsonb_typeof(p_rules) <> 'object' then
    raise exception 'BAD_RULES' using errcode = 'P0001';
  end if;
  begin
    v.rider_cash_limit := coalesce((p_rules->>'rider_cash_limit')::bigint, v.rider_cash_limit);
    v.store_alert_amount := coalesce((p_rules->>'store_alert_amount')::bigint, v.store_alert_amount);
    v.rider_handover_hours := coalesce((p_rules->>'rider_handover_hours')::integer, v.rider_handover_hours);
    v.store_handover_hours := coalesce((p_rules->>'store_handover_hours')::integer, v.store_handover_hours);
    update public.cash_rules set rider_cash_limit = v.rider_cash_limit, store_alert_amount = v.store_alert_amount,
                                 rider_handover_hours = v.rider_handover_hours, store_handover_hours = v.store_handover_hours,
                                 updated_at = now(), updated_by = auth.uid()
     where id;
  exception when check_violation or invalid_text_representation or numeric_value_out_of_range or not_null_violation then
    raise exception 'BAD_RULES' using errcode = 'P0001';
  end;
  return public.admin_cash_rules();
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 1. The rider confirms each handover
-- ---------------------------------------------------------------------------------------------
-- rider_confirm: whether the rider is asked. Added as false, so the handovers recorded before this build are not
-- asked (nor alerted); every handover recorded from now on is.
alter table public.cash_handovers
  add column rider_confirm boolean not null default false,
  add column rider_answered_at timestamptz,
  add column rider_amount bigint check (rider_amount is null or rider_amount >= 0),
  add column rider_store_ok boolean,
  add column rider_note text check (rider_note is null or char_length(rider_note) <= 300),
  -- An admin who looked at a mismatch and left the records as they are (the note says why).
  add column checked_at timestamptz,
  add column checked_by uuid references public.profiles (id) on delete set null,
  add column check_note text check (check_note is null or char_length(check_note) <= 300);
alter table public.cash_handovers alter column rider_confirm set default true;
create index cash_handovers_rider_waiting on public.cash_handovers (created_at) where rider_confirm and rider_answered_at is null;
comment on column public.cash_handovers.rider_confirm is 'Whether the rider is asked to confirm it in the delivery app (0171; false for those recorded before).';

-- Shown on the rider's app: whether they are paused, their cash, and the handovers waiting for their answer.
create or replace function public.rider_cash_status()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  r public.cash_rules%rowtype := core.cash_rules();
begin
  if public.current_role() not in ('rider', 'admin') then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'held', greatest(core.rider_cash_held(auth.uid()), 0),
    'limit', r.rider_cash_limit,
    'confirm_hours', r.rider_handover_hours,
    'paused', (select jsonb_build_object('reason', f.reason, 'at', f.frozen_at) from public.rider_cash_freezes f
                where f.rider_id = auth.uid() and f.unfrozen_at is null),
    'to_confirm', coalesce((select jsonb_agg(jsonb_build_object(
        'id', h.id, 'store_id', h.store_id, 'store', s.name, 'amount', h.amount, 'at', h.created_at,
        'received_by', coalesce(nullif(split_part(trim(coalesce(p.full_name, '')), ' ', 1), ''), 'Staff')) order by h.created_at)
      from public.cash_handovers h join public.stores s on s.id = h.store_id left join public.profiles p on p.id = h.received_by
     where h.rider_id = auth.uid() and h.rider_confirm and h.rider_answered_at is null and h.amount > 0), '[]'::jsonb),
    -- The last week's answers, so the rider sees what they said.
    'answered', coalesce((select jsonb_agg(jsonb_build_object(
        'id', h.id, 'store', s.name, 'amount', h.amount, 'at', h.created_at, 'rider_amount', h.rider_amount,
        'store_ok', h.rider_store_ok, 'answered_at', h.rider_answered_at,
        'matches', h.rider_store_ok and h.rider_amount = h.amount) order by h.rider_answered_at desc)
      from public.cash_handovers h join public.stores s on s.id = h.store_id
     where h.rider_id = auth.uid() and h.rider_answered_at >= now() - interval '7 days'), '[]'::jsonb));
end;
$$;

-- The rider's answer: the amount they handed over and whether it was at this store. Once only (an answer that
-- does not match is for an admin to sort out); the store's record is never changed by it.
create or replace function public.rider_confirm_handover(p_id uuid, p_amount bigint, p_store_ok boolean default true, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  h public.cash_handovers%rowtype;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
begin
  if public.current_role() not in ('rider', 'admin') then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_amount is null or p_amount < 0 or p_amount > 100000000 or p_store_ok is null or char_length(coalesce(v_note, '')) > 300 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  select * into h from public.cash_handovers where id = p_id and rider_id = auth.uid() for update;
  if not found or not h.rider_confirm then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if h.rider_answered_at is not null then
    raise exception 'ALREADY_ANSWERED' using errcode = 'P0001';
  end if;
  update public.cash_handovers set rider_answered_at = now(), rider_amount = p_amount, rider_store_ok = p_store_ok, rider_note = v_note
   where id = h.id;
  return jsonb_build_object('id', h.id, 'amount', h.amount, 'rider_amount', p_amount, 'matches', p_store_ok and p_amount = h.amount);
end;
$$;

-- An admin looked at a handover that does not match and leaves the records as they are, with a note.
create or replace function public.admin_check_handover(p_id uuid, p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare
  h public.cash_handovers%rowtype;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if v_note is null or char_length(v_note) < 3 then
    raise exception 'REASON_REQUIRED' using errcode = 'P0001';
  end if;
  if char_length(v_note) > 300 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  select * into h from public.cash_handovers where id = p_id for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if h.rider_answered_at is null or (h.rider_store_ok and h.rider_amount = h.amount) then
    raise exception 'NOT_A_MISMATCH' using errcode = 'P0001';
  end if;
  update public.cash_handovers set checked_at = now(), checked_by = auth.uid(), check_note = v_note where id = h.id;
end;
$$;

-- As 0163, with the rider's answer and whether it matches ('waiting', 'confirmed', 'mismatch'; null for the
-- handovers recorded before riders confirmed them), and an admin's check of a mismatch.
create or replace function public.staff_cash_handovers(p_day date, p_rider_id uuid, p_store_id uuid default null)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', h.id, 'store_id', h.store_id, 'amount', h.amount, 'note', h.note, 'created_at', h.created_at,
      'received_by', coalesce(nullif(trim(rb.full_name), ''), 'Staff'),
      'corrections', coalesce((select jsonb_agg(jsonb_build_object('old_amount', c.old_amount, 'new_amount', c.new_amount, 'reason', c.reason,
                                                                   'by', coalesce(nullif(trim(cb.full_name), ''), 'Admin'), 'at', c.corrected_at)
                                                order by c.corrected_at)
                                 from public.cash_handover_corrections c left join public.profiles cb on cb.id = c.corrected_by
                                where c.handover_id = h.id), '[]'::jsonb),
      -- cash build (0171).
      'rider_match', case when not h.rider_confirm then null when h.rider_answered_at is null then 'waiting'
                          when h.rider_store_ok and h.rider_amount = h.amount then 'confirmed' else 'mismatch' end,
      'rider_amount', h.rider_amount, 'rider_store_ok', h.rider_store_ok, 'rider_note', h.rider_note, 'rider_answered_at', h.rider_answered_at,
      'checked_at', h.checked_at, 'check_note', h.check_note,
      'checked_by', case when h.checked_by is not null then coalesce((select nullif(trim(x.full_name), '') from public.profiles x where x.id = h.checked_by), 'Admin') end)
    order by h.created_at), '[]'::jsonb)
    from public.cash_handovers h left join public.profiles rb on rb.id = h.received_by
   where h.rider_id = p_rider_id and (h.created_at at time zone 'Asia/Kolkata')::date = p_day
     and (p_store_id is null or h.store_id = p_store_id) and public.is_location_staff(h.store_id);
$$;

-- ---------------------------------------------------------------------------------------------
-- 2. The store hands rider cash to the admin; the admin confirms
-- ---------------------------------------------------------------------------------------------
create table public.store_cash_handovers (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id),
  amount bigint not null check (amount > 0),
  note text check (note is null or char_length(note) <= 300),
  recorded_by uuid references public.profiles (id) on delete set null,
  recorded_at timestamptz not null default now(),
  -- The admin's own record: "I took Rs X" (another amount shows as "Doesn't match").
  admin_answered_at timestamptz,
  admin_by uuid references public.profiles (id) on delete set null,
  admin_amount bigint check (admin_amount is null or admin_amount >= 0),
  admin_note text check (admin_note is null or char_length(admin_note) <= 300)
);
create index store_cash_handovers_store on public.store_cash_handovers (store_id, recorded_at desc);
create index store_cash_handovers_waiting on public.store_cash_handovers (recorded_at) where admin_answered_at is null;
alter table public.store_cash_handovers enable row level security;  -- read through cash_overview
revoke all on table public.store_cash_handovers from public, anon, authenticated;
grant select on table public.store_cash_handovers to service_role;

-- Rider cash still at a store: everything received from riders (handovers as corrected) minus everything handed
-- to the admin (the admin's amount once confirmed, else the store's).
create or replace function core.store_cash_at(p_store_id uuid)
returns bigint language sql stable security definer set search_path = public as $$
  select coalesce((select sum(h.amount) from public.cash_handovers h where h.store_id = p_store_id), 0)::bigint
       - coalesce((select sum(coalesce(s.admin_amount, s.amount)) from public.store_cash_handovers s where s.store_id = p_store_id), 0)::bigint;
$$;

-- The store executive records cash handed to the admin; never more than the store holds.
create or replace function public.staff_record_store_cash(p_store_id uuid, p_amount bigint, p_note text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_at bigint;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
begin
  if p_store_id is null or not public.is_location_staff(p_store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_amount is null or p_amount <= 0 or char_length(coalesce(v_note, '')) > 300 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  perform 1 from public.stores where id = p_store_id for update;  -- two records at once: one after the other
  v_at := core.store_cash_at(p_store_id);
  if p_amount > v_at then
    raise exception 'MORE_THAN_AT_STORE:%', greatest(v_at, 0) using errcode = 'P0001';
  end if;
  insert into public.store_cash_handovers (store_id, amount, note, recorded_by) values (p_store_id, p_amount, v_note, auth.uid())
  returning id into v_id;
  return v_id;
end;
$$;

-- An admin confirms what they took (another amount is kept as theirs and shows as "Doesn't match"). Never the
-- person who recorded it: the store's hand and the admin's are two people.
create or replace function public.admin_confirm_store_cash(p_id uuid, p_amount bigint, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  s public.store_cash_handovers%rowtype;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_amount is null or p_amount < 0 or p_amount > 100000000 or char_length(coalesce(v_note, '')) > 300 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  select * into s from public.store_cash_handovers where id = p_id for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if s.admin_answered_at is not null then
    raise exception 'ALREADY_ANSWERED' using errcode = 'P0001';
  end if;
  if s.recorded_by = auth.uid() then
    raise exception 'SAME_PERSON' using errcode = 'P0001';
  end if;
  if p_amount <> s.amount and v_note is null then
    raise exception 'REASON_REQUIRED' using errcode = 'P0001';
  end if;
  update public.store_cash_handovers set admin_answered_at = now(), admin_by = auth.uid(), admin_amount = p_amount, admin_note = v_note
   where id = s.id;
  return jsonb_build_object('id', s.id, 'amount', s.amount, 'admin_amount', p_amount, 'matches', p_amount = s.amount);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 5. Pausing a rider above the limit
-- ---------------------------------------------------------------------------------------------
create table public.rider_cash_freezes (
  id uuid primary key default gen_random_uuid(),
  rider_id uuid not null references public.profiles (id) on delete cascade,
  reason text not null check (char_length(reason) between 3 and 300),
  held bigint not null,                 -- the cash held when paused
  cash_limit bigint not null,           -- the limit then
  frozen_by uuid references public.profiles (id) on delete set null,
  frozen_at timestamptz not null default now(),
  unfrozen_by uuid references public.profiles (id) on delete set null,
  unfrozen_at timestamptz,
  unfreeze_note text check (unfreeze_note is null or char_length(unfreeze_note) <= 300)
);
-- One pause at a time per rider; the earlier ones stay as the log.
create unique index rider_cash_freezes_open on public.rider_cash_freezes (rider_id) where unfrozen_at is null;
alter table public.rider_cash_freezes enable row level security;  -- read through cash_overview and rider_cash_status
revoke all on table public.rider_cash_freezes from public, anon, authenticated;
grant select on table public.rider_cash_freezes to service_role;

create or replace function core.rider_frozen(p_rider_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.rider_cash_freezes f where f.rider_id = p_rider_id and f.unfrozen_at is null);
$$;

create or replace function public.admin_freeze_rider(p_rider_id uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
  v_held bigint;
  v_limit bigint := (core.cash_rules()).rider_cash_limit;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if v_reason is null or char_length(v_reason) < 3 then
    raise exception 'REASON_REQUIRED' using errcode = 'P0001';
  end if;
  if char_length(v_reason) > 300 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  perform 1 from public.profiles where id = p_rider_id for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if core.rider_frozen(p_rider_id) then
    raise exception 'ALREADY_PAUSED' using errcode = 'P0001';
  end if;
  -- The owner's rule: only above the limit.
  v_held := core.rider_cash_held(p_rider_id);
  if v_held <= v_limit then
    raise exception 'NOT_OVER_LIMIT' using errcode = 'P0001';
  end if;
  insert into public.rider_cash_freezes (rider_id, reason, held, cash_limit, frozen_by) values (p_rider_id, v_reason, v_held, v_limit, auth.uid());
  return jsonb_build_object('rider_id', p_rider_id, 'held', v_held, 'limit', v_limit);
end;
$$;

create or replace function public.admin_unfreeze_rider(p_rider_id uuid, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_note text := nullif(trim(coalesce(p_note, '')), '');
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if char_length(coalesce(v_note, '')) > 300 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  update public.rider_cash_freezes set unfrozen_at = now(), unfrozen_by = auth.uid(), unfreeze_note = v_note
   where rider_id = p_rider_id and unfrozen_at is null;
  if not found then
    raise exception 'NOT_PAUSED' using errcode = 'P0001';
  end if;
end;
$$;

-- As 0116, with a paused rider serving no store: the one place the pool, taking from it, the automatic
-- assignment (and its trips), the morning rounds, the store's count of riders and giving a rider by hand all ask.
-- Orders already with the rider do not ask it, so they carry on.
create or replace function public.rider_serves_store(p_rider_id uuid, p_store_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select case
           -- cash build (0171): paused by an admin (cash above the limit): no new orders anywhere.
           when core.rider_frozen(p_rider_id) then false
           when (select role from public.profiles where id = p_rider_id) = 'admin' then true
           when exists (select 1 from public.stores where id = p_store_id and is_demo)
             then exists (select 1 from public.store_members where user_id = p_rider_id and store_id = p_store_id and role = 'delivery')
           when exists (select 1 from public.store_members where user_id = p_rider_id and role = 'delivery')
             then exists (select 1 from public.store_members where user_id = p_rider_id and store_id = p_store_id and role = 'delivery')
           else not exists (select 1 from public.stores where id = p_store_id and kind = 'retailer' and delivery_mode = 'self')
         end;
$$;

-- As 0163, with a paused rider refused by name (RIDER_PAUSED) before the store check would refuse them.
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
  -- cash build (0171).
  if p_rider_id is not null and p_rider_id is distinct from o.rider_id and core.rider_frozen(p_rider_id) then
    raise exception 'RIDER_PAUSED' using errcode = 'P0001';
  end if;
  if p_rider_id is not null and p_rider_id is distinct from o.rider_id and not public.rider_serves_store(p_rider_id, o.store_id) then
    raise exception 'RIDER_NOT_FOR_STORE' using errcode = 'P0001';
  end if;
  update public.orders set rider_id = p_rider_id where id = p_order_id;
  perform public.append_order_event(p_order_id, o.status,
    case when p_rider_id is null then 'Rider unassigned' else 'Rider assigned' end, auth.uid());
end;
$$;

-- As 0068, with paused riders left out of new 2-day plans (a plan made before keeps them).
create or replace function core.two_day_plan_input(p_store_id uuid, p_slot_start timestamptz)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  w public.delivery_slot_windows%rowtype := core.slot_window(p_store_id, p_slot_start);
  v_day date := (p_slot_start at time zone 'Asia/Kolkata')::date;
  t record;
  r public.delivery_rules%rowtype;
begin
  select * into r from public.delivery_rules where id;
  select * into t from core.shift_times(w.id, v_day);
  return jsonb_build_object(
    'store', (select jsonb_build_object('id', s.id, 'name', s.name, 'lat', s.lat, 'lng', s.lng) from public.stores s where s.id = p_store_id),
    'window_id', w.id,
    'slot_start', t.slot_start,
    'slot_end', t.slot_end,
    'depart_at', t.slot_start - make_interval(mins => r.pickup_lead_min),
    'rules', jsonb_build_object('stop_min', r.stop_min, 'area_radius_m', r.area_radius_m, 'avg_speed_kmh', r.avg_speed_kmh, 'road_factor', r.road_factor),
    'riders', coalesce((
      select jsonb_agg(jsonb_build_object('rider_id', sh.rider_id, 'name', p.full_name, 'vehicle_type', l.vehicle_type, 'max_kg', l.max_kg, 'max_drops', l.max_drops)
                       order by l.max_drops desc, p.full_name, sh.rider_id)
        from public.rider_shifts sh
        join public.profiles p on p.id = sh.rider_id and p.role = 'rider'
        cross join lateral core.rider_work(sh.rider_id) wk
        cross join lateral core.rider_slot_limits(sh.rider_id, w.id) l
       where sh.window_id = w.id and sh.day = v_day and wk.two_day
         and not core.rider_frozen(sh.rider_id)), '[]'::jsonb),  -- cash build (0171)
    'orders', coalesce((
      select jsonb_agg(jsonb_build_object('order_id', o.id, 'order_number', o.order_number,
                                          'lat', (o.address_snapshot->>'lat')::double precision, 'lng', (o.address_snapshot->>'lng')::double precision,
                                          'kg', core.order_weight_kg(o.id), 'drops', core.order_drops(o.id)) order by o.order_number)
        from public.orders o
       where o.store_id = p_store_id and o.slot_start = t.slot_start and o.status = any (core.two_day_open_statuses())
         and o.address_snapshot->>'lat' ~ '^-?[0-9.]+$' and o.address_snapshot->>'lng' ~ '^-?[0-9.]+$'), '[]'::jsonb));
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Ops > Cash: the stores' cash (staff of the store and admins), riders' cash and what needs a look (admins)
-- ---------------------------------------------------------------------------------------------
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
                     coalesce((select sum(h.amount) from public.cash_handovers h where h.store_id = s.id), 0)::bigint as received,
                     coalesce((select sum(h.amount) from public.cash_handovers h where h.store_id = s.id and h.created_at < v_store_cut), 0)::bigint as received_old,
                     coalesce((select sum(coalesce(c.admin_amount, c.amount)) from public.store_cash_handovers c where c.store_id = s.id), 0)::bigint as handed,
                     coalesce((select sum(c.admin_amount) from public.store_cash_handovers c where c.store_id = s.id and c.admin_answered_at is not null), 0)::bigint as confirmed,
                     coalesce((select sum(c.amount) from public.store_cash_handovers c where c.store_id = s.id and c.admin_answered_at is null), 0)::bigint as waiting
                from public.stores s
               where (p_store_id is null or s.id = p_store_id) and public.is_location_staff(s.id)
                 and (exists (select 1 from public.cash_handovers h where h.store_id = s.id)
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

-- ---------------------------------------------------------------------------------------------
-- 3. The alerts and their timed job
-- ---------------------------------------------------------------------------------------------
alter table public.console_alerts drop constraint console_alerts_kind_check;
alter table public.console_alerts add constraint console_alerts_kind_check
  -- extra_payment (pay, 0160), refund_failed (money, 0161) and b2b_dues (b2bfix, 0162) kept; cash build (0171): 'cash'.
  check (kind in ('low_stock', 'login_codes', 'cold_wait', 'road_map', 'no_rider', 'extra_payment', 'refund_failed', 'b2b_dues', 'cash'));
alter table public.console_alerts drop constraint console_alerts_close_reason_check;
alter table public.console_alerts add constraint console_alerts_close_reason_check
  check (close_reason in ('back_in_stock', 'level_changed', 'seen', 'not_listed', 'order_moved', 'road_map_back', 'rider_assigned',
                          'refund_retried', 'refund_paid', 'refund_done',
                          -- cash build (0171): the cash was handed over or confirmed, or is back under the amount.
                          'cash_settled'));
-- One open cash alert per case and rider, store or handover.
create unique index console_alerts_open_cash on public.console_alerts ((details->>'what'), (details->>'key')) where kind = 'cash' and closed_at is null;

-- Every cash alert that should be open now (what, key, store, details). Amounts in paise; cash as collected
-- (payments by the rider) and handed over (handovers as corrected), each a running balance.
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
           coalesce((select sum(h.amount) from public.cash_handovers h where h.store_id = s.id), 0)::bigint as received,
           coalesce((select sum(h.amount) from public.cash_handovers h where h.store_id = s.id and h.created_at < (select store_cut from cut)), 0)::bigint as received_old,
           coalesce((select sum(coalesce(c.admin_amount, c.amount)) from public.store_cash_handovers c where c.store_id = s.id), 0)::bigint as handed
      from public.stores s
     where exists (select 1 from public.cash_handovers h where h.store_id = s.id)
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

-- Opens the cash alerts that hold now, keeps their figures current, and closes the ones that no longer hold.
-- One run at a time (a second run at the same moment answers busy).
create or replace function public.run_cash_checks()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_now timestamptz := now();
  v_opened integer;
  v_closed integer;
  v_updated integer;
begin
  if not pg_try_advisory_xact_lock(hashtext('ration-cash-checks')) then
    return jsonb_build_object('busy', true);
  end if;
  if to_regclass('pg_temp.cash_want') is null then
    create temp table cash_want (what text, key text, store_id uuid, details jsonb) on commit drop;
  else
    truncate cash_want;  -- a second run in the same transaction
  end if;
  insert into cash_want select * from core.cash_alerts_wanted(v_now);
  update public.console_alerts a set closed_at = v_now, close_reason = 'cash_settled', updated_at = v_now
   where a.kind = 'cash' and a.closed_at is null
     and not exists (select 1 from cash_want w where w.what = a.details->>'what' and w.key = a.details->>'key');
  get diagnostics v_closed = row_count;
  update public.console_alerts a set details = w.details, store_id = w.store_id, updated_at = v_now
    from cash_want w
   where a.kind = 'cash' and a.closed_at is null and w.what = a.details->>'what' and w.key = a.details->>'key'
     and a.details is distinct from w.details;
  get diagnostics v_updated = row_count;
  insert into public.console_alerts (kind, store_id, details, opened_at, updated_at)
  select 'cash', w.store_id, w.details, v_now, v_now from cash_want w
   where not exists (select 1 from public.console_alerts a where a.kind = 'cash' and a.closed_at is null
                       and a.details->>'what' = w.what and a.details->>'key' = w.key)
  on conflict do nothing;
  get diagnostics v_opened = row_count;
  return jsonb_build_object('opened', v_opened, 'closed', v_closed, 'updated', v_updated);
end;
$$;

-- For projects where pg_cron is enabled after the migrations ran (the runner calls it at every start).
create or replace function public.schedule_cash_checks_job()
returns text language plpgsql security definer set search_path = public as $$
begin
  if to_regnamespace('cron') is null then
    return 'pg_cron is not enabled: enable it under Database, Extensions, then run this again';
  end if;
  perform cron.schedule('ration-cash-checks', '*/10 * * * *', 'select public.run_cash_checks()');
  return 'scheduled';
end;
$$;

do $$
begin
  if to_regnamespace('cron') is not null then
    perform cron.schedule('ration-cash-checks', '*/10 * * * *', 'select public.run_cash_checks()');
  end if;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------------------------
revoke execute on function core.cash_rules(), core.rider_frozen(uuid), core.store_cash_at(uuid), core.cash_alerts_wanted(timestamptz)
  from public, anon, authenticated, service_role;
revoke execute on function public.run_cash_checks(), public.schedule_cash_checks_job() from public, anon, authenticated, service_role;
grant execute on function public.run_cash_checks() to service_role;
revoke execute on function public.admin_cash_rules(), public.admin_set_cash_rules(jsonb), public.rider_cash_status(),
  public.rider_confirm_handover(uuid, bigint, boolean, text), public.admin_check_handover(uuid, text),
  public.staff_record_store_cash(uuid, bigint, text), public.admin_confirm_store_cash(uuid, bigint, text),
  public.admin_freeze_rider(uuid, text), public.admin_unfreeze_rider(uuid, text), public.cash_overview(uuid)
  from public, anon, service_role;
grant execute on function public.admin_cash_rules(), public.admin_set_cash_rules(jsonb), public.rider_cash_status(),
  public.rider_confirm_handover(uuid, bigint, boolean, text), public.admin_check_handover(uuid, text),
  public.staff_record_store_cash(uuid, bigint, text), public.admin_confirm_store_cash(uuid, bigint, text),
  public.admin_freeze_rider(uuid, text), public.admin_unfreeze_rider(uuid, text), public.cash_overview(uuid)
  to authenticated;
-- Replaced functions keep their grants (staff_assign_rider, staff_cash_handovers: authenticated; rider_serves_store
-- as before, used by the row rules); stated again for the two that 0163 granted.
revoke execute on function public.staff_assign_rider(uuid, uuid) from public, anon;
grant execute on function public.staff_assign_rider(uuid, uuid) to authenticated;
revoke execute on function public.staff_cash_handovers(date, uuid, uuid) from public, anon, service_role;
grant execute on function public.staff_cash_handovers(date, uuid, uuid) to authenticated;

comment on table public.store_cash_handovers is 'Rider cash a store hands to the admin (recorded by the store), and the admin''s own confirmation of what they took (0171).';
comment on table public.rider_cash_freezes is 'A rider paused from delivering by an admin while above the cash limit, with the reason; unpaused by an admin (0171). Never by itself.';
comment on table public.cash_rules is 'Rider cash limit, store alert amount and the two handover times (0171; Console > Riders > Delivery rules > Cash).';
