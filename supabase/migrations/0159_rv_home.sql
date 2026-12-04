-- 0159: review of the intelligent Home (0148) and the speed build (0152) (reviewer rv-home, 4 Dec 2026).
--
-- 1. "Suggestions from my orders" switched off (Account > What RationMart remembers) now takes effect on
--    Home at once. The day's arrangement (category order, row order, item order, "something different"
--    nearest their categories, the bought list) is kept once a day per customer (0148); it was made
--    again only on the next India day, so a customer who said no kept a Home arranged from their
--    orders, views and searches for the rest of the day. Changing the switch now drops their
--    arrangements (household and Business, 0154 keeps both in home_personal_packages); the next open
--    makes a new one under the new choice.
-- 2. The store's package is also due when the India day has turned since it was built, or when a
--    banner's start or end time has passed since. Before, only the timed backstop (Settings, up to
--    1440 minutes) caught these: a banner whose sale had ended kept showing, a new one waited, and
--    after midnight the side card still said "Came in today" and the festival chip stayed.
-- 3. A screen timing no longer carries the visit's session id: the timing row had no user id, but the
--    session id joined it to the same visit's searches and views, which carry the user id. Timings
--    keep a fixed session value (Reports > Speed never reads it).
--
-- Replaced (from their latest definitions): core.home_store_due (0148), public.log_events (0152).
-- New: trigger home_personal_choice on public.customer_preferences, function core.home_personal_choice().

-- ---------------------------------------------------------------------------------------------
-- 1. The customer's choice drops their arrangements
-- ---------------------------------------------------------------------------------------------
create or replace function core.home_personal_choice()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.personal_suggestions is distinct from old.personal_suggestions then
    delete from public.home_personal_packages where user_id = new.user_id;
  end if;
  return null;
end;
$$;
create trigger home_personal_choice after insert or update of personal_suggestions on public.customer_preferences
  for each row execute function core.home_personal_choice();
revoke execute on function core.home_personal_choice() from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- 2. The store's package: due at the India day's turn and at a banner's start or end (from 0148)
-- ---------------------------------------------------------------------------------------------
create or replace function core.home_store_due(p public.home_store_packages)
returns boolean language sql stable as $$
  select p.source is null
      or (p.dirty_at is not null and p.built_at <= now() - interval '1 minute')
      or p.built_at <= now() - make_interval(mins => (core.home_rows()).package_backstop_minutes)
      -- rv-home (0159): a new India day (fresh "came in today", the festival, the week's turn).
      or (p.built_at at time zone 'Asia/Kolkata')::date <> (now() at time zone 'Asia/Kolkata')::date
      -- rv-home (0159): a banner started or ended since the build.
      or exists (select 1 from public.banners b
                  where b.is_active
                    and ((b.starts_at > p.built_at and b.starts_at <= now())
                         or (b.ends_at >= p.built_at and b.ends_at < now())));
$$;
revoke execute on function core.home_store_due(public.home_store_packages) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- 3. Screen timings without the visit's session id (from 0152)
-- ---------------------------------------------------------------------------------------------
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
  select case when e->>'event' = 'screen_timing' then null else auth.uid() end,
         -- rv-home (0159): a timing is never joined to the visit (its searches and views carry the user).
         case when e->>'event' = 'screen_timing' then 'screen_timing' else p_session end,
         p_app, e->>'event',
         case when e->>'section' in ('ten_min', 'two_day', 'b2b') then e->>'section' end,
         case when e->>'event' <> 'screen_timing' and e->>'store_id' ~* '^[0-9a-f-]{36}$' then (e->>'store_id')::uuid end,
         case when e->>'event' <> 'screen_timing' and e->>'product_id' ~* '^[0-9a-f-]{36}$' then (e->>'product_id')::uuid end,
         case when e->>'event' <> 'screen_timing' then left(nullif(trim(lower(e->>'query')), ''), 120) end,
         case when e->>'event' <> 'screen_timing' and e->>'results' ~ '^\d{1,6}$' then (e->>'results')::int end,
         case when e->>'event' <> 'screen_timing' and e->>'available' ~ '^-?\d{1,7}$' then (e->>'available')::int end,
         case when e->>'event' <> 'screen_timing' and e->>'quantity' ~ '^\d{1,4}$' then (e->>'quantity')::int end,
         case when e->>'event' = 'screen_timing' then core.speed_timing_payload(e->'payload')
              when jsonb_typeof(e->'payload') = 'object' and length((e->'payload')::text) <= 4000 then e->'payload' end
    from (select value as e from jsonb_array_elements(p_events) limit 50) x
   where e->>'event' in ('app_open', 'search', 'product_view', 'add_to_cart', 'remove_from_cart', 'checkout_view', 'checkout_started',
                         'checkout_error', 'order_placed', 'app_download', 'screen_timing')
     and (e->>'event' <> 'screen_timing' or core.speed_timing_payload(e->'payload') is not null)
     and (e->>'event' <> 'order_placed'
          or (auth.uid() is not null and e->'payload'->>'order_id' ~* '^[0-9a-f-]{36}$'
              and exists (select 1 from public.orders o where o.id = (e->'payload'->>'order_id')::uuid and o.user_id = auth.uid())));
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke execute on function public.log_events(text, text, jsonb) from public;
grant execute on function public.log_events(text, text, jsonb) to anon, authenticated;
