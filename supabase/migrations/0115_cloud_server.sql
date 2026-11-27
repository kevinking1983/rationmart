-- 0115: production on an always-on Linux cloud server (decided 26 Nov 2026; cloud build).
--
-- Production moves off the owner's laptop to a cloud server. Two things the database now knows:
--
-- 1. Backups copied to the owner's PC. The server makes a backup every night (as before); the owner's
--    PC pulls each one over Tailscale whenever it is on (scripts/backup-pull.mjs). The runner records
--    every backup made (core.backup_made) and every copy the PC finished (core.backup_copied), so the
--    Console can warn when the PC has not copied one for 3 days (Console > Settings > Cloud server
--    sets the days) and the review check can say whether last night's backup reached the PC. Only a
--    backup made on the Linux server waits for a copy (expect_copy): production on the laptop today
--    is itself the owner's PC, so it never warns there.
-- 2. AI through the owner's laptop. The server's AI service reaches the laptop's Ollama over
--    Tailscale. A fixed rule (not AI: Console > Settings > Cloud server switches it, CLAUDE.md
--    "Not AI") checks every few minutes whether the laptop answers (npm run prod -- ai-check, a timer
--    on the server) and records it here (core.server_local_ai). While it does not answer, the
--    customers' AI buttons of the features the rule lists (voice ordering, shopping list to cart, AI
--    search, find a product from a photo) are hidden: ai_feature_modes_for_me reads them as 'off',
--    unless a card's route also has a provider that is set up and not on the laptop (a paid Gemini
--    or Claude key added later). They show again at the first check that the laptop answers. One
--    failed check is not enough (a Wi-Fi blip): the buttons hide after two in a row.
--
-- New: server_settings (one row, logged as 'cloud_server' by core.log_setting_change, 0101),
-- server_status (one row, written only by the runner), backup_runs; core.server_local_ai,
-- core.backup_made, core.backup_copied, core.ai_waits_for_laptop, core.backup_copy_state;
-- public.admin_server_status, public.admin_server_settings_set.
-- Replaced (latest definition in brackets): public.ai_feature_modes_for_me (0100).
-- As in 0062, nothing here runs through PUBLIC: the core functions are the runner's only (it runs
-- them as the database owner on the server), the admin functions are granted to logged-in callers
-- and check is_admin() themselves.

-- ---------------------------------------------------------------------------------------------
-- 1. The settings (Console > Settings > Cloud server)
-- ---------------------------------------------------------------------------------------------
create table public.server_settings (
  id boolean primary key default true check (id),
  -- The fixed rule: hide the listed customer AI features while the owner's laptop does not answer.
  laptop_ai_rule boolean not null default true,
  laptop_ai_features text[] not null default '{voice_order,list_to_cart,smart_search,photo_search}',
  -- Warn in the Console when the owner's PC has not copied a backup for this many days.
  backup_copy_warn_days integer not null default 3 check (backup_copy_warn_days between 1 and 30),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.server_settings (id) values (true) on conflict do nothing;
alter table public.server_settings enable row level security;
create policy "server_settings admin read" on public.server_settings for select using (public.is_admin());
revoke all on table public.server_settings from public, anon, authenticated;
grant select on table public.server_settings to service_role;
create trigger log_setting_change after update on public.server_settings
  for each row execute function core.log_setting_change('cloud_server');

-- What the runner last saw. Not a setting (it changes every few minutes), so it is not logged.
-- Until a check has run (the laptop or the test system, which have no check) the laptop counts as
-- answering, so nothing is hidden there.
create table public.server_status (
  id boolean primary key default true check (id),
  local_ai_up boolean not null default true,
  local_ai_fails integer not null default 0,
  -- Providers set up on the server that are not the laptop (gemini, anthropic): a card whose route
  -- has one of them still works while the laptop is off.
  other_ai_providers text[] not null default '{}',
  local_ai_checked_at timestamptz,
  local_ai_changed_at timestamptz
);
insert into public.server_status (id) values (true) on conflict do nothing;
alter table public.server_status enable row level security;
revoke all on table public.server_status from public, anon, authenticated;
grant select on table public.server_status to service_role;

-- Every backup the runner made, and when the owner's PC finished copying it.
create table public.backup_runs (
  name text primary key,
  made_at timestamptz not null default now(),
  size_bytes bigint check (size_bytes is null or size_bytes >= 0),
  -- Made on the Linux server: the owner's PC is expected to copy it.
  expect_copy boolean not null default false,
  copied_at timestamptz,
  copied_to text check (copied_to is null or length(copied_to) <= 80)
);
create index backup_runs_made on public.backup_runs (made_at desc);
create index backup_runs_copied on public.backup_runs (copied_at desc) where copied_at is not null;
alter table public.backup_runs enable row level security;
create policy "backup_runs admin read" on public.backup_runs for select using (public.is_admin());
revoke all on table public.backup_runs from public, anon, authenticated;
grant select on table public.backup_runs to service_role;

-- ---------------------------------------------------------------------------------------------
-- 2. The runner's records (as the database owner on the server; never callable from the apps)
-- ---------------------------------------------------------------------------------------------

-- One check of the laptop's AI. Down only after two failed checks in a row; up at the first answer.
-- Returns whether the laptop now counts as answering.
create or replace function core.server_local_ai(p_up boolean, p_other text[] default '{}')
returns boolean language plpgsql security definer set search_path = public as $$
declare
  v public.server_status%rowtype;
  v_fails integer;
  v_up boolean;
begin
  if p_up is null then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  insert into public.server_status (id) values (true) on conflict do nothing;
  select * into v from public.server_status where id for update;
  v_fails := case when p_up then 0 else v.local_ai_fails + 1 end;
  v_up := p_up or v_fails < 2;
  update public.server_status
     set local_ai_up = v_up,
         local_ai_fails = least(v_fails, 1000),
         other_ai_providers = coalesce((select array_agg(distinct x order by x) from unnest(coalesce(p_other, '{}')) x
                                         where x in ('gemini', 'anthropic')), '{}'),
         local_ai_checked_at = now(),
         local_ai_changed_at = case when v_up is distinct from v.local_ai_up then now() else v.local_ai_changed_at end
   where id;
  return v_up;
end;
$$;

-- A backup the runner made (again with the same name: its size is corrected).
create or replace function core.backup_made(p_name text, p_bytes bigint default null, p_expect_copy boolean default false)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_name is null or p_name !~ '^[a-z0-9][a-z0-9-]*-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}$' then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  insert into public.backup_runs (name, size_bytes, expect_copy)
  values (p_name, p_bytes, coalesce(p_expect_copy, false))
  on conflict (name) do update set size_bytes = coalesce(excluded.size_bytes, public.backup_runs.size_bytes),
                                   expect_copy = public.backup_runs.expect_copy or excluded.expect_copy;
end;
$$;

-- The owner's PC finished copying a backup (all its files checked). A backup made before this
-- migration (no row yet) is recorded now. The first finished copy counts; later ones only update
-- where it went.
create or replace function core.backup_copied(p_name text, p_to text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_name is null or p_name !~ '^[a-z0-9][a-z0-9-]*-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}$' then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  insert into public.backup_runs (name, expect_copy, copied_at, copied_to)
  values (p_name, true, now(), left(nullif(trim(coalesce(p_to, '')), ''), 80))
  on conflict (name) do update set copied_at = coalesce(public.backup_runs.copied_at, now()),
                                   copied_to = coalesce(excluded.copied_to, public.backup_runs.copied_to);
end;
$$;

-- The fixed rule for one AI feature: true while it is hidden because the laptop does not answer.
create or replace function core.ai_waits_for_laptop(p_key text, p_route text[])
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select s.laptop_ai_rule and p_key = any(s.laptop_ai_features) and not st.local_ai_up
           and 'local' = any(coalesce(p_route, '{}'))
           and not (coalesce(p_route, '{}') && st.other_ai_providers)
      from public.server_settings s cross join public.server_status st
     where s.id and st.id), false);
$$;

-- Where the copies to the owner's PC stand: the last backup made, the last copied, and whether to
-- warn (the server has been making backups that wait for a copy for longer than the warning days,
-- and none was copied in that time).
create or replace function core.backup_copy_state()
returns jsonb language sql stable security definer set search_path = public as $$
  with s as (select backup_copy_warn_days as days from public.server_settings where id),
  made as (select name, made_at from public.backup_runs order by made_at desc, name desc limit 1),
  copied as (select name, made_at, copied_at, copied_to from public.backup_runs where copied_at is not null order by copied_at desc limit 1),
  waiting as (select min(made_at) as since from public.backup_runs where expect_copy)
  select jsonb_build_object(
    'warn_days', coalesce((select days from s), 3),
    'expects_copies', (select since is not null from waiting),
    'last_made_name', (select name from made),
    'last_made_at', (select made_at from made),
    'last_copied_name', (select name from copied),
    'last_copied_made_at', (select made_at from copied),
    'last_copied_at', (select copied_at from copied),
    'copied_to', (select copied_to from copied),
    'warn', coalesce((select w.since < now() - make_interval(days => coalesce((select days from s), 3))
                        and coalesce((select copied_at from copied), '-infinity'::timestamptz) < now() - make_interval(days => coalesce((select days from s), 3))
                        from waiting w), false));
$$;

revoke execute on function core.server_local_ai(boolean, text[]), core.backup_made(text, bigint, boolean), core.backup_copied(text, text),
  core.ai_waits_for_laptop(text, text[]), core.backup_copy_state()
  from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- 3. The customers' AI buttons follow the rule (as 0100, with the laptop rule)
-- ---------------------------------------------------------------------------------------------
create or replace function public.ai_feature_modes_for_me()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(f.key,
           case when auth.uid() is null or f.mode = 'off' then 'off'
                when f.mode = 'admins_only' and not public.is_admin() then 'off'
                -- The fixed laptop rule (0115): hidden while the owner's laptop does not answer.
                when core.ai_waits_for_laptop(f.key, f.route) then 'off'
                else f.mode end), '{}'::jsonb)
    from public.ai_features f;
$$;
revoke execute on function public.ai_feature_modes_for_me() from public;
grant execute on function public.ai_feature_modes_for_me() to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- 4. The Console (admins): Settings > Cloud server, and the backup warning
-- ---------------------------------------------------------------------------------------------
create or replace function public.admin_server_status()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  s public.server_settings%rowtype;
  st public.server_status%rowtype;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into s from public.server_settings where id;
  select * into st from public.server_status where id;
  return jsonb_build_object(
    'settings', jsonb_build_object('laptop_ai_rule', s.laptop_ai_rule, 'laptop_ai_features', to_jsonb(s.laptop_ai_features),
                                   'backup_copy_warn_days', s.backup_copy_warn_days),
    'laptop_ai', jsonb_build_object('checked', st.local_ai_checked_at is not null, 'up', st.local_ai_up,
                                    'checked_at', st.local_ai_checked_at, 'changed_at', st.local_ai_changed_at,
                                    'other_providers', to_jsonb(st.other_ai_providers),
                                    'hidden', coalesce((select jsonb_agg(f.key order by f.key) from public.ai_features f
                                                         where core.ai_waits_for_laptop(f.key, f.route)), '[]'::jsonb)),
    -- The features the rule can list: the ones customers see in the website and the apps.
    'customer_features', coalesce((select jsonb_agg(jsonb_build_object('key', f.key, 'name', f.name, 'mode', f.mode, 'route', to_jsonb(f.route)) order by f.name)
                                     from public.ai_features f
                                    where f.key in ('voice_order', 'list_to_cart', 'smart_search', 'photo_search', 'photo_reading', 'lens_search')), '[]'::jsonb),
    'backups', core.backup_copy_state());
end;
$$;

create or replace function public.admin_server_settings_set(p_patch jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_features text[];
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_patch is null or jsonb_typeof(p_patch) <> 'object'
     or exists (select 1 from jsonb_object_keys(p_patch) k where k not in ('laptop_ai_rule', 'laptop_ai_features', 'backup_copy_warn_days'))
     or (p_patch ? 'laptop_ai_rule' and jsonb_typeof(p_patch->'laptop_ai_rule') <> 'boolean')
     or (p_patch ? 'laptop_ai_features' and jsonb_typeof(p_patch->'laptop_ai_features') <> 'array')
     or (p_patch ? 'backup_copy_warn_days' and (jsonb_typeof(p_patch->'backup_copy_warn_days') <> 'number'
                                                or (p_patch->>'backup_copy_warn_days')::numeric not between 1 and 30
                                                or (p_patch->>'backup_copy_warn_days')::numeric <> trunc((p_patch->>'backup_copy_warn_days')::numeric))) then
    raise exception 'BAD_SETTING' using errcode = 'P0001';
  end if;
  if p_patch ? 'laptop_ai_features' then
    select coalesce(array_agg(distinct x order by x), '{}') into v_features from jsonb_array_elements_text(p_patch->'laptop_ai_features') x;
    if exists (select 1 from unnest(v_features) x where not exists (select 1 from public.ai_features f where f.key = x)) then
      raise exception 'BAD_SETTING' using errcode = 'P0001';
    end if;
  end if;
  update public.server_settings
     set laptop_ai_rule = coalesce((p_patch->>'laptop_ai_rule')::boolean, laptop_ai_rule),
         laptop_ai_features = coalesce(v_features, laptop_ai_features),
         backup_copy_warn_days = coalesce((p_patch->>'backup_copy_warn_days')::integer, backup_copy_warn_days),
         updated_by = auth.uid(), updated_at = now()
   where id;
  return public.admin_server_status();
end;
$$;

revoke execute on function public.admin_server_status(), public.admin_server_settings_set(jsonb) from public, anon;
grant execute on function public.admin_server_status(), public.admin_server_settings_set(jsonb) to authenticated;
