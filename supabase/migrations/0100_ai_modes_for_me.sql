-- "Admins only" AI cards in the apps only when the server agrees (found 25 Nov 2026 on the test system).
--
-- The server counts an admin as an admin only after the two-step login (public.current_role(), 0067/0075).
-- The customer app and the website have no second step, yet they showed "admins_only" features by the
-- profile's role alone: an admin logged in by phone saw the AI cards, and every answer said "This AI
-- feature is switched off" (ai_begin_checks, 0053, refused them).
--
-- public.ai_feature_modes_for_me(): each feature's mode as THIS caller can use it, with the same check
-- as ai_begin_checks: no login, an Off feature, or an "admins only" feature for someone the server does
-- not count as an admin (is_admin(), after the second step) all read 'off'. The apps show a card only
-- when it is not 'off'. Open to visitors too (they read everything off, without a failed call).
-- public.ai_feature_modes() is unchanged for anything else that reads the plain switches.

create or replace function public.ai_feature_modes_for_me()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(f.key,
           case when auth.uid() is null or f.mode = 'off' then 'off'
                when f.mode = 'admins_only' and not public.is_admin() then 'off'
                else f.mode end), '{}'::jsonb)
    from public.ai_features f;
$$;
revoke execute on function public.ai_feature_modes_for_me() from public;
grant execute on function public.ai_feature_modes_for_me() to anon, authenticated, service_role;
