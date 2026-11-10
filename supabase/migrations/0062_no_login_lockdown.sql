-- S-C1 (audit, critical): someone with only the app key, never logged in, could call about 50
-- admin, staff, partner and rider functions (set prices and stock, record receipts, cancel or
-- deliver orders, change settings, switch AI on, read margins). Two causes, two fixes:
--
-- 1. The role checks. public.current_role() was NULL for a caller with no login (and for a login
--    without a profile), and "NULL not in (...)" and "not NULL" are not true in plpgsql, so checks
--    such as `if public.current_role() not in ('rider', 'admin') then raise` let them through. Now
--    an app caller with no login, or a login without a profile, is a customer, and every staff,
--    admin, partner and rider check says no. Calls that come with no app login at all (the edge
--    functions with the service key, the runner and Console 2 working on the database directly)
--    keep the old answer: they are trusted the same way as before.
--
-- 2. Who may call what. Every SECURITY DEFINER function in public (it runs with its owner's rights)
--    stops being callable without a login, apart from the catalogue and help functions the website
--    and the apps call before anyone logs in, the helpers the row rules call, and computed columns.
--    (Trigger functions too: a trigger fires whatever the caller may execute.)
--    Logged-in users and the service key keep exactly the functions they had; each function still
--    checks the caller's role itself. Functions made later are not callable without a login unless a
--    migration grants it (supabase/tests/no-login.sql lists the ones that are).

create or replace function public.current_role()
returns public.user_role
language sql
stable
security definer
set search_path = public
as $$
  select case
    when auth.uid() is not null then coalesce((select role from public.profiles where id = auth.uid()), 'customer'::public.user_role)
    -- An app or website caller (the app key or a login token) that is nobody in particular.
    when coalesce(nullif(current_setting('request.jwt.claim.role', true), ''),
                  nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role') in ('anon', 'authenticated')
      then 'customer'::public.user_role
    -- The service key and the database itself: as before.
    else null
  end;
$$;

do $$
declare
  -- Called before anyone logs in (catalogue, store and section, help pages, the app's checks,
  -- anonymous usage counts). Each only reads, except log_events (usage counts, no person).
  before_login text[] := array[
    'store_categories', 'section_status', 'available_slots', 'event_sign_up_state', 'company_details',
    'local_names', 'product_freshness', 'basket_suggestions', 'match_shopping_list', 'assistant_related',
    'ordering_settings_get', 'ordering_open', 'log_events'];
  rule_helpers text[];
  r record;
  auth_had boolean;
  service_had boolean;
begin
  -- The functions the row rules call, and what those call when they run as the caller.
  with recursive pol as (
    select distinct m[1] as name
      from pg_policies p, regexp_matches(coalesce(p.qual, '') || ' ' || coalesce(p.with_check, ''), '([a-z_][a-z0-9_]*)\s*\(', 'g') m
  ), fns as (
    select p.proname as name, p.prosecdef, p.prosrc from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
  ), clos(name) as (
    select f.name from fns f join pol on pol.name = f.name
    union
    select distinct f2.name
      from clos c join fns f on f.name = c.name and not f.prosecdef
      cross join lateral regexp_matches(f.prosrc, '([a-z_][a-z0-9_]*)\s*\(', 'g') m
      join fns f2 on f2.name = m[1]
  )
  select coalesce(array_agg(distinct name), '{}') into rule_helpers from clos;

  for r in
    select p.oid, p.oid::regprocedure as sig, p.proname,
           -- a computed column: one argument, a table's row
           (p.pronargs = 1 and (select t.typrelid from pg_type t where t.oid = p.proargtypes[0]) <> 0) as computed
      from pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.prosecdef and p.prokind = 'f'
  loop
    if r.proname = any(before_login) or r.proname = any(rule_helpers) or r.computed then
      execute format('grant execute on function %s to anon', r.sig);
    else
      -- Logged-in users and the service key keep exactly what they had (some functions are
      -- deliberately closed to them: internal and AI-only ones).
      auth_had := has_function_privilege('authenticated', r.oid, 'execute');
      service_had := has_function_privilege('service_role', r.oid, 'execute');
      execute format('revoke execute on function %s from public, anon', r.sig);
      if auth_had and not has_function_privilege('authenticated', r.oid, 'execute') then
        execute format('grant execute on function %s to authenticated', r.sig);
      end if;
      if service_had and not has_function_privilege('service_role', r.oid, 'execute') then
        execute format('grant execute on function %s to service_role', r.sig);
      end if;
    end if;
  end loop;
end $$;

-- Functions made from now on: logged-in users and the service key, never the no-login role.
alter default privileges in schema public revoke execute on functions from public;
alter default privileges in schema public revoke execute on functions from anon;
alter default privileges in schema public grant execute on functions to authenticated, service_role;
