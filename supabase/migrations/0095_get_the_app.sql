-- 0095: the website build (24 Nov 2026).
--
-- 1. "Get the app" on rationmart.in (decided 24 Nov 2026). Console > Settings > App download on the
--    website: on or off and the download link (https only; the test app until launch, then the
--    production app, with no code change). One settings row (app_download_settings, like the 0087
--    settings); visitors read only on/off and the link, through app_download_link(); an admin changes
--    it with admin_update_app_download_settings, and every change is written to the admin settings
--    log (admin_settings_log: which setting, who, before and after, when). A click on the download
--    button is a usage event (analytics_events 'app_download', through log_events of 0080);
--    admin_app_downloads counts them for Reports > Usage. The apps themselves are not changed.
-- 2. A paused shop says when it is back (decided 24 Nov 2026): store_open_states also answers
--    reopens_at for a shop closed by its own pause or holiday (stores.paused_until, 0088), worked out
--    from the pause, the shop's hours and its holidays (India time), so the website, the app and the
--    Console say "Paused · back at 3:30 pm" or "Closed for today · opens tomorrow 9:00 am" instead of
--    "Closed for now". A pause that has run out counts as over (as require_store_open, 0088; the
--    timed job reopens the shop within a minute).
-- 3. Cold-wait and road-map alerts ring in the Console (decided 24 Nov 2026): console_alerts_to_ring,
--    the open alerts of those two kinds nobody has marked seen, for the Console's sound and pop-up.
--
-- Replaced here (latest definitions in brackets): log_events (0080), store_open_states (0088; dropped
-- and made again: it returns reopens_at too, and runs with its owner's rights to read the shop's
-- holidays). Tables altered: analytics_events (event check: 'app_download').
-- New: app_download_settings, admin_settings_log, app_download_link, admin_app_download_settings,
-- admin_update_app_download_settings, admin_app_downloads, core.store_reopens_at,
-- console_alerts_to_ring.
-- As in 0062, nothing here runs through PUBLIC; each function is granted to who needs it.

-- ---------------------------------------------------------------------------------------------
-- 1. Get the app
-- ---------------------------------------------------------------------------------------------
create table public.app_download_settings (
  id boolean primary key default true check (id),
  is_on boolean not null default false,          -- the popup and the top bar's button on the website
  link text check (link is null or (char_length(link) <= 500 and link ~ '^https://[A-Za-z0-9.-]+(:[0-9]{1,5})?(/[^\s<>"]*)?$')),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  check (not is_on or link is not null)          -- on needs a link
);
insert into public.app_download_settings (id) values (true) on conflict do nothing;
alter table public.app_download_settings enable row level security;
create policy "app_download_settings admin read" on public.app_download_settings for select using (public.is_admin());
revoke all on table public.app_download_settings from public, anon, authenticated;
grant select on table public.app_download_settings to service_role;

-- Changes to settings, logged under the admin who made them (newest first on the settings page).
create table public.admin_settings_log (
  id bigint generated always as identity primary key,
  setting text not null check (char_length(setting) <= 60),
  admin_id uuid references public.profiles (id) on delete set null,
  before jsonb,
  after jsonb,
  at timestamptz not null default now()
);
create index admin_settings_log_setting_at on public.admin_settings_log (setting, at desc);
alter table public.admin_settings_log enable row level security;
create policy "admin_settings_log admin read" on public.admin_settings_log for select using (public.is_admin());
revoke all on table public.admin_settings_log from public, anon, authenticated;
grant select on table public.admin_settings_log to service_role;

-- For visitors (no login needed): just whether it is on and the link (no link while it is off).
create or replace function public.app_download_link()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce((select jsonb_build_object('on', s.is_on and s.link is not null, 'link', case when s.is_on then s.link end)
                     from public.app_download_settings s where s.id),
                  jsonb_build_object('on', false, 'link', null));
$$;

create or replace function public.admin_app_download_settings()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return (
    select jsonb_build_object(
             'is_on', s.is_on, 'link', s.link, 'updated_at', s.updated_at,
             'updated_by_name', (select p.full_name from public.profiles p where p.id = s.updated_by),
             'log', coalesce((select jsonb_agg(jsonb_build_object('at', l.at, 'admin_name', p.full_name, 'admin_phone', p.phone,
                                                                  'before', l.before, 'after', l.after) order by l.at desc)
                                from (select * from public.admin_settings_log x where x.setting = 'app_download' order by x.at desc limit 10) l
                                left join public.profiles p on p.id = l.admin_id), '[]'::jsonb))
      from public.app_download_settings s where s.id);
end;
$$;

-- On needs an https link; the link can be kept while it is off.
create or replace function public.admin_update_app_download_settings(p_on boolean, p_link text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_link text := nullif(trim(coalesce(p_link, '')), '');
  v_before jsonb;
  v_after jsonb;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_on is null then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if v_link is not null and (char_length(v_link) > 500 or v_link !~ '^https://[A-Za-z0-9.-]+(:[0-9]{1,5})?(/[^\s<>"]*)?$') then
    raise exception 'BAD_LINK' using errcode = 'P0001';
  end if;
  if p_on and v_link is null then
    raise exception 'LINK_NEEDED' using errcode = 'P0001';
  end if;
  select jsonb_build_object('is_on', is_on, 'link', link) into v_before from public.app_download_settings where id for update;
  v_after := jsonb_build_object('is_on', p_on, 'link', v_link);
  if v_before is distinct from v_after then
    update public.app_download_settings set is_on = p_on, link = v_link, updated_by = auth.uid(), updated_at = now() where id;
    insert into public.admin_settings_log (setting, admin_id, before, after) values ('app_download', auth.uid(), v_before, v_after);
  end if;
  return public.admin_app_download_settings();
end;
$$;

-- A click on the download button is a usage event (as 0080, with 'app_download').
alter table public.analytics_events drop constraint analytics_events_event_check;
alter table public.analytics_events add constraint analytics_events_event_check
  check (event in ('app_open', 'search', 'product_view', 'add_to_cart', 'remove_from_cart', 'checkout_view', 'checkout_started',
                   'checkout_error', 'order_placed', 'app_download'));

create or replace function public.log_events(p_session text, p_app text, p_events jsonb)
returns integer language plpgsql security definer set search_path = public as $$
declare
  n integer;
begin
  if p_session is null or length(p_session) not between 8 and 64 or p_app not in ('app', 'web')
     or p_events is null or jsonb_typeof(p_events) <> 'array' then
    return 0;
  end if;
  insert into public.analytics_events (user_id, session_id, app, event, section, store_id, product_id, query, results, available, quantity, payload)
  select auth.uid(), p_session, p_app, e->>'event',
         case when e->>'section' in ('ten_min', 'two_day', 'b2b') then e->>'section' end,
         case when e->>'store_id' ~* '^[0-9a-f-]{36}$' then (e->>'store_id')::uuid end,
         case when e->>'product_id' ~* '^[0-9a-f-]{36}$' then (e->>'product_id')::uuid end,
         left(nullif(trim(lower(e->>'query')), ''), 120),
         case when e->>'results' ~ '^\d{1,6}$' then (e->>'results')::int end,
         case when e->>'available' ~ '^-?\d{1,7}$' then (e->>'available')::int end,
         case when e->>'quantity' ~ '^\d{1,4}$' then (e->>'quantity')::int end,
         case when jsonb_typeof(e->'payload') = 'object' and length((e->'payload')::text) <= 4000 then e->'payload' end
    from (select value as e from jsonb_array_elements(p_events) limit 50) x
   where e->>'event' in ('app_open', 'search', 'product_view', 'add_to_cart', 'remove_from_cart', 'checkout_view', 'checkout_started',
                         'checkout_error', 'order_placed', 'app_download')
     and (e->>'event' <> 'order_placed'
          or (auth.uid() is not null and e->'payload'->>'order_id' ~* '^[0-9a-f-]{36}$'
              and exists (select 1 from public.orders o where o.id = (e->'payload'->>'order_id')::uuid and o.user_id = auth.uid())));
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke execute on function public.log_events(text, text, jsonb) from public;
grant execute on function public.log_events(text, text, jsonb) to anon, authenticated;

-- Reports > Usage: download button clicks in the dates (India days, both included), by visit and by
-- where on the website (payload.from: popup or top_bar), per day.
create or replace function public.admin_app_downloads(p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_from timestamptz;
  v_to timestamptz;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 366 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  v_from := p_from::timestamp at time zone 'Asia/Kolkata';
  v_to := (p_to + 1)::timestamp at time zone 'Asia/Kolkata';
  return (
    with d as (
      select e.session_id, coalesce(e.payload->>'from', 'top_bar') as place, (e.created_at at time zone 'Asia/Kolkata')::date as day
        from public.analytics_events e
       where e.event = 'app_download' and e.created_at >= v_from and e.created_at < v_to
    )
    select jsonb_build_object(
             'clicks', (select count(*) from d),
             'visits', (select count(distinct session_id) from d),
             'from_popup', (select count(*) from d where place = 'popup'),
             'from_top_bar', (select count(*) from d where place <> 'popup'),
             'days', coalesce((select jsonb_agg(jsonb_build_object('day', x.day, 'clicks', x.n) order by x.day)
                                 from (select day, count(*) as n from d group by day) x), '[]'::jsonb)));
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 2. A paused shop says when it is back
-- ---------------------------------------------------------------------------------------------
-- The first moment from p_from on (not before now) when the location is within its hours and not on
-- a holiday (India time); null if none in the next 60 steps (a long run of holidays).
create or replace function core.store_reopens_at(p_store_id uuid, p_from timestamptz, p_opens time, p_closes time)
returns timestamptz language plpgsql stable security definer set search_path = public as $$
declare
  v_at timestamptz := greatest(coalesce(p_from, now()), now());
  v_day date;
  v_time time;
begin
  for i in 1..60 loop
    v_day := (v_at at time zone 'Asia/Kolkata')::date;
    if exists (select 1 from public.store_holidays h where h.store_id = p_store_id and h.day = v_day) then
      v_at := (v_day + 1)::timestamp at time zone 'Asia/Kolkata';
      continue;
    end if;
    if public.within_store_hours(p_opens, p_closes, v_at) then
      return v_at;
    end if;
    -- Outside the hours: they open later today, or tomorrow.
    v_time := (v_at at time zone 'Asia/Kolkata')::time;
    v_at := ((case when v_time < p_opens then v_day else v_day + 1 end) + p_opens) at time zone 'Asia/Kolkata';
  end loop;
  return null;
end;
$$;
revoke execute on function core.store_reopens_at(uuid, timestamptz, time, time) from public, anon, authenticated, service_role;

-- As 0088, with reopens_at: when a shop closed by its own pause or holiday takes orders again. Runs
-- with its owner's rights to read the holidays (visitors cannot); it returns only the state and times.
drop function public.store_open_states(uuid[]);
create function public.store_open_states(p_ids uuid[])
returns table (id uuid, state text, opens_at time, closes_at time, reopens_at timestamptz)
language sql stable security definer set search_path = public as $$
  select s.id, x.state, s.opens_at, s.closes_at,
         case when x.state = 'closed_now' and s.closed_by = 'shop' and s.paused_until is not null
              then core.store_reopens_at(s.id, s.paused_until, s.opens_at, s.closes_at) end
    from public.stores s
    cross join lateral (
      select case public.store_state(s.is_open or (s.closed_by = 'shop' and coalesce(s.paused_until <= now(), false)), s.closed_by, s.opens_at, s.closes_at)
               when 'open' then 'open'
               when 'closed_hours' then case when s.kind = 'godown' then 'open' else 'closed_hours' end
               else 'closed_now' end as state) x
   where s.id = any(p_ids[1:500]);
$$;
revoke execute on function public.store_open_states(uuid[]) from public;
grant execute on function public.store_open_states(uuid[]) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- 3. Alerts that ring in the Console
-- ---------------------------------------------------------------------------------------------
-- Open cold-wait and road-map alerts nobody has marked seen: admins both kinds, store staff their
-- locations' cold waits (the same people console_alerts_open shows them to). The Console rings
-- each one once.
create or replace function public.console_alerts_to_ring()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_admin boolean := public.is_admin();
begin
  if not (v_admin or public.current_role() = 'store_staff') then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', a.id, 'kind', a.kind, 'store_id', a.store_id, 'store_code', s.code, 'store_name', s.name,
                                        'details', a.details, 'opened_at', a.opened_at) order by a.opened_at)
      from public.console_alerts a
      left join public.stores s on s.id = a.store_id
     where a.closed_at is null and a.seen_at is null and a.kind in ('cold_wait', 'road_map')
       and (v_admin or (a.kind = 'cold_wait' and public.is_location_staff(a.store_id)))), '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------------------------
revoke execute on function
  public.app_download_link(),
  public.admin_app_download_settings(),
  public.admin_update_app_download_settings(boolean, text),
  public.admin_app_downloads(date, date),
  public.console_alerts_to_ring()
  from public, anon, service_role;
grant execute on function
  public.admin_app_download_settings(),
  public.admin_update_app_download_settings(boolean, text),
  public.admin_app_downloads(date, date),
  public.console_alerts_to_ring()
  to authenticated;
-- Open without a login (reviewed in no-login.sql): only on/off and the link.
grant execute on function public.app_download_link() to anon, authenticated;
