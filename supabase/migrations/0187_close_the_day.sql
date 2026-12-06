-- 0187 (build "closeday", pause of 6 Dec 2026): next-level review point 146, "Close the day" for each store. A record
-- only: it changes no order, stock or money, and nothing here is AI. Fixed rules the owner sets in Settings.
--
-- Built on what exists, no second checklist: a store's open lines are "Needs you today" for that store
-- (core.needs_you_today, 0178), plus the two the owner names that it does not count: rider cash still at the store,
-- not handed to the admin yet (core.store_cash_at, 0171 and 0182), and the store's orders not delivered yet that are
-- due by the end of the day.
--
-- 1. The record (store_day_closes): one per store and day, who closed it (store staff of that store, or an admin,
--    any store; the name is always recorded), when, the open lines as they were, their number and the person's note.
--    A day with open lines may be closed anyway, with a short note. Nothing is ever changed or deleted: the record is
--    the admins' log of closed days, each under the person who closed it (shown on the morning page).
--    A store's day: the India day of the close, except that a close before the store's opening time (stores.opens_at,
--    0066) belongs to the day before, so a close at 00:30 still closes the evening's day.
-- 2. The alert (console_alerts kind 'close_day', admins only, quiet: it is not in console_alerts_to_ring's kinds, so
--    it never rings, as the cash alerts): a dark store or godown, open and not the demo store, not closed by the time
--    in Settings (11 pm to start) opens one on Dashboard > Alerts. A timed job every 10 minutes opens and closes them
--    (run_close_day_checks, as run_cash_checks): it closes once that day (or a later one) is closed ('day_closed') or
--    when the next day's alert time comes ('next_day'). Seen keeps it open but quiet, as the cash alerts. Only days
--    from this build on are alerted (close_day_settings.started_on), so no store is alerted for the days before.
-- 3. The next morning: the morning page shows each store "Closed with N open" or "Not closed" for yesterday
--    (admin_close_day_board), and a store's page shows its day, the button and its last closed days (close_day_status).
-- 4. Settings (close_day_settings; Console > Settings > Close the day; settings log 'close_day'): the alert time.
--
-- New: tables close_day_settings, store_day_closes; functions core.close_day_settings, core.store_business_day,
-- core.close_day_lines, core.close_day_alerts_wanted, public.admin_close_day_settings,
-- public.admin_set_close_day_settings, public.close_day_status, public.close_store_day, public.admin_close_day_board,
-- public.run_close_day_checks, public.schedule_close_day_job; the timed job ration-close-day.
-- Replaced (latest definition in brackets): core.setup_jobs (0178), with the new job added.
-- Altered: console_alerts (kind check: 'close_day'; close_reason check: 'day_closed', 'next_day'; index
-- console_alerts_open_close_day).
-- As in 0062: nothing here is callable without a login; the job functions are the database's own.

-- ---------------------------------------------------------------------------------------------
-- 4. The setting
-- ---------------------------------------------------------------------------------------------
create table public.close_day_settings (
  id boolean primary key default true check (id),
  -- India time. A store not closed for the day by then raises the quiet alert.
  alert_at time not null default '23:00' check (alert_at between '12:00' and '23:59'),
  -- The first day the alert looks at (the day this build ran), so the days before it are never alerted. Not a
  -- setting the owner changes.
  started_on date not null default (now() at time zone 'Asia/Kolkata')::date,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);
insert into public.close_day_settings (id) values (true);
alter table public.close_day_settings enable row level security;  -- read through the functions below
revoke all on table public.close_day_settings from public, anon, authenticated, service_role;
create trigger log_setting_change after update on public.close_day_settings
  for each row execute function core.log_setting_change('close_day');

create or replace function core.close_day_settings()
returns public.close_day_settings language sql stable security definer set search_path = public as $$
  select s from public.close_day_settings s where s.id;
$$;

create or replace function public.admin_close_day_settings()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform core.require_admin();
  return (select jsonb_build_object('alert_at', to_char(s.alert_at, 'HH24:MI'), 'started_on', s.started_on, 'updated_at', s.updated_at,
                                    'updated_by_name', coalesce(nullif(trim(p.full_name), ''), p.phone))
            from public.close_day_settings s left join public.profiles p on p.id = s.updated_by where s.id);
end;
$$;

-- The alert time as HH:MM (India time), from 12:00 to 23:59; anything else is refused (BAD_TIME).
create or replace function public.admin_set_close_day_settings(p_alert_at text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_at time;
begin
  perform core.require_admin();
  if p_alert_at is null or p_alert_at !~ '^\d{1,2}:\d{2}$' then
    raise exception 'BAD_TIME' using errcode = 'P0001';
  end if;
  begin
    v_at := p_alert_at::time;
    update public.close_day_settings set alert_at = v_at, updated_at = now(), updated_by = auth.uid() where id;
  exception when check_violation or invalid_datetime_format or datetime_field_overflow then
    raise exception 'BAD_TIME' using errcode = 'P0001';
  end;
  return public.admin_close_day_settings();
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 1. The record
-- ---------------------------------------------------------------------------------------------
create table public.store_day_closes (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  day date not null,
  closed_by uuid references public.profiles (id) on delete set null,
  -- Kept with the record, so the log still names the person if the account goes.
  closed_by_name text not null,
  -- admin: an admin closed it (any store); staff: the store's own staff.
  closed_as text not null check (closed_as in ('admin', 'staff')),
  closed_at timestamptz not null default now(),
  open_count integer not null check (open_count >= 0),
  open_lines jsonb not null default '[]'::jsonb check (jsonb_typeof(open_lines) = 'array'),
  note text check (note is null or char_length(note) between 3 and 300),
  -- Closing anyway with open lines needs the note.
  check (open_count = 0 or note is not null),
  unique (store_id, day)
);
create index store_day_closes_day on public.store_day_closes (day desc);
alter table public.store_day_closes enable row level security;  -- read through the functions below
revoke all on table public.store_day_closes from public, anon, authenticated;
grant select on table public.store_day_closes to service_role;
comment on table public.store_day_closes is 'Close the day (0187, point 146): who closed a store''s day, when, the open lines then and the note. A record only; never changed.';

-- The store's day at a moment: the India day, or the day before when it is earlier than the store's opening time.
create or replace function core.store_business_day(p_store_id uuid, p_at timestamptz default now())
returns date language sql stable security definer set search_path = public as $$
  select (p_at at time zone 'Asia/Kolkata')::date
         - case when (p_at at time zone 'Asia/Kolkata')::time < coalesce((select s.opens_at from public.stores s where s.id = p_store_id), '00:00'::time)
                then 1 else 0 end;
$$;

-- A store's open lines now: Needs you today for the store (0178) and the two it does not count. Same shape as
-- Needs you today's lines (group, key, count, oldest_at, amount, href).
create or replace function core.close_day_lines(p_store_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_lines jsonb := core.needs_you_today(p_store_id);
  v_day date := core.store_business_day(p_store_id);
  v_cash bigint := core.store_cash_at(p_store_id);
  n integer;
  v_oldest timestamptz;
begin
  -- Rider cash still at the store, not handed to the admin yet (Ops > Cash).
  if v_cash > 0 then
    v_lines := v_lines || jsonb_build_object('group', 'money', 'key', 'cash_at_store', 'count', 1, 'oldest_at', null, 'amount', v_cash,
                                             'href', '/ops/cash');
  end if;
  -- Orders not delivered yet that are due by the end of the store's day (a 2-day or business order for a later
  -- day is not open today). Not paid yet (pending payment) or waiting for the shop are not the store's to deliver yet.
  select count(*), min(o.created_at) into n, v_oldest
    from public.orders o
   where o.store_id = p_store_id
     and o.status in ('placed', 'accepted', 'packing', 'ready', 'picked_up', 'out_for_delivery')
     and coalesce(o.slot_start, o.deliver_from, o.created_at) < core.ist_day_start(v_day + 1);
  if n > 0 then
    v_lines := v_lines || jsonb_build_object('group', 'orders', 'key', 'orders_open', 'count', n, 'oldest_at', v_oldest,
                                             'href', '/orders');
  end if;
  return v_lines;
end;
$$;

-- The person must be the store's own staff, or an admin; only our dark stores and godowns close a day.
create or replace function core.close_day_check(p_store_id uuid)
returns public.stores language plpgsql stable security definer set search_path = public as $$
declare
  s public.stores%rowtype;
begin
  if p_store_id is null or not public.is_location_staff(p_store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into s from public.stores where id = p_store_id;
  if not found or s.kind not in ('dark_store', 'godown') then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  return s;
end;
$$;

-- One closed day as the Console shows it.
create or replace function core.close_day_json(c public.store_day_closes)
returns jsonb language sql stable as $$
  select case when c.id is null then null else
    jsonb_build_object('id', c.id, 'day', c.day, 'closed_at', c.closed_at, 'closed_by_name', c.closed_by_name, 'closed_as', c.closed_as,
                       'open_count', c.open_count, 'open_lines', c.open_lines, 'note', c.note) end;
$$;

-- A store's morning page (its own staff, or an admin): its day now, whether it is closed, the open lines now,
-- yesterday's close and its closed days of the last two weeks (the log).
create or replace function public.close_day_status(p_store_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  s public.stores%rowtype := core.close_day_check(p_store_id);
  v_day date := core.store_business_day(p_store_id);
  st public.close_day_settings%rowtype := core.close_day_settings();
  c public.store_day_closes%rowtype;
  y public.store_day_closes%rowtype;
begin
  select * into c from public.store_day_closes where store_id = s.id and day = v_day;
  select * into y from public.store_day_closes where store_id = s.id and day = v_day - 1;
  return jsonb_build_object(
    'at', now(), 'store_id', s.id, 'store', s.name, 'code', s.code, 'day', v_day,
    'alert_at', to_char(st.alert_at, 'HH24:MI'), 'started_on', st.started_on,
    'closed', core.close_day_json(c),
    'yesterday', core.close_day_json(y),
    'lines', case when c.id is null then core.close_day_lines(s.id) else '[]'::jsonb end,
    'log', coalesce((select jsonb_agg(core.close_day_json(l) order by l.day desc)
                       from public.store_day_closes l where l.store_id = s.id and l.day >= v_day - 14), '[]'::jsonb));
end;
$$;

-- Close the store's day: the open lines as they are now are saved with it. With open lines, a short note is
-- needed (NOTE_REQUIRED); a day is closed once (ALREADY_CLOSED). Changes nothing else.
create or replace function public.close_store_day(p_store_id uuid, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  s public.stores%rowtype := core.close_day_check(p_store_id);
  v_note text := nullif(trim(coalesce(p_note, '')), '');
  v_day date;
  v_lines jsonb;
  v_n integer;
  c public.store_day_closes%rowtype;
begin
  if char_length(coalesce(v_note, '')) > 300 or char_length(coalesce(v_note, 'abc')) < 3 then
    raise exception 'BAD_NOTE' using errcode = 'P0001';
  end if;
  perform 1 from public.stores where id = s.id for update;  -- two people at once: one after the other
  v_day := core.store_business_day(s.id);
  if exists (select 1 from public.store_day_closes where store_id = s.id and day = v_day) then
    raise exception 'ALREADY_CLOSED' using errcode = 'P0001';
  end if;
  v_lines := core.close_day_lines(s.id);
  v_n := jsonb_array_length(v_lines);
  if v_n > 0 and v_note is null then
    raise exception 'NOTE_REQUIRED' using errcode = 'P0001';
  end if;
  insert into public.store_day_closes (store_id, day, closed_by, closed_by_name, closed_as, open_count, open_lines, note)
  values (s.id, v_day, auth.uid(),
          coalesce((select coalesce(nullif(trim(p.full_name), ''), p.phone) from public.profiles p where p.id = auth.uid()), 'Someone'),
          case when public.is_admin() then 'admin' else 'staff' end, v_n, v_lines, v_note)
  returning * into c;
  return core.close_day_json(c);
end;
$$;

-- The morning page (admins; Console 2 the same): each dark store and godown on a day (yesterday by default),
-- "Closed with N open" or "Not closed". Days before this build are marked so (before_start).
create or replace function public.admin_close_day_board(p_day date default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_day date := coalesce(p_day, core.ist_today() - 1);
  st public.close_day_settings%rowtype := core.close_day_settings();
begin
  perform core.require_admin();
  return jsonb_build_object(
    'day', v_day, 'before_start', v_day < st.started_on, 'alert_at', to_char(st.alert_at, 'HH24:MI'),
    'stores', coalesce((
      select jsonb_agg(jsonb_build_object('store_id', s.id, 'name', s.name, 'code', s.code, 'kind', s.kind, 'close', core.close_day_json(c))
                       order by c.id is not null, coalesce(c.open_count, 0) desc, s.kind, s.name)
        from public.stores s
        left join public.store_day_closes c on c.store_id = s.id and c.day = v_day
       where s.kind in ('dark_store', 'godown') and not s.is_demo
         and (c.id is not null or s.created_at < core.ist_day_start(v_day + 1))), '[]'::jsonb));
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 2. The alert
-- ---------------------------------------------------------------------------------------------
alter table public.console_alerts drop constraint console_alerts_kind_check;
alter table public.console_alerts add constraint console_alerts_kind_check
  -- closeday build (0187): 'close_day'. The kinds before it as 0185 (catalog_purge).
  check (kind in ('low_stock', 'login_codes', 'cold_wait', 'road_map', 'no_rider', 'extra_payment', 'refund_failed', 'b2b_dues', 'cash', 'transfer_gap',
                  'speed_signal', 'catalog_purge', 'close_day'));
alter table public.console_alerts drop constraint console_alerts_close_reason_check;
alter table public.console_alerts add constraint console_alerts_close_reason_check
  -- closeday build (0187): 'day_closed', 'next_day'. The reasons before it as 0185 (purge_caught_up).
  check (close_reason in ('back_in_stock', 'level_changed', 'seen', 'not_listed', 'order_moved', 'road_map_back', 'rider_assigned',
                          'refund_retried', 'refund_paid', 'refund_done', 'cash_settled', 'gap_settled', 'signal_back', 'purge_caught_up',
                          'day_closed', 'next_day'));
-- One open close-day alert per store and day.
create unique index console_alerts_open_close_day on public.console_alerts ((details->>'key')) where kind = 'close_day' and closed_at is null;

-- Every close-day alert that should be open at p_now: each open dark store or godown (not the demo store) whose
-- latest day past its alert time is not closed (nor a later day), from the first day of this build on.
create or replace function core.close_day_alerts_wanted(p_now timestamptz)
returns table (key text, store_id uuid, details jsonb)
language sql stable security definer set search_path = public as $$
  with st as (select * from core.close_day_settings()),
  d as (
    select s.id, s.name, s.code, s.created_at, core.store_business_day(s.id, p_now) as today
      from public.stores s
     where s.kind in ('dark_store', 'godown') and not s.is_demo and s.is_open
  ),
  a as (
    select d.*, case when p_now >= ((d.today + (select alert_at from st)) at time zone 'Asia/Kolkata') then d.today else d.today - 1 end as day
      from d
  )
  select a.id::text || ':' || a.day, a.id,
         jsonb_build_object('what', 'close_day', 'key', a.id::text || ':' || a.day, 'store', a.name, 'code', a.code, 'day', a.day,
                            'alert_at', to_char((select alert_at from st), 'HH24:MI'))
    from a
   where a.day >= (select started_on from st)
     and a.created_at < ((a.day + (select alert_at from st)) at time zone 'Asia/Kolkata')
     and not exists (select 1 from public.store_day_closes c where c.store_id = a.id and c.day >= a.day);
$$;

-- Opens the close-day alerts that hold now and closes the ones that no longer do: the day (or a later one) was
-- closed, or the next day's alert time came. One run at a time (a second run at the same moment answers busy).
create or replace function public.run_close_day_checks()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_now timestamptz := now();
  v_opened integer;
  v_closed integer;
begin
  if not pg_try_advisory_xact_lock(hashtext('ration-close-day')) then
    return jsonb_build_object('busy', true);
  end if;
  update public.console_alerts a
     set closed_at = v_now, updated_at = v_now,
         close_reason = case when exists (select 1 from public.store_day_closes c
                                            where c.store_id = a.store_id and c.day >= (a.details->>'day')::date) then 'day_closed' else 'next_day' end
   where a.kind = 'close_day' and a.closed_at is null
     and not exists (select 1 from core.close_day_alerts_wanted(v_now) w where w.key = a.details->>'key');
  get diagnostics v_closed = row_count;
  insert into public.console_alerts (kind, store_id, details, opened_at, updated_at)
  select 'close_day', w.store_id, w.details, v_now, v_now from core.close_day_alerts_wanted(v_now) w
   where not exists (select 1 from public.console_alerts a where a.kind = 'close_day' and a.closed_at is null and a.details->>'key' = w.key)
  on conflict do nothing;
  get diagnostics v_opened = row_count;
  return jsonb_build_object('opened', v_opened, 'closed', v_closed);
end;
$$;

-- For projects where pg_cron is enabled after the migrations ran (the runner calls it at every start).
create or replace function public.schedule_close_day_job()
returns text language plpgsql security definer set search_path = public as $$
begin
  if to_regnamespace('cron') is null then
    return 'pg_cron is not enabled: enable it under Database, Extensions, then run this again';
  end if;
  perform cron.schedule('ration-close-day', '*/10 * * * *', 'select public.run_close_day_checks()');
  return 'scheduled';
end;
$$;

do $$
begin
  if to_regnamespace('cron') is not null then
    perform cron.schedule('ration-close-day', '*/10 * * * *', 'select public.run_close_day_checks()');
  end if;
end $$;

-- As 0178, with the close-day job (closeday build, marked).
create or replace function core.setup_jobs()
returns table (jobname text, label text, does text)
language sql immutable as $$
  select * from (values
    ('ration-account-deletions', 'Account deletions', 'Deletes customers'' accounts after their grace days, every hour.'),
    ('ration-analytics-nightly', 'Nightly figures', 'Works out the nightly shopping figures and estimates.'),
    ('ration-b2b-jobs', 'Business orders', 'The evening message, the 9 pm standing orders and the delivery-day steps.'),
    ('ration-b2b-prices', 'Automatic B2B prices', 'Reads the government prices every hour (does nothing while the switch is Off).'),
    ('ration-cash-checks', 'Rider cash checks', 'Opens and closes the cash alerts every 10 minutes.'),
    ('ration-catalog-purge', 'Catalogue pages at Cloudflare', 'Tells Cloudflare to forget changed catalogue pages.'),
    -- closeday build (0187, point 146).
    ('ration-close-day', 'Close the day', 'Alerts the admins, quietly, about each store not closed for the day by the time in Settings, every 10 minutes.'),
    ('ration-cron-history', 'Timed jobs'' history', 'Keeps 14 days of the timed jobs'' history.'),
    ('ration-discover-nightly', 'Discover', 'The nightly discover rows.'),
    ('ration-expire-proposals', 'Unanswered B2B orders', 'Cancels B2B orders the shop did not confirm in time, and old photo lists.'),
    ('ration-expire-unpaid', 'Unpaid orders', 'Cancels orders not paid online in time.'),
    ('ration-home-packages', 'Home packages', 'Keeps the home screen''s packages fresh.'),
    ('ration-housekeeping', 'Housekeeping', 'Clears old records the rules say not to keep.'),
    ('ration-morning-jobs', 'Morning deliveries', 'The morning deliveries'' steps every 5 minutes.'),
    ('ration-notifier', 'Reminders', 'Sends the reminders due (while the sender is on).'),
    ('ration-order-wait', 'Orders nobody accepts', 'Alerts when an order waits too long.'),
    ('ration-payments-worker', 'Refunds', 'Pays the refunds queued, every 5 minutes.'),
    ('ration-rider-assign', 'Rider assignment', 'Gives orders to the nearest free rider (the fixed rule in Settings).'),
    ('ration-rider-offers', 'Rider offers', 'Offers waiting orders to riders.'),
    ('ration-shelf-guide-weekly', 'Shelf guide', 'The weekly shelf guide.'),
    ('ration-speed-weekly', 'Speed', 'The weekly speed figures.'),
    ('ration-speed-signals', 'Speed signals', 'Checks the speed signals every night and opens an alert for each one crossed.'),
    ('ration-stock-levels', 'Low-stock levels', 'Works out each item''s stock level every night.'),
    ('ration-store-ops', 'Store checks', 'The cold-chain and store checks every minute.'),
    ('ration-two-day-plan', '2-day plan', 'Plans the 2-day deliveries every 10 minutes.'),
    ('ration-waitlist-sms', 'Waitlist texts', 'Sends "We''re now open" to the waitlist.')
  ) as x (jobname, label, does);
$$;

-- ---------------------------------------------------------------------------------------------
-- Grants (as 0062: nothing without a login; each function checks the caller itself)
-- ---------------------------------------------------------------------------------------------
revoke execute on function core.close_day_settings(), core.store_business_day(uuid, timestamptz), core.close_day_lines(uuid),
  core.close_day_check(uuid), core.close_day_json(public.store_day_closes), core.close_day_alerts_wanted(timestamptz), core.setup_jobs()
  from public, anon, authenticated, service_role;
revoke execute on function public.run_close_day_checks(), public.schedule_close_day_job() from public, anon, authenticated, service_role;
grant execute on function public.run_close_day_checks() to service_role;
revoke execute on function public.admin_close_day_settings(), public.admin_set_close_day_settings(text), public.close_day_status(uuid),
  public.close_store_day(uuid, text), public.admin_close_day_board(date)
  from public, anon, service_role;
grant execute on function public.admin_close_day_settings(), public.admin_set_close_day_settings(text), public.close_day_status(uuid),
  public.close_store_day(uuid, text), public.admin_close_day_board(date)
  to authenticated;

comment on table public.close_day_settings is 'Close the day (0187, point 146): the time a store not closed for the day raises the quiet alert (Console > Settings > Close the day).';
