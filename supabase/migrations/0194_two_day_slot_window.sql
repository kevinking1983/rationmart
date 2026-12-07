-- 0194: 2-day orders: change the slot once, deliver again instead of failing (point 217, built and kept Off), and a
-- one-hour window from the released plan, then the live map (point 218). Build "twoday", pause of 6 Dec 2026. 2-day
-- only (customers' section; B2B and 10-minute are not touched). Fixed rules the owner sets in the Console; no AI.
--
-- Point 217, behind one Settings switch kept Off (two_day_rules.slot_change_on; Riders > Delivery rules > "2-day
-- customers: slot change, redelivery and the window"; settings log 'two_day_rules'). While Off nothing changes for
-- anyone: the customer sees neither choice, nothing is offered, both functions refuse (TWO_DAY_CHANGES_OFF).
-- 1. "Change delivery slot" (order_change_slot): the customer moves an open 2-day order to another free slot, once per
--    order (two_day_slot_changes, one row per order), until the order's own slot cut-off (delivery_rules.cutoff_time the
--    day before, 20:00) and before a rider has it. The new slot must be offered now and have room for the order's drops,
--    checked live on the server under a lock (core.slot_capacity, 0068) and checked again once the order is in it.
--    Nothing else changes: not a cancellation, same items, same money. Logged in the order's history.
-- 2. Nobody home: when the rider gives up "Customer not answering" at the door (rider_ask_failed_delivery, 0073; the
--    trigger two_day_redelivery_offer on order_door), a 2-day order gets one offer (two_day_redeliveries, once per
--    order): "Deliver in another slot" for the redelivery fee (two_day_rules.redelivery_fee, ₹40 to start), chosen within
--    two_day_rules.redelivery_hours (24 to start). The customer is told in Account > Messages (and a push) and on the
--    order page. While the offer is open support cannot file the failed delivery (REDELIVERY_OFFERED); once it lapses,
--    today's failed-delivery rules apply unchanged (support files it, an admin approves, the penalty, 0073/0093).
--    Choosing (order_redeliver, by the customer, logged under them): the slot is checked as above, the order goes back
--    to "ready" with no rider (the bags stay packed at the godown) in the new slot, so the next plan takes it; the door
--    record is cleared for the new visit (its events stay as proof); the fee is added to the order's delivery fee and
--    collected at the door (cash or UPI) with the order: on a cash order with the rest, on an order paid ahead as a
--    pay-on-delivery part of the fee only (order_cash_to_collect; orders.redelivery_fee for the rider app). Money is
--    worked out on the server from the offer, never sent by the app.
--
-- Point 218 (no switch: what the customer sees of a plan that is already made and released):
-- 1. The window: the released plan's stop time (two_day_stops.eta, worked out from the road map by plan-two-day; a plan
--    without the road map is never released, 0088) widened to two_day_rules.window_min (60 to start), rounded to 5
--    minutes and kept inside the slot (core.two_day_window). No released plan: only the slot. Never a straight-line
--    guess.
-- 2. At the plan's release (22:00, or earlier by staff; core.two_day_release), one message per order through the one
--    message function (message_add, 0186; kind delivery_window, kept in Account > Messages and pushed): "Your RationMart
--    order comes tomorrow between 8:30 am and 9:30 am." A plan changed after release (orders moved: the plan saved
--    again and released at once) updates the window; the customer is told of a change once (two_day_windows keeps what
--    was told). An order moved to another slot gets its first message again for the new slot.
-- 3. The order page shows the window (two_day_order) until the order is picked up; then the live map (0140) as for
--    10-minute orders. The same in Console 1 (the order page's 2-day card) and so in Console 2.
--
-- New: tables two_day_rules (settings), two_day_slot_changes, two_day_redeliveries, two_day_windows; column
-- orders.redelivery_fee; functions core.two_day_rules, public.admin_two_day_rules, public.admin_set_two_day_rules,
-- core.clock_words, core.day_words, core.slot_words, core.two_day_cutoff, core.two_day_window, core.two_day_slot_options,
-- core.two_day_slot_take, core.two_day_slot_recheck, core.two_day_tell_windows, core.two_day_redelivery_offer (trigger),
-- public.two_day_order, public.order_change_slot, public.order_redeliver; trigger two_day_redelivery_offer on order_door,
-- log_setting_change on two_day_rules.
-- Replaced (latest definition in brackets): core.two_day_release (0088), with the window messages after the riders are
-- assigned; public.support_request_failed_delivery (0093), refusing while a redelivery offer is open (switch On only);
-- public.order_cash_to_collect (0058), with the redelivery fee of an order paid ahead; core.setup_switches (0191), with
-- the new switch as a ready feature.
-- Altered: orders (redelivery_fee). As 0062: nothing here is callable without a login.

-- ---------------------------------------------------------------------------------------------
-- 1. Settings
-- ---------------------------------------------------------------------------------------------
create table public.two_day_rules (
  id boolean primary key default true check (id),
  -- Point 217's switch: slot change and redelivery. Off until the owner turns it on.
  slot_change_on boolean not null default false,
  -- The redelivery fee (paise) and how long the customer has to choose (hours).
  redelivery_fee bigint not null default 4000 check (redelivery_fee between 0 and 50000),
  redelivery_hours integer not null default 24 check (redelivery_hours between 1 and 72),
  -- Point 218: the window's width around the planned stop time (minutes).
  window_min integer not null default 60 check (window_min between 30 and 180),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.two_day_rules (id) values (true) on conflict do nothing;
alter table public.two_day_rules enable row level security;  -- no policies: the functions below
revoke all on table public.two_day_rules from public, anon, authenticated;
grant select on table public.two_day_rules to service_role;
create trigger log_setting_change after update on public.two_day_rules
  for each row execute function core.log_setting_change('two_day_rules');
comment on table public.two_day_rules is 'twoday build (0194, points 217 and 218): the 2-day slot change and redelivery switch (Off), the redelivery fee and hours, the window width. Fixed rules the owner sets, not AI.';

create or replace function core.two_day_rules()
returns public.two_day_rules language sql stable security definer set search_path = public as $$
  select r from public.two_day_rules r where r.id;
$$;

create or replace function public.admin_two_day_rules()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform core.require_admin();
  return (select to_jsonb(r) - 'id' - 'updated_by' || jsonb_build_object('updated_by_name', coalesce(p.full_name, p.phone))
            from public.two_day_rules r left join public.profiles p on p.id = r.updated_by where r.id);
end;
$$;

-- Only the values sent change; a value outside its range is refused (BAD_RULES).
create or replace function public.admin_set_two_day_rules(p_rules jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v public.two_day_rules%rowtype := core.two_day_rules();
begin
  perform core.require_admin();
  if p_rules is null or jsonb_typeof(p_rules) <> 'object' or v.id is null
     or exists (select 1 from jsonb_object_keys(p_rules) k where k not in ('slot_change_on', 'redelivery_fee', 'redelivery_hours', 'window_min')) then
    raise exception 'BAD_RULES' using errcode = 'P0001';
  end if;
  begin
    v.slot_change_on := coalesce((p_rules->>'slot_change_on')::boolean, v.slot_change_on);
    v.redelivery_fee := coalesce((p_rules->>'redelivery_fee')::bigint, v.redelivery_fee);
    v.redelivery_hours := coalesce((p_rules->>'redelivery_hours')::integer, v.redelivery_hours);
    v.window_min := coalesce((p_rules->>'window_min')::integer, v.window_min);
    update public.two_day_rules
       set slot_change_on = v.slot_change_on, redelivery_fee = v.redelivery_fee, redelivery_hours = v.redelivery_hours,
           window_min = v.window_min, updated_at = now(), updated_by = auth.uid()
     where id and (slot_change_on, redelivery_fee, redelivery_hours, window_min)
                  is distinct from (v.slot_change_on, v.redelivery_fee, v.redelivery_hours, v.window_min);
  exception when check_violation or invalid_text_representation or numeric_value_out_of_range or not_null_violation then
    raise exception 'BAD_RULES' using errcode = 'P0001';
  end;
  return public.admin_two_day_rules();
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 2. Records
-- ---------------------------------------------------------------------------------------------
-- The redelivery fee added to an order (paise), so the delivery app knows what to collect at the door on an order paid
-- ahead (its delivery fee and total already include it).
alter table public.orders add column redelivery_fee bigint not null default 0 check (redelivery_fee >= 0);
comment on column public.orders.redelivery_fee is 'twoday (0194, point 217): the redelivery fee added to this order (in its delivery fee and total), collected at the door.';

-- A 2-day order's one slot change, by the customer.
create table public.two_day_slot_changes (
  order_id uuid primary key references public.orders (id) on delete cascade,
  from_start timestamptz not null,
  from_end timestamptz,
  to_start timestamptz not null,
  to_end timestamptz,
  changed_by uuid references public.profiles (id) on delete set null,
  changed_at timestamptz not null default now()
);

-- A 2-day order's one redelivery offer after nobody was home, and the customer's choice.
create table public.two_day_redeliveries (
  order_id uuid primary key references public.orders (id) on delete cascade,
  offered_at timestamptz not null default now(),
  expires_at timestamptz not null,
  fee bigint not null check (fee >= 0),
  from_start timestamptz,
  from_end timestamptz,
  chosen_at timestamptz,
  chosen_by uuid references public.profiles (id) on delete set null,
  to_start timestamptz,
  to_end timestamptz,
  message_id uuid,   -- the message in Account > Messages (notify_sends; purged with it, so no reference)
  check ((chosen_at is null) = (to_start is null))
);
create index two_day_redeliveries_open_idx on public.two_day_redeliveries (expires_at) where chosen_at is null;

-- What a customer was told of their order's window, for the change message once.
create table public.two_day_windows (
  order_id uuid primary key references public.orders (id) on delete cascade,
  slot_start timestamptz not null,
  plan_id uuid references public.two_day_plans (id) on delete set null,
  window_from timestamptz not null,
  window_to timestamptz not null,
  told_at timestamptz not null default now(),
  changed_at timestamptz,   -- the one "New delivery time" message
  updated_at timestamptz not null default now()
);

alter table public.two_day_slot_changes enable row level security;
alter table public.two_day_redeliveries enable row level security;
alter table public.two_day_windows enable row level security;
-- Read through two_day_order only.
revoke all on table public.two_day_slot_changes, public.two_day_redeliveries, public.two_day_windows from public, anon, authenticated;
grant select on table public.two_day_slot_changes, public.two_day_redeliveries, public.two_day_windows to service_role;

-- ---------------------------------------------------------------------------------------------
-- 3. Helpers
-- ---------------------------------------------------------------------------------------------
-- "8:30 am", "9 am" in India time (":00" dropped, as the app's slots).
create or replace function core.clock_words(p_at timestamptz)
returns text language sql immutable as $$
  select replace(to_char(p_at at time zone 'Asia/Kolkata', 'FMHH12:MI'), ':00', '') || ' ' || to_char(p_at at time zone 'Asia/Kolkata', 'am');
$$;

-- "today", "tomorrow" or "on Sat 7 Dec" (India days).
create or replace function core.day_words(p_at timestamptz)
returns text language sql stable as $$
  select case (p_at at time zone 'Asia/Kolkata')::date - (now() at time zone 'Asia/Kolkata')::date
           when 0 then 'today' when 1 then 'tomorrow'
           else 'on ' || to_char(p_at at time zone 'Asia/Kolkata', 'Dy FMDD Mon') end;
$$;

-- "Sat 7 Dec, 9 am–1 pm".
create or replace function core.slot_words(p_start timestamptz, p_end timestamptz)
returns text language sql immutable as $$
  select to_char(p_start at time zone 'Asia/Kolkata', 'Dy FMDD Mon') || ', ' || core.clock_words(p_start)
         || coalesce('–' || core.clock_words(p_end), '');
$$;

-- A slot's cut-off: the cut-off time the day before (0068).
create or replace function core.two_day_cutoff(p_slot_start timestamptz)
returns timestamptz language sql stable security definer set search_path = public as $$
  select ((((p_slot_start at time zone 'Asia/Kolkata')::date - 1) + r.cutoff_time) at time zone 'Asia/Kolkata')
    from public.delivery_rules r where r.id;
$$;

-- The order's window from its slot's released plan (made with the road map), widened to the window's width around the
-- stop time, rounded to 5 minutes and kept inside the slot. Nothing without a released plan.
create or replace function core.two_day_window(p_order_id uuid, out window_from timestamptz, out window_to timestamptz,
                                               out eta timestamptz, out plan_id uuid, out released_at timestamptz)
language sql stable security definer set search_path = public as $$
  with x as (
    select st.eta, pl.id as plan_id, pl.released_at, pl.slot_start, pl.slot_end,
           make_interval(mins => (select r.window_min from public.two_day_rules r where r.id)) as width
      from public.orders o
      join public.two_day_stops st on st.order_id = o.id
      join public.two_day_plans pl on pl.id = st.plan_id and pl.status = 'released' and pl.travel = 'osrm'
                                  and pl.store_id = o.store_id and pl.slot_start = o.slot_start
     where o.id = p_order_id and o.channel = 'two_day'
     order by pl.released_at desc nulls last, pl.made_at desc
     limit 1
  ), c as (
    select x.*, greatest(to_timestamp(round(extract(epoch from x.eta - x.width / 2) / 300) * 300), x.slot_start) as s from x
  )
  select greatest(c.slot_start, least(c.s + c.width, c.slot_end) - c.width), least(c.s + c.width, c.slot_end), c.eta, c.plan_id, c.released_at
    from c;
$$;

-- The slots an order may move to now: offered (before their cut-off, riders rostered), not its own, with room for its
-- drops (orders, at a godown on the old rule). Soonest first, with the customer's level words (0068).
create or replace function core.two_day_slot_options(p_order_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('slot_start', c.slot_start, 'slot_end', c.slot_end,
                                               'level', case when (c.capacity - c.used - n.need) * 100 < c.capacity * r.few_left_pct then 'few_left' else 'open' end)
                            order by c.slot_start), '[]'::jsonb)
    from public.orders o
    cross join lateral core.slot_capacity(o.store_id) c
    cross join public.delivery_rules r
    cross join lateral (select case when c.from_roster then core.order_drops(o.id) else 1 end as need) n
   where o.id = p_order_id and r.id and c.offered and c.slot_start is distinct from o.slot_start
     and c.capacity - c.used >= n.need;
$$;

-- Checks a slot the order moves into, under the slot's lock: offered now and room for the order. Returns its end.
create or replace function core.two_day_slot_take(p_order_id uuid, p_slot_start timestamptz)
returns timestamptz language plpgsql security definer set search_path = public as $$
declare
  o public.orders%rowtype;
  c record;
begin
  select * into o from public.orders where id = p_order_id;
  if p_slot_start is null then
    raise exception 'SLOT_UNAVAILABLE' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtext('two_day_slot:' || o.store_id::text || p_slot_start::text));
  select * into c from core.slot_capacity(o.store_id, (p_slot_start at time zone 'Asia/Kolkata')::date, 1) x where x.slot_start = p_slot_start;
  if c.slot_start is null or not c.offered then
    raise exception 'SLOT_UNAVAILABLE' using errcode = 'P0001';
  end if;
  if c.capacity - c.used < (case when c.from_roster then core.order_drops(o.id) else 1 end) then
    raise exception 'SLOT_FULL' using errcode = 'P0001';
  end if;
  return c.slot_end;
end;
$$;

-- Once the order is in the slot: refused if the slot is over its capacity after all (as orders_slot_fits, 0068).
create or replace function core.two_day_slot_recheck(p_store_id uuid, p_slot_start timestamptz)
returns void language plpgsql security definer set search_path = public as $$
declare
  c record;
begin
  select * into c from core.slot_capacity(p_store_id, (p_slot_start at time zone 'Asia/Kolkata')::date, 1) x where x.slot_start = p_slot_start;
  if c.slot_start is not null and c.used > c.capacity then
    raise exception 'SLOT_FULL' using errcode = 'P0001';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 4. Point 218: the window message at the plan's release (and once for a change)
-- ---------------------------------------------------------------------------------------------
-- For each open order of a released plan not picked up yet: the first message for its slot, or, when the window
-- moved, one "New delivery time" message (later moves only update the order page). A message that cannot be kept
-- never stops the release. Returns the messages added.
create or replace function core.two_day_tell_windows(p_plan_id uuid)
returns integer language plpgsql security definer set search_path = public as $$
declare
  s record;
  w record;
  t public.two_day_windows%rowtype;
  v_n integer := 0;
begin
  for s in
    select o.id, o.user_id, o.slot_start
      from public.two_day_stops st
      join public.two_day_plans pl on pl.id = st.plan_id and pl.status = 'released' and pl.travel = 'osrm'
      join public.orders o on o.id = st.order_id
     where st.plan_id = p_plan_id and o.channel = 'two_day' and o.slot_start = pl.slot_start
       and o.status in ('placed', 'accepted', 'packing', 'ready')
     order by st.route_id, st.seq
  loop
    select * into w from core.two_day_window(s.id);
    continue when w.window_from is null or w.plan_id is distinct from p_plan_id;
    select * into t from public.two_day_windows where order_id = s.id;
    begin
      if t.order_id is null or t.slot_start is distinct from s.slot_start then
        insert into public.two_day_windows (order_id, slot_start, plan_id, window_from, window_to, told_at, changed_at, updated_at)
        values (s.id, s.slot_start, p_plan_id, w.window_from, w.window_to, now(), null, now())
        on conflict (order_id) do update set slot_start = excluded.slot_start, plan_id = excluded.plan_id, window_from = excluded.window_from,
          window_to = excluded.window_to, told_at = excluded.told_at, changed_at = null, updated_at = now();
        perform public.message_add(s.user_id, 'delivery_window', 'Your delivery time',
          format('Your RationMart order comes %s between %s and %s.', core.day_words(w.window_from), core.clock_words(w.window_from), core.clock_words(w.window_to)),
          s.id, null, true);
        v_n := v_n + 1;
      elsif (t.window_from, t.window_to) is distinct from (w.window_from, w.window_to) then
        update public.two_day_windows set plan_id = p_plan_id, window_from = w.window_from, window_to = w.window_to,
                                          changed_at = coalesce(changed_at, now()), updated_at = now()
         where order_id = s.id;
        if t.changed_at is null then
          perform public.message_add(s.user_id, 'delivery_window', 'New delivery time',
            format('Your RationMart order now comes %s between %s and %s.', core.day_words(w.window_from), core.clock_words(w.window_from), core.clock_words(w.window_to)),
            s.id, null, true);
          v_n := v_n + 1;
        end if;
      elsif t.plan_id is distinct from p_plan_id then
        update public.two_day_windows set plan_id = p_plan_id, updated_at = now() where order_id = s.id;
      end if;
    exception when others then
      raise warning 'two_day_tell_windows: order %: %', s.id, sqlerrm;
    end;
  end loop;
  return v_n;
end;
$$;

-- As 0088 (a plan made without the road-map engine is never released), with the window messages once the riders are
-- assigned (twoday, 0194, point 218).
create or replace function core.two_day_release(p_plan_id uuid, p_actor uuid)
returns integer language plpgsql security definer set search_path = public as $$
declare
  s record;
  v_n integer := 0;
begin
  if (select travel from public.two_day_plans where id = p_plan_id) = 'straight_line' then
    raise exception 'ROAD_MAP_OFF' using errcode = 'P0001';
  end if;
  update public.two_day_plans set status = 'released', released_at = coalesce(released_at, now()), released_by = coalesce(released_by, p_actor)
   where id = p_plan_id and status in ('draft', 'released');
  if not found then
    raise exception 'PLAN_NOT_FOUND' using errcode = 'P0001';
  end if;
  for s in
    select st.order_id, r.rider_id, o.status
      from public.two_day_stops st join public.two_day_routes r on r.id = st.route_id
      join public.orders o on o.id = st.order_id
     where st.plan_id = p_plan_id and o.status = any (core.two_day_open_statuses()) and o.status not in ('picked_up', 'out_for_delivery')
       and o.rider_id is distinct from r.rider_id
     order by r.rider_id, st.seq
  loop
    update public.orders set rider_id = s.rider_id where id = s.order_id;
    perform public.append_order_event(s.order_id, s.status,
      case when p_actor is null then 'Rider assigned from the 2-day plan (released automatically)' else 'Rider assigned from the 2-day plan' end, p_actor);
    v_n := v_n + 1;
  end loop;
  -- twoday (0194, point 218): each customer's window, from the plan's stop times.
  perform core.two_day_tell_windows(p_plan_id);
  return v_n;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 5. Point 217: nobody home, the redelivery offer
-- ---------------------------------------------------------------------------------------------
-- The rider gave up "Customer not answering" on a 2-day order (0073): with the switch On, one offer per order.
create or replace function core.two_day_redelivery_offer()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  r public.two_day_rules%rowtype := core.two_day_rules();
  o public.orders%rowtype;
  v_until timestamptz;
  v_msg uuid;
begin
  if new.gave_up_at is null or new.gave_up_kind is distinct from 'not_answering'
     or (tg_op = 'UPDATE' and old.gave_up_at is not null) or not coalesce(r.slot_change_on, false) then
    return null;
  end if;
  select * into o from public.orders where id = new.order_id;
  if o.channel is distinct from 'two_day' or o.slot_start is null or o.status not in ('picked_up', 'out_for_delivery')
     or exists (select 1 from public.two_day_redeliveries d where d.order_id = o.id) then
    return null;
  end if;
  v_until := now() + make_interval(hours => r.redelivery_hours);
  insert into public.two_day_redeliveries (order_id, offered_at, expires_at, fee, from_start, from_end)
  values (o.id, now(), v_until, r.redelivery_fee, o.slot_start, o.slot_end);
  perform public.append_order_event(o.id, o.status,
    format('Nobody home: the customer can choose another slot until %s %s (redelivery fee ₹%s); after that the failed-delivery rules apply',
           core.clock_words(v_until), core.day_words(v_until), public.rupees_text(r.redelivery_fee)), null);
  begin
    v_msg := public.message_add(o.user_id, 'redelivery', 'We couldn''t reach you',
      format('Your delivery partner couldn''t reach you at the door. Choose another slot by %s %s and we''ll bring your order again%s. Otherwise the failed-delivery charge applies.',
             core.clock_words(v_until), core.day_words(v_until),
             case when r.redelivery_fee > 0 then ' for ₹' || public.rupees_text(r.redelivery_fee) else '' end),
      o.id, null, true);
    update public.two_day_redeliveries set message_id = v_msg where order_id = o.id;
  exception when others then
    raise warning 'two_day_redelivery_offer: message for %: %', o.id, sqlerrm;  -- the offer stands; the order page shows it
  end;
  return null;
end;
$$;
create trigger two_day_redelivery_offer after insert or update of gave_up_at on public.order_door
  for each row execute function core.two_day_redelivery_offer();

-- As 0093; with the switch On (twoday, 0194), a failed delivery is not filed while the customer may still choose another
-- slot (REDELIVERY_OFFERED). Once the offer lapses, as before.
create or replace function public.support_request_failed_delivery(p_ticket_id uuid, p_reason text, p_goods text, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v public.support_tickets%rowtype := public.support_request_ticket(p_ticket_id, 'failed_delivery');
  v_order public.orders%rowtype;
  v_prepaid bigint;
begin
  select * into v_order from public.orders where id = v.order_id;
  if not found then
    raise exception 'ORDER_REQUIRED' using errcode = 'P0001';
  end if;
  if p_reason not in ('customer_not_responding', 'problem_on_the_way', 'refused') or p_goods not in ('back_in_stock', 'lost') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if v_order.status not in ('picked_up', 'out_for_delivery') then
    raise exception 'NOT_OUT_FOR_DELIVERY' using errcode = 'P0001';
  end if;
  -- twoday (0194, point 217): the customer's redelivery choice comes first.
  if coalesce((core.two_day_rules()).slot_change_on, false)
     and exists (select 1 from public.two_day_redeliveries d where d.order_id = v_order.id and d.chosen_at is null and d.expires_at > now()) then
    raise exception 'REDELIVERY_OFFERED' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.support_approvals a join public.support_tickets t on t.id = a.ticket_id
              where t.order_id = v_order.id and a.kind = 'failed_delivery' and a.status = 'pending') then
    raise exception 'REQUEST_PENDING' using errcode = 'P0001';
  end if;
  v_prepaid := core.order_prepaid(v_order.id);
  return public.support_file_request(p_ticket_id, 'failed_delivery', v_prepaid, null, '[]', null,
    jsonb_build_object('order_id', v_order.id, 'order_number', v_order.order_number, 'order_total', v_order.total, 'prepaid', v_prepaid,
                       'reason', p_reason, 'goods', p_goods, 'status', v_order.status, 'rider_id', v_order.rider_id,
                       'penalty', core.door_penalty(v_order.id, p_reason), 'door', core.door_proof_text(v_order.id)),
    p_note);
end;
$$;

-- As 0058; an order paid ahead with a redelivery fee (twoday, 0194) has that fee to collect at the door.
create or replace function public.order_cash_to_collect(p_order_id uuid)
returns bigint language sql stable security definer set search_path = public as $$
  select case when o.payment_method = 'cod' and o.total > 0
              then coalesce((select sum(p.amount) from public.payments p where p.order_id = o.id and p.provider = 'cod' and p.status <> 'failed'), o.total)
              when o.redelivery_fee > 0
              then coalesce((select sum(p.amount) from public.payments p where p.order_id = o.id and p.provider = 'cod' and p.status <> 'failed'), 0)
              else 0 end::bigint
    from public.orders o where o.id = p_order_id;
$$;

-- ---------------------------------------------------------------------------------------------
-- 6. The order's 2-day state (customer, Console)
-- ---------------------------------------------------------------------------------------------
-- What the order page shows of a 2-day order: its slot, the window from the released plan (until it is picked up; then
-- the live map), and, with the switch On, the slot change and the redelivery offer with the slots to choose from.
-- The customer of the order, admins, support and the godown's staff. Null for any other kind of order.
create or replace function public.two_day_order(p_order_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  o public.orders%rowtype;
  r public.two_day_rules%rowtype := core.two_day_rules();
  w record;
  c public.two_day_slot_changes%rowtype;
  d public.two_day_redeliveries%rowtype;
  v_cutoff timestamptz;
  v_why text;
  v_open boolean;
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  select * into o from public.orders where id = p_order_id;
  if not found or not (o.user_id = auth.uid() or public.is_admin() or public.is_support() or public.can_work_store(o.store_id)) then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
  end if;
  if o.channel is distinct from 'two_day' or o.slot_start is null then
    return null;
  end if;
  select * into w from core.two_day_window(o.id);
  select * into c from public.two_day_slot_changes where order_id = o.id;
  select * into d from public.two_day_redeliveries where order_id = o.id;
  v_cutoff := core.two_day_cutoff(o.slot_start);
  v_why := case when not coalesce(r.slot_change_on, false) then 'off'
                when c.order_id is not null then 'changed'
                when o.status not in ('placed', 'accepted', 'packing', 'ready') or o.rider_id is not null then 'status'
                when now() >= v_cutoff then 'closed' end;
  v_open := coalesce(r.slot_change_on, false) and d.order_id is not null and d.chosen_at is null and d.expires_at > now()
            and o.status in ('picked_up', 'out_for_delivery') and not exists (select 1 from public.failed_deliveries f where f.order_id = o.id);
  return jsonb_build_object(
    'order_id', o.id,
    'status', o.status,
    'slot_start', o.slot_start,
    'slot_end', o.slot_end,
    -- After pickup the order page shows the live map instead (0140).
    'live', o.status in ('picked_up', 'out_for_delivery'),
    'window', case when w.window_from is not null and o.status in ('placed', 'accepted', 'packing', 'ready')
                   then jsonb_build_object('from', w.window_from, 'to', w.window_to, 'eta', w.eta, 'released_at', w.released_at,
                                           'changed', exists (select 1 from public.two_day_windows t where t.order_id = o.id and t.changed_at is not null and t.slot_start = o.slot_start)) end,
    'window_min', r.window_min,
    'switch_on', coalesce(r.slot_change_on, false),
    'slot_change', jsonb_build_object(
      'can', v_why is null,
      'why', v_why,
      'until', v_cutoff,
      'done', case when c.order_id is not null then jsonb_build_object('from_start', c.from_start, 'from_end', c.from_end, 'to_start', c.to_start,
                                                                       'to_end', c.to_end, 'at', c.changed_at, 'by_customer', c.changed_by = o.user_id) end,
      'options', case when v_why is null then core.two_day_slot_options(o.id) else '[]'::jsonb end),
    'redelivery', case when d.order_id is not null then jsonb_build_object(
      'offered_at', d.offered_at, 'expires_at', d.expires_at, 'fee', d.fee, 'open', v_open,
      'state', case when d.chosen_at is not null then 'chosen' when d.expires_at <= now() then 'lapsed' when v_open then 'open' else 'closed' end,
      'from_start', d.from_start, 'from_end', d.from_end, 'chosen_at', d.chosen_at, 'to_start', d.to_start, 'to_end', d.to_end,
      'options', case when v_open then core.two_day_slot_options(o.id) else '[]'::jsonb end) end);
end;
$$;

-- "Change delivery slot": the customer, once per order, until the slot's cut-off. Only the slot changes.
create or replace function public.order_change_slot(p_order_id uuid, p_slot_start timestamptz)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  o public.orders%rowtype;
  v_end timestamptz;
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  select * into o from public.orders where id = p_order_id for update;
  if not found or o.user_id <> auth.uid() then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
  end if;
  if not coalesce((core.two_day_rules()).slot_change_on, false) then
    raise exception 'TWO_DAY_CHANGES_OFF' using errcode = 'P0001';
  end if;
  if o.channel is distinct from 'two_day' or o.slot_start is null then
    raise exception 'NOT_TWO_DAY' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.two_day_slot_changes where order_id = o.id) then
    raise exception 'SLOT_CHANGED_ONCE' using errcode = 'P0001';
  end if;
  if o.status not in ('placed', 'accepted', 'packing', 'ready') or o.rider_id is not null or now() >= core.two_day_cutoff(o.slot_start) then
    raise exception 'SLOT_CHANGE_CLOSED' using errcode = 'P0001';
  end if;
  if p_slot_start = o.slot_start then
    raise exception 'SAME_SLOT' using errcode = 'P0001';
  end if;
  v_end := core.two_day_slot_take(o.id, p_slot_start);
  update public.orders set slot_start = p_slot_start, slot_end = v_end where id = o.id;
  perform core.two_day_slot_recheck(o.store_id, p_slot_start);
  insert into public.two_day_slot_changes (order_id, from_start, from_end, to_start, to_end, changed_by)
  values (o.id, o.slot_start, o.slot_end, p_slot_start, v_end, auth.uid());
  perform public.append_order_event(o.id, o.status,
    format('Delivery slot changed by the customer (once): %s to %s', core.slot_words(o.slot_start, o.slot_end), core.slot_words(p_slot_start, v_end)), auth.uid());
  return public.two_day_order(o.id);
end;
$$;

-- "Deliver in another slot": the customer's choice on the redelivery offer. The order goes back to ready with no rider
-- (the bags wait at the godown) in the new slot, for the next plan; the fee joins the order, collected at the door.
create or replace function public.order_redeliver(p_order_id uuid, p_slot_start timestamptz)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  o public.orders%rowtype;
  d public.two_day_redeliveries%rowtype;
  v_end timestamptz;
  v_silent text;
  v_ticket uuid;
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  select * into o from public.orders where id = p_order_id for update;
  if not found or o.user_id <> auth.uid() then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
  end if;
  if not coalesce((core.two_day_rules()).slot_change_on, false) then
    raise exception 'TWO_DAY_CHANGES_OFF' using errcode = 'P0001';
  end if;
  select * into d from public.two_day_redeliveries where order_id = o.id for update;
  if not found then
    raise exception 'NO_REDELIVERY' using errcode = 'P0001';
  end if;
  if d.chosen_at is not null then
    raise exception 'REDELIVERY_USED' using errcode = 'P0001';
  end if;
  if d.expires_at <= now() then
    raise exception 'REDELIVERY_LAPSED' using errcode = 'P0001';
  end if;
  if o.status not in ('picked_up', 'out_for_delivery') or exists (select 1 from public.failed_deliveries f where f.order_id = o.id)
     or exists (select 1 from public.support_approvals a join public.support_tickets t on t.id = a.ticket_id
                 where t.order_id = o.id and a.kind = 'failed_delivery' and a.status = 'pending') then
    raise exception 'ORDER_CHANGED' using errcode = 'P0001';
  end if;
  v_end := core.two_day_slot_take(o.id, p_slot_start);

  -- Back to the godown's ready orders, in the new slot, with the fee. The customer chose it, so no status push.
  v_silent := current_setting('ration.silent', true);
  perform set_config('ration.silent', 'on', true);
  update public.orders
     set status = 'ready', rider_id = null, slot_start = p_slot_start, slot_end = v_end,
         delivery_fee = delivery_fee + d.fee, total = total + d.fee, redelivery_fee = redelivery_fee + d.fee
   where id = o.id;
  perform set_config('ration.silent', coalesce(v_silent, ''), true);
  perform core.two_day_slot_recheck(o.store_id, p_slot_start);
  -- Collected at the door: on a cash order with the rest, on an order paid ahead as its own cash part.
  if d.fee > 0 then
    if exists (select 1 from public.payments where order_id = o.id and provider = 'cod' and status = 'created') then
      update public.payments set amount = amount + d.fee, updated_at = now() where order_id = o.id and provider = 'cod' and status = 'created';
    else
      -- The order's company written here too (as the stamp trigger does), so a load with triggers off plants it the same.
      insert into public.payments (order_id, provider, method, amount, status, legal_entity_id) values (o.id, 'cod', 'cod', d.fee, 'created', o.legal_entity_id);
    end if;
  end if;
  -- The new visit starts afresh at the door; the first visit's events stay as proof.
  update public.order_door
     set arrived_at = null, arrived_m = null, gave_up_at = null, gave_up_kind = null, gave_up_m = null, wait_min = null,
         calls_needed = null, calls_made = null, updated_at = now()
   where order_id = o.id;
  update public.two_day_redeliveries set chosen_at = now(), chosen_by = auth.uid(), to_start = p_slot_start, to_end = v_end where order_id = o.id;
  perform public.append_order_event(o.id, 'ready',
    format('Redelivery chosen by the customer: %s (fee ₹%s, collected at the door). The bags wait at the godown for that slot''s plan',
           core.slot_words(p_slot_start, v_end), public.rupees_text(d.fee)), auth.uid());
  -- Support's ticket about the door says so (the agent closes it).
  select id into v_ticket from public.support_tickets
   where order_id = o.id and category = 'delivery_not_reached' and status not in ('resolved', 'closed') order by created_at desc limit 1;
  if v_ticket is not null then
    insert into public.support_messages (ticket_id, author_id, author_kind, body, internal)
    values (v_ticket, auth.uid(), 'system',
            format('The customer chose redelivery: %s, fee ₹%s. No failed delivery to file.', core.slot_words(p_slot_start, v_end), public.rupees_text(d.fee)), true);
  end if;
  return public.two_day_order(o.id);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 7. "Built, waiting for you" (0178): the new switch, a ready feature kept Off
-- ---------------------------------------------------------------------------------------------
-- As 0191, with two_day_rules.slot_change_on added (marked).
create or replace function core.setup_switches()
returns table (key text, table_name text, column_name text, feature boolean, label text, does text, href text)
language sql immutable as $$
  select x.table_name || '.' || x.column_name, x.table_name, x.column_name, x.feature, x.label, x.does, x.href
    from (values
      -- Ready features: listed on the card while Off.
      ('b2b_auto_price_settings', 'enabled', true, 'Automatic B2B prices',
       'Sets the wholesale shops'' loose staples and vegetables from the government''s mandi and retail prices every hour; a move over 30 % waits for you.',
       '/settings#b2b-auto-prices'),
      ('busy_rules', 'is_on', true, 'When riders are busy',
       'Stretches the 10-minute promise, or pauses new 10-minute orders, when a store has too many open orders per rider online.',
       '/riders/rules'),
      -- sources build (0190, point 152): built and kept Off; turning it on is the owner's To-do (review, S).
      ('welcome_rules', 'per_home_on', true, 'One welcome offer per home',
       'Refuses the welcome coupon and the referral reward to a second account at the same home (the same map spot and flat), with a list of refusals an admin may allow.',
       '/settings#welcome-per-home'),
      ('notify_settings', 'is_on', true, 'Reminders to customers',
       'Sends each customer a reminder when an item they buy often is due again (the reminders'' sender).',
       '/notifications'),
      ('reviewer_login_settings', 'is_on', true, 'Reviewer logins and the demo store',
       'Lets the app stores'' reviewers log in with a fixed code and order from the demo store.',
       '/settings#reviewer-logins'),
      ('wallet_settings', 'is_on', true, 'Wallet',
       'Customers see and spend their RATION wallet; refunds can go to it.',
       '/settings#wallet'),
      ('app_download_settings', 'is_on', true, 'Get the app on the website',
       'Shows a "Get the app" button and a weekly popup on the website, with the link to the customer app.',
       '/settings#app-download'),
      ('ordering_settings', 'customer_ordering_open', true, 'Customers can order',
       'Opens ordering to customers in the app and on the website (the owner''s switch).',
       '/settings#owner'),
      ('payment_settings', 'online_on', true, 'Pay online',
       'Customers pay online (UPI, cards, net banking) at checkout.',
       '/settings#payment-options'),
      ('payment_settings', 'cod_on', true, 'Pay on delivery',
       'Customers pay the rider in cash or UPI at the door.',
       '/settings#payment-options'),
      ('standing_settings', 'is_on', true, 'Standing orders made ahead',
       'Makes businesses'' standing orders ahead of their day, so stock and riders are planned.',
       '/settings#standing-orders'),
      ('stock_level_settings', 'alerts_on', true, 'Low-stock alerts',
       'Alerts the store and admins when an item falls to its stock level.',
       '/settings#low-stock-levels'),
      ('delivery_rules', 'group_on', true, 'Grouping orders on one trip',
       'Lets a rider take nearby 10-minute orders together on one trip.',
       '/riders/rules'),
      -- twoday build (0194, point 217): built and kept Off; turning it on is the owner's To-do (review, S).
      ('two_day_rules', 'slot_change_on', true, '2-day: change the slot once, and deliver again',
       'Lets a 2-day customer move their order to another free slot once, until the cut-off, and, when nobody was home, choose another slot for the redelivery fee instead of the failed-delivery charge.',
       '/riders/rules#two-day-customers'),
      -- Not features: choices within a feature, or a mode that is Off on purpose.
      ('ai_features', 'keep_for_training', false, 'Keep AI requests for training', 'A per-feature privacy choice of the owner (DPDP), not a feature.', null),
      ('combo_names', 'active', false, 'A combo''s name in use', 'One row''s choice on Home rows.', null),
      ('door_rules', 'code_b2b', false, 'Delivery code for B2B orders', 'A rule within At the door.', null),
      ('home_row_settings', 'because_on', false, 'Home row: because you bought', 'A choice of what the home screen shows.', null),
      ('home_row_settings', 'big_packs_on', false, 'Home row: big packs', 'A choice of what the home screen shows.', null),
      ('home_row_settings', 'brands_on', false, 'Home row: brands', 'A choice of what the home screen shows.', null),
      ('home_row_settings', 'combos_on', false, 'Home row: combos', 'A choice of what the home screen shows.', null),
      ('home_row_settings', 'deals_on', false, 'Home row: deals', 'A choice of what the home screen shows.', null),
      ('home_row_settings', 'different_on', false, 'Home row: something different', 'A choice of what the home screen shows.', null),
      ('home_row_settings', 'fresh_on', false, 'Home row: fresh', 'A choice of what the home screen shows.', null),
      ('home_row_settings', 'new_on', false, 'Home row: new', 'A choice of what the home screen shows.', null),
      ('home_row_settings', 'recent_on', false, 'Home row: recently bought', 'A choice of what the home screen shows.', null),
      ('home_row_settings', 'regional_on', false, 'Home row: regional', 'A choice of what the home screen shows.', null),
      ('home_row_settings', 'top_up_on', false, 'Home row: top up', 'A choice of what the home screen shows.', null),
      ('home_row_settings', 'trending_on', false, 'Home row: trending', 'A choice of what the home screen shows.', null),
      ('morning_settings', 'end_message_on', false, 'Morning deliveries: the end message', 'A choice within morning deliveries.', null),
      ('notify_settings', 'group_items', false, 'Reminders: group items', 'A rule within the reminders.', null),
      ('notify_settings', 'no_same_hook', false, 'Reminders: no same hook twice', 'A rule within the reminders.', null),
      ('notify_settings', 'pack_adjust', false, 'Reminders: adjust for pack size', 'A rule within the reminders.', null),
      ('notify_settings', 'skip_offers_off', false, 'Reminders: skip customers with offers off', 'A rule within the reminders.', null),
      ('notify_settings', 'store_hours_only', false, 'Reminders: store hours only', 'A rule within the reminders.', null),
      ('opening_soon_settings', 'is_on', false, 'Opening soon', 'The before-opening mode: Off once the first store opens, on purpose.', null),
      ('payment_settings', 'card_on', false, 'Pay online: cards', 'A method within Pay online.', null),
      ('payment_settings', 'netbanking_on', false, 'Pay online: net banking', 'A method within Pay online.', null),
      ('payment_settings', 'upi_on', false, 'Pay online: UPI', 'A method within Pay online.', null),
      ('pricing_settings', 'staples_never_surged', false, 'Staples never surged', 'A rule within the price guard.', null),
      ('server_settings', 'laptop_ai_rule', false, 'The laptop rule for AI buttons', 'A rule within the cloud server.', null),
      ('support_settings', 'approve_full_order', false, 'Approval for a whole order''s refund', 'A rule within support limits.', null),
      -- search build (0191): Customer words now write the settings log, so their one true/false column is listed here.
      ('search_words', 'show_as_name', false, 'A customer word shown as the name', 'One word''s choice in Customer words.', null)
    ) as x (table_name, column_name, feature, label, does, href);
$$;


-- ---------------------------------------------------------------------------------------------
-- 8. Who may call what (as 0062: nothing without a login)
-- ---------------------------------------------------------------------------------------------
revoke execute on function core.two_day_rules(), core.clock_words(timestamptz), core.day_words(timestamptz),
  core.slot_words(timestamptz, timestamptz), core.two_day_cutoff(timestamptz), core.two_day_window(uuid), core.two_day_slot_options(uuid),
  core.two_day_slot_take(uuid, timestamptz), core.two_day_slot_recheck(uuid, timestamptz), core.two_day_tell_windows(uuid),
  core.two_day_redelivery_offer()
  from public, anon, authenticated, service_role;
revoke execute on function public.order_cash_to_collect(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.support_request_failed_delivery(uuid, text, text, text) from public, anon, service_role;
grant execute on function public.support_request_failed_delivery(uuid, text, text, text) to authenticated;
revoke execute on function public.admin_two_day_rules(), public.admin_set_two_day_rules(jsonb), public.two_day_order(uuid),
  public.order_change_slot(uuid, timestamptz), public.order_redeliver(uuid, timestamptz) from public, anon;
grant execute on function public.admin_two_day_rules(), public.admin_set_two_day_rules(jsonb), public.two_day_order(uuid),
  public.order_change_slot(uuid, timestamptz), public.order_redeliver(uuid, timestamptz) to authenticated, service_role;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'ai_service') then
    execute 'revoke execute on function public.admin_set_two_day_rules(jsonb), public.order_change_slot(uuid, timestamptz),
             public.order_redeliver(uuid, timestamptz) from ai_service';
  end if;
end $$;
