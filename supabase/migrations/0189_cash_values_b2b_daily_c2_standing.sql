-- 0189 (build "money", pause of 6 Dec 2026; docs/TODO.md "Scheduled for the pause after this one"): the owner's values
-- for rider cash, the automatic B2B prices read once a day, and Console 2 on a standing order. Fixed rules the owner
-- sets in Settings, and Console 2's own edits; nothing here is AI.
--
-- 1. Rider cash: the owner's values (To-discuss #228). No time limit for a store to hand cash to the admin: the
--    "not handed in time" store alert (store_late) goes, and with it the admin's confirmation timer that used the
--    same hours (admin_unconfirmed): a handing still waits on Ops > Cash until an admin confirms it, without an
--    alert. A store is alerted only by the amount it holds (store_alert_amount, Rs 25,000 to start, unchanged). The
--    setting itself (cash_rules.store_handover_hours) goes. A rider hands cash to a store within 24 hours by default
--    (was 12): the default changes, and the current row too, but only while it still has the old default 12 (a value
--    an admin chose stays). The rider limit (Rs 5,000) stays. The alerts already open for the two cases close at the
--    next run of the cash checks (every 10 minutes), as any alert that no longer holds.
-- 2. Automatic B2B prices read once a day (B2B only). The Settings card gets "at what time" (at_hour, India time, 4 pm
--    to start) beside "how often" (every_hours, now 24 to start; the current row moves from 1 to 24 only while it
--    still has the old default). The readings are the hours counted from that time: every 24 hours is 4 pm each day;
--    every 6 hours is 4 pm, 10 pm, 4 am and 10 am. The timed job still looks every hour (ration-b2b-prices,
--    '13 * * * *' in UTC, so 43 minutes past each India hour: the cron line does not change) and asks for a reading
--    when one is due (core.b2b_prices_due): a reading time has passed and no timed reading was asked since. A reading
--    missed (the server was down) is made up within 3 hours of its time, never later, so switching it On at 10 am
--    waits for 4 pm. Still Off until the owner switches it On.
-- 3. Console 2's price edits on a standing order stay until the next reset (To-discuss #310). A line price Console 2
--    types on a standing order not billed yet is marked (order_items.price_kept_at, by Console 2's own edit in
--    ration-owner): the bill just before dispatch (core.standing_bill) keeps it as long as the price sources have not
--    been read since (a reading of the automatic B2B prices that finished with the rule On); after such a reading the
--    line follows the live price again, as every other line.
-- 4. Console 2's "Delivered" on a standing order makes the real bill (To-discuss #311): Console 2's edit (ration-owner,
--    owner.update_order) calls the same bill step (core.standing_bill) when it moves a standing order not billed yet to
--    picked up, out for delivery or delivered. The bill's line on the order's timeline is now under the person who
--    made it leave (the rider, the staff member, or the owner in Console 2), where it was under nobody.
--    Console 2 reaches these the way it reaches every other server step: its owner functions run as the database's
--    owner; no app role can call core.standing_bill or the new helpers (as before).
--
-- Replaced (latest definitions in brackets): public.admin_set_cash_rules (0171), public.cash_overview (0182),
-- core.cash_alerts_wanted (0182), public.run_b2b_auto_prices (0174), core.b2b_auto_price_settings_json (0174),
-- public.admin_set_b2b_auto_prices (0174), core.standing_bill (0173).
-- Tables altered: cash_rules (rider_handover_hours default 24; store_handover_hours dropped),
-- b2b_auto_price_settings (every_hours default 24; new at_hour), order_items (new price_kept_at).
-- New: core.b2b_prices_slot, core.b2b_prices_due, core.b2b_prices_next, core.standing_price_kept.
-- Grants as 0062: nothing new is callable without a login, and the core helpers by no app role.

-- ---------------------------------------------------------------------------------------------
-- 1. Rider cash: the owner's values
-- ---------------------------------------------------------------------------------------------
alter table public.cash_rules alter column rider_handover_hours set default 24;
-- The owner's new starting value; a value an admin chose stays. Written to the settings log as the system's change.
update public.cash_rules set rider_handover_hours = 24, updated_at = now() where id and rider_handover_hours = 12;

-- As 0171, without the store's handover time (the setting goes: no time limit from the store to the admin).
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
    update public.cash_rules set rider_cash_limit = v.rider_cash_limit, store_alert_amount = v.store_alert_amount,
                                 rider_handover_hours = v.rider_handover_hours, updated_at = now(), updated_by = auth.uid()
     where id;
  exception when check_violation or invalid_text_representation or numeric_value_out_of_range or not_null_violation then
    raise exception 'BAD_RULES' using errcode = 'P0001';
  end;
  return public.admin_cash_rules();
end;
$$;

-- As 0182, without the store's time limit (money build): no "late" for a store's cash or for a handing waiting for
-- the admin (it waits on the list until an admin confirms it); the rider's side is unchanged.
create or replace function public.cash_overview(p_store_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  r public.cash_rules%rowtype := core.cash_rules();
  v_admin boolean := public.is_admin();
  v_rider_cut timestamptz := now() - make_interval(hours => r.rider_handover_hours);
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
               'over', x.received - x.handed > r.store_alert_amount)
             order by x.received - x.handed desc, x.name)
        from (select s.id, s.name, s.code,
                     coalesce((select sum(h.amount) from public.cash_handovers h where h.store_id = s.id and h.rider_confirm), 0)::bigint as received,  -- rv-money2
                     coalesce((select sum(coalesce(c.admin_amount, c.amount)) from public.store_cash_handovers c where c.store_id = s.id), 0)::bigint as handed,
                     coalesce((select sum(c.admin_amount) from public.store_cash_handovers c where c.store_id = s.id and c.admin_answered_at is not null), 0)::bigint as confirmed,
                     coalesce((select sum(c.amount) from public.store_cash_handovers c where c.store_id = s.id and c.admin_answered_at is null), 0)::bigint as waiting
                from public.stores s
               where (p_store_id is null or s.id = p_store_id) and public.is_location_staff(s.id)
                 and (exists (select 1 from public.cash_handovers h where h.store_id = s.id and h.rider_confirm)  -- rv-money2
                      or exists (select 1 from public.store_cash_handovers c where c.store_id = s.id))) x), '[]'::jsonb),
    -- Handings to the admin: every one still waiting (however old), and the last 30 days' answered ones.
    'to_admin', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', c.id, 'store_id', c.store_id, 'store', s.name, 'amount', c.amount, 'note', c.note, 'recorded_at', c.recorded_at,
               'recorded_by', coalesce(nullif(trim(rb.full_name), ''), 'Staff'), 'mine', c.recorded_by = auth.uid(),
               'admin_answered_at', c.admin_answered_at, 'admin_amount', c.admin_amount, 'admin_note', c.admin_note,
               'admin_by', case when c.admin_by is not null then coalesce(nullif(trim(ab.full_name), ''), 'Admin') end,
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

-- As 0182, without store_late and admin_unconfirmed (money build): a store is alerted only by the amount it holds.
create or replace function core.cash_alerts_wanted(p_now timestamptz)
returns table (what text, key text, store_id uuid, details jsonb)
language sql stable security definer set search_path = public as $$
  with r as (select * from core.cash_rules()),
  cut as (select p_now - make_interval(hours => r.rider_handover_hours) as rider_cut from r),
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
  select 'store_amount', x.id::text, x.id,
         jsonb_build_object('what', 'store_amount', 'key', x.id, 'store', x.name, 'at_store', x.received - x.handed, 'alert_amount', (select store_alert_amount from r))
    from store x where x.received - x.handed > (select store_alert_amount from r);
$$;

-- The store's handover time goes with the alert and the timer that used it (the functions above no longer read it).
alter table public.cash_rules drop column store_handover_hours;
comment on column public.cash_rules.rider_handover_hours is 'Hours a rider has to hand cash to a store (from collecting it) and to confirm a handover; 24 to start (money build, 0189; was 12).';

-- ---------------------------------------------------------------------------------------------
-- 2. Automatic B2B prices read once a day (B2B only)
-- ---------------------------------------------------------------------------------------------
alter table public.b2b_auto_price_settings
  -- The hour of the day (India time) the readings are counted from: 16 is 4 pm.
  add column at_hour smallint not null default 16 check (at_hour between 0 and 23);
alter table public.b2b_auto_price_settings alter column every_hours set default 24;
-- The owner's new starting value; a value an admin chose stays. Written to the settings log as the system's change.
update public.b2b_auto_price_settings set every_hours = 24, updated_at = now() where id and every_hours = 1;
comment on column public.b2b_auto_price_settings.every_hours is 'The sources are read every this many hours, counted from at_hour (24 to start: once a day; money build, 0189).';
comment on column public.b2b_auto_price_settings.at_hour is 'The hour of the day, India time, the readings are counted from (16: 4 pm, before the 7 pm standing-order message; money build, 0189).';

-- The latest reading time at or before p_now: the hours counted from at_hour (India time) each day, every p_every
-- hours (the day starts again at at_hour, so 5 hours from 4 pm is 4 pm, 9 pm, 2 am, 7 am and noon).
create or replace function core.b2b_prices_slot(p_now timestamptz, p_every integer, p_at integer)
returns timestamptz language sql immutable set search_path = public as $$
  with l as (select p_now at time zone 'Asia/Kolkata' as t),
  b as (select t, date_trunc('day', t) + make_interval(hours => p_at) as base from l),
  d as (select t, case when base > t then base - interval '1 day' else base end as base from b)
  select (base + make_interval(hours => (floor(extract(epoch from (t - base)) / 3600 / greatest(p_every, 1)) * greatest(p_every, 1))::integer))
         at time zone 'Asia/Kolkata'
    from d;
$$;

-- The next reading time after p_now (for the Console's words).
create or replace function core.b2b_prices_next(p_now timestamptz, p_every integer, p_at integer)
returns timestamptz language sql immutable set search_path = public as $$
  select least(s + make_interval(hours => greatest(p_every, 1)),
               -- the day starts again at at_hour
               ((date_trunc('day', s at time zone 'Asia/Kolkata') + make_interval(hours => p_at)
                 + case when (s at time zone 'Asia/Kolkata') >= date_trunc('day', s at time zone 'Asia/Kolkata') + make_interval(hours => p_at)
                        then interval '1 day' else interval '0' end) at time zone 'Asia/Kolkata'))
    from (select core.b2b_prices_slot(p_now, p_every, p_at) as s) x;
$$;

-- Whether the hourly job asks for a reading at p_now: the switch is On, a reading time has passed less than 3 hours
-- ago (a missed one is made up, never a day late), and no timed reading was asked since that time.
create or replace function core.b2b_prices_due(p_now timestamptz)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select s.enabled
           and p_now - core.b2b_prices_slot(p_now, s.every_hours, s.at_hour) < interval '3 hours'
           and not exists (select 1 from public.b2b_price_runs r
                            where r.trigger = 'schedule' and r.asked_at >= core.b2b_prices_slot(p_now, s.every_hours, s.at_hour)
                              and r.asked_at <= p_now)
      from public.b2b_auto_price_settings s where s.id), false);
$$;

-- As 0174, with (money build) the reading due by core.b2b_prices_due: every_hours counted from at_hour (India time).
-- The job still runs every hour; the cron line does not change.
create or replace function public.run_b2b_auto_prices()
returns text language plpgsql security definer set search_path = public as $$
declare
  s public.b2b_auto_price_settings%rowtype;
  v_id bigint;
begin
  select * into s from public.b2b_auto_price_settings where id;
  if not coalesce(s.enabled, false) then
    return 'off';
  end if;
  if not core.b2b_prices_due(now()) then
    return 'not due';
  end if;
  if not core.b2b_prices_kickable() then
    return 'not available';
  end if;
  insert into public.b2b_price_runs (trigger) values ('schedule') returning id into v_id;
  perform core.kick_b2b_prices(v_id);
  return 'asked';
end;
$$;

-- As 0174, with (money build) at_hour and the next reading time.
create or replace function core.b2b_auto_price_settings_json()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'enabled', s.enabled, 'every_hours', s.every_hours, 'at_hour', s.at_hour, 'hold_move_pct', s.hold_move_pct, 'updated_at', s.updated_at,
    'next_at', core.b2b_prices_next(now(), s.every_hours, s.at_hour),
    'groups', coalesce((select jsonb_agg(jsonb_build_object('key', g.key, 'name', g.name, 'source', g.source, 'margin_pct', g.margin_pct,
                                                            'round_to', g.round_to, 'commodities', to_jsonb(g.commodities),
                                                            'labels', (select coalesce(jsonb_agg(c.label order by c.label), '[]'::jsonb)
                                                                         from public.market_commodities c where c.key = any (g.commodities)))
                                         order by g.sort_order, g.key) from public.b2b_price_groups g), '[]'::jsonb),
    'commodities', coalesce((select jsonb_agg(jsonb_build_object('key', c.key, 'label', c.label, 'per', c.per,
                                                                 'mandi', cardinality(c.mandi_names) > 0, 'dca', cardinality(c.dca_names) > 0) order by c.label)
                               from public.market_commodities c where c.active), '[]'::jsonb))
    from public.b2b_auto_price_settings s where s.id;
$$;

-- As 0174, with (money build) at_hour: p_patch {enabled, every_hours, at_hour, hold_move_pct}. Logged
-- (log_setting_change). Refusals: FORBIDDEN, BAD_REQUEST.
create or replace function public.admin_set_b2b_auto_prices(p_patch jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  s public.b2b_auto_price_settings%rowtype;
begin
  perform core.b2b_require_admin();
  select * into s from public.b2b_auto_price_settings where id for update;
  begin
    if p_patch ? 'enabled' then s.enabled := (p_patch->>'enabled')::boolean; end if;
    if p_patch ? 'every_hours' then s.every_hours := (p_patch->>'every_hours')::smallint; end if;
    if p_patch ? 'at_hour' then s.at_hour := (p_patch->>'at_hour')::smallint; end if;
    if p_patch ? 'hold_move_pct' then s.hold_move_pct := (p_patch->>'hold_move_pct')::numeric; end if;
  exception when others then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end;
  if s.enabled is null or s.every_hours is null or s.every_hours not between 1 and 24 or s.at_hour is null or s.at_hour not between 0 and 23
     or s.hold_move_pct is null or s.hold_move_pct < 1 or s.hold_move_pct > 100 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  update public.b2b_auto_price_settings
     set enabled = s.enabled, every_hours = s.every_hours, at_hour = s.at_hour, hold_move_pct = s.hold_move_pct, updated_at = now(), updated_by = auth.uid()
   where id;
  return core.b2b_auto_price_settings_json();
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 3 and 4. Console 2 on a standing order: its line price kept until the next reading; its Delivered bills
-- ---------------------------------------------------------------------------------------------
alter table public.order_items add column price_kept_at timestamptz;
comment on column public.order_items.price_kept_at is 'Standing orders (0189, To-discuss #310): when Console 2 typed this line''s price on a standing order not billed yet. The bill keeps it until the price sources are read again (core.standing_price_kept), then the line follows the live price.';

-- Whether a line's price typed by Console 2 at p_kept_at still stands: no reading of the price sources has finished
-- with the rule On since (b2b_price_runs; a reading while Off changes no price, so it resets nothing).
create or replace function core.standing_price_kept(p_kept_at timestamptz)
returns boolean language sql stable security definer set search_path = public as $$
  select p_kept_at is not null
     and not exists (select 1 from public.b2b_price_runs r where r.rule_on and r.finished_at > p_kept_at);
$$;

-- As 0173, with (money build): a line whose price Console 2 typed keeps it on the bill until the next reading of the
-- price sources (core.standing_price_kept); the bill's line on the timeline is under the person who made the order
-- leave (the rider, the staff member, or the owner in Console 2; nobody for a timed job or the service key).
create or replace function core.standing_bill(p_order_id uuid)
returns bigint language plpgsql security definer set search_path = public as $$
declare
  o public.orders%rowtype;
  v_due bigint;
  v_online boolean := false;
  v_actor uuid := (select p.id from public.profiles p where p.id = auth.uid());
begin
  select * into o from public.orders where id = p_order_id for update;
  if not found or o.standing_order_id is null or o.standing_billed_at is not null then
    return null;
  end if;
  if not exists (select 1 from public.payments p where p.order_id = o.id and public.is_gateway(p.provider) and p.status in ('authorized', 'captured', 'partially_refunded')) then
    update public.order_items oi
       set unit_price = x.price, line_total = x.price * oi.quantity,
           taxable_value = round(x.price * oi.quantity * 100.0 / (100 + oi.gst_rate))::bigint,
           tax_amount = x.price * oi.quantity - round(x.price * oi.quantity * 100.0 / (100 + oi.gst_rate))::bigint
      from (select i.id, core.standing_live_price(o.store_id, i.product_id) as price from public.order_items i where i.order_id = o.id) x
     where oi.id = x.id and oi.order_id = o.id and oi.change is null and x.price is not null and oi.unit_price is distinct from x.price
       and not core.standing_price_kept(oi.price_kept_at);  -- money (0189): Console 2's typed price until the next reading
    perform public.recompute_order_totals(o.id);
  end if;
  select * into o from public.orders where id = p_order_id;
  update public.orders set standing_billed_at = now() where id = o.id;
  update public.standing_order_days set billed_at = now(), billed_amount = o.total where order_id = o.id;
  v_due := public.order_amount_due(o.id);
  -- Prepaid: the bill can be paid online now (pay-order opens the checkout), or at the door as any door payment.
  if coalesce(o.standing_prepaid, false) and o.payment_method = 'cod' and v_due > 0 then
    if not exists (select 1 from public.payments where order_id = o.id and public.is_gateway(provider) and status = 'created') then
      insert into public.payments (order_id, provider, method, amount, status) values (o.id, 'razorpay', 'upi', v_due, 'created');
    end if;
    v_online := true;
  end if;
  perform public.append_order_event(o.id, o.status, format('Bill made at the prices now: ₹%s', public.rupees_text(o.total)), v_actor);
  if coalesce(o.standing_prepaid, false) then
    perform core.notify_post(jsonb_build_object('type', 'STANDING', 'kind', 'bill', 'record', jsonb_build_object(
      'user_id', o.user_id, 'order_id', o.id, 'order_number', o.order_number, 'amount', v_due, 'total', o.total, 'pay_online', v_online)));
  end if;
  return o.total;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Grants (as 0062): the core helpers are the database's own (the owner functions of Console 2 run as its owner).
-- ---------------------------------------------------------------------------------------------
revoke execute on function core.b2b_prices_slot(timestamptz, integer, integer), core.b2b_prices_next(timestamptz, integer, integer),
  core.b2b_prices_due(timestamptz), core.standing_price_kept(timestamptz), core.standing_bill(uuid), core.cash_alerts_wanted(timestamptz),
  core.b2b_auto_price_settings_json()
  from public, anon, authenticated, service_role;
revoke execute on function public.run_b2b_auto_prices() from public, anon, authenticated, service_role;
revoke execute on function public.cash_overview(uuid), public.admin_set_cash_rules(jsonb), public.admin_set_b2b_auto_prices(jsonb) from public, anon, service_role;
grant execute on function public.cash_overview(uuid), public.admin_set_cash_rules(jsonb), public.admin_set_b2b_auto_prices(jsonb) to authenticated;
