-- 0133: the customer bug hunt (build "hunt-customer", 29 Nov 2026), after the layout build.
--
-- Replaced: notification_prefs_get(), notification_prefs_set(boolean, text), core.offers_due(uuid,
-- timestamptz) (all from 0118). Altered: the default of notification_prefs.offers (0118). Data: the
-- seeded name of the b2b row in sections (0013).
--
-- 1. The website's section switch shows the names set in the Console again (sections.name), like the
--    app. The seeded name of the business section was "B2B"; the approved screens call it
--    "Business". Renamed here only while it still has the seeded name, so a name the owner set in
--    the Console is kept.

update public.sections set name = 'Business' where channel = 'b2b' and name = 'B2B';

-- 2. Offers are off until the customer turns them on (DPDP Act: marketing needs a clear yes). 0118
--    gave every customer "weekly" offers without asking: a customer with no row read as weekly, and
--    turning order updates off saved offers as weekly too. Order updates stay on by default (they are
--    about the customer's own order). Rows already saved are kept as they are: no offers sender
--    exists yet, and whether to reset them is the owner's question (see the hunt report).
alter table public.notification_prefs alter column offers set default 'off';

create or replace function public.notification_prefs_get()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  return coalesce((select jsonb_build_object('order_updates', n.order_updates, 'offers', n.offers, 'updated_at', n.updated_at)
                     from public.notification_prefs n where n.user_id = auth.uid()),
                  jsonb_build_object('order_updates', true, 'offers', 'off', 'updated_at', null));
end;
$$;

-- Null leaves a choice as it is (a first save with no offers choice saves them off).
create or replace function public.notification_prefs_set(p_order_updates boolean default null, p_offers text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  if p_offers is not null and p_offers not in ('off', 'weekly', 'daily') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  insert into public.notification_prefs (user_id, order_updates, offers)
  values (auth.uid(), coalesce(p_order_updates, true), coalesce(p_offers, 'off'))
  on conflict (user_id) do update
    set order_updates = coalesce(p_order_updates, notification_prefs.order_updates),
        offers = coalesce(p_offers, notification_prefs.offers), updated_at = now();
  return public.notification_prefs_get();
end;
$$;

-- For any sender of offers: never to a customer who has not said yes.
create or replace function core.offers_due(p_user uuid, p_last_sent timestamptz)
returns boolean language sql stable security definer set search_path = public as $$
  select case coalesce((select offers from public.notification_prefs where user_id = p_user), 'off')
           when 'off' then false
           when 'daily' then p_last_sent is null or p_last_sent <= now() - interval '1 day'
           else p_last_sent is null or p_last_sent <= now() - interval '7 days' end;
$$;
