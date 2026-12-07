-- 0196: build "aiwait" (pause of 6 Dec 2026; docs/TODO.md "Point 149: one list of AI suggestions waiting for a
-- person", next-level review point 149; and "What-if: more weeks without the server stopping it", To-discuss #317
-- and #318). Built on what exists, no new system: every AI output is already in ai_recommendations (0040) with its
-- status, and Needs you today (0178) is the owner's list of what waits. Nothing here is AI and nothing here decides:
-- the list only opens the page where a person decides, the human path unchanged.
--
-- 1. Console > AI > Waiting for you (public.admin_ai_waiting): every pending suggestion that waits for a staff
--    decision on a Console page (core.ai_waiting_rows), grouped by feature, oldest first, each with the page where a
--    person accepts, edits or rejects it (core.ai_waiting_page). A suggestion waits on a page when that page keeps
--    showing it until someone decides:
--      - price lines (market prices, the price review file, the assistant's price changes): Inventory > Prices of
--        the store, while a line of it is pending;
--      - the notifier's ideas: Notifications > Add a topic, while one is pending;
--      - a shelf guide: Ops > Shelf guide of its store, while the guide is pending;
--      - a word for a search that finds nothing: Words, plan and freshness;
--      - the login-code advice: Reports > Login codes (the page shows the last day's one);
--      - the assistant's recommendations (purchase orders, prices, documents, a rider, a plan): Assistant, where the
--        person who asked sees "Suggestions waiting for you".
--    Left out: customer-side suggestions (Shopping list to cart, AI search, voice ordering, list photos and the like,
--    which the customer decides), the delivery app's (the rider decides on the card), suggestions decided at once on
--    a screen that does not keep them (reply drafts, triage, the packer's), served answers (summaries, translations,
--    Ask your data) and What-if tries (estimates; "Use this value" stays open).
-- 2. Needs you today (group Checks): "AI suggestions waiting for a person", the count and the oldest, opening the list.
-- 3. A suggestion nobody decided within 14 days (Settings > Reports > AI suggestions nobody decides:
--    ai_waiting_settings, settings log label ai_waiting) is marked Expired by the nightly job (purge_housekeeping;
--    core.expire_ai_suggestions). A fixed rule, not AI. Expired is a new status value of the record (a text check, so
--    no enum is involved); the row is kept, with when and why, and the page's own pending rows of it (price lines,
--    the notifier's ideas, a shelf guide) are marked Expired with it, so no page offers a stale suggestion. Every
--    feature's pending suggestions expire (customer-side ones too), except What-if tries. The AI scorecard counts
--    them (admin_ai_scorecard: expired, the share of the period's suggestions).
-- 4. What-if in pieces of 100 weeks needs nothing in the database: each piece is checked by ai_begin like a try, and
--    only the finished try is recorded (one ai_recommendations row, with each piece's random start), so the limits
--    per person (0165) count one try (supabase/functions/what-if).
--
-- New: table ai_waiting_settings; index ai_recommendations_pending_idx; core.ai_expire_days, core.ai_waiting_page,
-- core.ai_waiting_about, core.ai_waiting_rows, core.expire_ai_suggestions, public.admin_ai_waiting,
-- public.admin_set_ai_waiting_settings.
-- Replaced (latest definitions in brackets): core.needs_you_today (0188: one line in Checks), public.purge_housekeeping
-- (0186: also expires old suggestions), public.admin_ai_scorecard (0091: dropped and made again with the column
-- expired at the end).
-- Altered: the status checks of ai_recommendations (0040), price_suggestions (0078), notify_suggestions (0143) and
-- shelf_guides (0079): each also allows 'expired'.

-- ---------------------------------------------------------------------------------------------
-- 1. Expired: one more status, kept in the record
-- ---------------------------------------------------------------------------------------------
alter table public.ai_recommendations drop constraint ai_recommendations_status_check;
alter table public.ai_recommendations add constraint ai_recommendations_status_check
  check (status in ('pending', 'accepted', 'edited', 'rejected', 'failed', 'expired'));
alter table public.price_suggestions drop constraint price_suggestions_status_check;
alter table public.price_suggestions add constraint price_suggestions_status_check
  check (status in ('pending', 'accepted', 'edited', 'rejected', 'superseded', 'expired'));
alter table public.notify_suggestions drop constraint notify_suggestions_status_check;
alter table public.notify_suggestions add constraint notify_suggestions_status_check
  check (status in ('pending', 'accepted', 'edited', 'rejected', 'expired'));
alter table public.shelf_guides drop constraint shelf_guides_status_check;
alter table public.shelf_guides add constraint shelf_guides_status_check
  check (status in ('pending', 'accepted', 'edited', 'rejected', 'replaced', 'expired'));
comment on column public.ai_recommendations.status is
  'pending, accepted, edited, rejected, failed; expired (aiwait build, 0196): nobody decided within the days in Settings, closed by the nightly job (a fixed rule)';

-- The waiting list and the nightly job read the pending ones, oldest first.
create index if not exists ai_recommendations_pending_idx on public.ai_recommendations (created_at) where status = 'pending';

-- ---------------------------------------------------------------------------------------------
-- 2. The days before a suggestion expires (Console > Settings > Reports)
-- ---------------------------------------------------------------------------------------------
create table public.ai_waiting_settings (
  id boolean primary key default true check (id),
  -- A suggestion still pending this many days after it was made is marked Expired by the nightly job.
  expire_days integer not null default 14 check (expire_days between 3 and 90),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.ai_waiting_settings (id) values (true) on conflict do nothing;
alter table public.ai_waiting_settings enable row level security;  -- no policies: the functions below
revoke all on table public.ai_waiting_settings from public, anon, authenticated;
grant select on table public.ai_waiting_settings to service_role;
create trigger log_setting_change after update on public.ai_waiting_settings
  for each row execute function core.log_setting_change('ai_waiting');
comment on table public.ai_waiting_settings is 'aiwait build (0196, point 149): days before an AI suggestion nobody decided is marked Expired. A fixed rule the owner sets, not AI.';

create or replace function core.ai_expire_days()
returns integer language sql stable security definer set search_path = public as $$
  select coalesce((select s.expire_days from public.ai_waiting_settings s where s.id), 14);
$$;

-- ---------------------------------------------------------------------------------------------
-- 3. Which suggestions wait for a staff decision, and where a person decides each
-- ---------------------------------------------------------------------------------------------
-- The Console page where a person decides this pending suggestion, or null when it does not wait on a page (see the
-- top of the file). The page's own rule decides: a price line, an idea or a guide still pending; the login-code
-- advice of the last day (the page shows only that one); the assistant's recommendation.
create or replace function core.ai_waiting_page(r public.ai_recommendations)
returns text language plpgsql stable security definer set search_path = public as $$
declare
  v_store uuid;
begin
  if r.status <> 'pending' or r.feature = 'what_if' then
    return null;
  end if;
  -- Price lines (0078): Inventory > Prices of the first store with a line still pending (a list's line: any store).
  if r.feature in ('market_prices', 'price_review') or r.output ? 'price_lines' or coalesce(r.output->'recommendation', '{}'::jsonb) ? 'price_lines' then
    if exists (select 1 from public.price_suggestions ps where ps.recommendation_id = r.id and ps.status = 'pending') then
      select ps.store_id into v_store from public.price_suggestions ps
       where ps.recommendation_id = r.id and ps.status = 'pending' and ps.store_id is not null order by ps.id limit 1;
      return '/inventory' || coalesce('?store=' || v_store::text, '') || '#prices';
    end if;
    if r.feature in ('market_prices', 'price_review') then
      return null;
    end if;
  end if;
  if r.feature = 'notify_suggest' then
    return case when exists (select 1 from public.notify_suggestions s where s.recommendation_id = r.id and s.status = 'pending')
                then '/notifications?view=add' end;
  end if;
  if r.feature = 'shelf_guide' then
    return (select '/ops/shelves?store=' || g.store_id::text from public.shelf_guides g where g.recommendation_id = r.id and g.status = 'pending' limit 1);
  end if;
  if r.feature = 'search_words' then
    return '/rules#word-suggestions';
  end if;
  if r.feature = 'login_code_advice' then
    return case when r.created_at > now() - interval '1 day' then '/reports/login-codes' end;
  end if;
  if (r.feature like 'admin\_%' or r.feature = 'bill_reader') and jsonb_typeof(r.output->'recommendation') = 'object' then
    return '/assistant';
  end if;
  return null;
end;
$$;

-- What the suggestion is about, for the list's words (the Console words it: apps/admin/src/lib/ai-waiting.ts).
create or replace function core.ai_waiting_about(r public.ai_recommendations)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'prices', (select nullif(count(*), 0) from public.price_suggestions ps where ps.recommendation_id = r.id and ps.status = 'pending'),
    'ideas', case when r.feature = 'notify_suggest' then (select count(*) from public.notify_suggestions s where s.recommendation_id = r.id and s.status = 'pending') end,
    'store', case when r.feature = 'shelf_guide' then (select st.code from public.shelf_guides g join public.stores st on st.id = g.store_id where g.recommendation_id = r.id limit 1) end,
    'search', case when r.feature = 'search_words' then left(r.input_summary->>'query', 80) end,
    'advice', case when r.feature = 'login_code_advice' then r.output->>'kind' end,
    'title', case when jsonb_typeof(r.output->'recommendation') = 'object'
                  then left(coalesce(r.output->>'title', r.output->'recommendation'->>'type'), 120) end,
    'kind', case when jsonb_typeof(r.output->'recommendation') = 'object' then r.output->'recommendation'->>'type' end));
$$;

-- Every suggestion waiting for a staff decision, oldest first.
create or replace function core.ai_waiting_rows()
returns table (id uuid, feature text, created_at timestamptz, requested_by uuid, href text, about jsonb)
language sql stable security definer set search_path = public as $$
  select w.id, w.feature, w.created_at, w.requested_by, w.href, core.ai_waiting_about(w.r)
    from (select r.id, r.feature, r.created_at, r.requested_by, core.ai_waiting_page(r) as href, r
            from public.ai_recommendations r
           where r.status = 'pending' and r.feature <> 'what_if') w
   where w.href is not null
   order by w.created_at, w.id;
$$;

-- Console > AI > Waiting for you (admins): the suggestions by feature (the oldest waiting first), each with its page.
-- At most 100 listed per feature; the counts are all of them. Information only: nothing is decided here.
create or replace function public.admin_ai_waiting()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_days integer := core.ai_expire_days();
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return (
    with w as materialized (select * from core.ai_waiting_rows())
    select jsonb_build_object(
      'expire_days', v_days,
      'settings', (select jsonb_build_object('expire_days', s.expire_days, 'updated_at', s.updated_at,
                                             'updated_by_name', (select p.full_name from public.profiles p where p.id = s.updated_by))
                     from public.ai_waiting_settings s where s.id),
      'total', (select count(*) from w),
      'oldest_at', (select min(w.created_at) from w),
      'groups', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'feature', g.feature, 'name', coalesce(f.name, g.feature), 'count', g.n, 'oldest_at', g.oldest,
                 'items', (select jsonb_agg(jsonb_build_object('id', x.id, 'created_at', x.created_at, 'href', x.href, 'about', x.about,
                                                               'asked_by', p.full_name, 'expires_at', x.created_at + make_interval(days => v_days))
                                            order by x.created_at, x.id)
                             from (select * from w where w.feature = g.feature order by w.created_at, w.id limit 100) x
                             left join public.profiles p on p.id = x.requested_by))
               order by g.oldest, g.feature)
          from (select w.feature, count(*) as n, min(w.created_at) as oldest from w group by w.feature) g
          left join public.ai_features f on f.key = g.feature), '[]'::jsonb)));
end;
$$;

-- Settings > Reports > AI suggestions nobody decides (admins): the days before Expired. Logged (ai_waiting).
create or replace function public.admin_set_ai_waiting_settings(p_expire_days integer)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_expire_days is null or p_expire_days not between 3 and 90 then
    raise exception 'BAD_DAYS' using errcode = 'P0001';
  end if;
  update public.ai_waiting_settings set expire_days = p_expire_days, updated_by = auth.uid(), updated_at = now()
   where id and expire_days is distinct from p_expire_days;
  return (select jsonb_build_object('expire_days', s.expire_days, 'updated_at', s.updated_at) from public.ai_waiting_settings s where s.id);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 4. Expired: the nightly job (a fixed rule)
-- ---------------------------------------------------------------------------------------------
-- Every suggestion still pending after the days in Settings (What-if tries excepted) is marked Expired, with when and
-- why; nobody decided it, so decided_by stays empty. The page's own pending rows of it are marked Expired with it.
-- Returns how many suggestions expired.
create or replace function core.expire_ai_suggestions()
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_days integer := core.ai_expire_days();
  v_note text;
  v_ids uuid[];
begin
  v_note := 'Expired: nobody decided within ' || v_days || ' days';
  select coalesce(array_agg(r.id), '{}') into v_ids
    from public.ai_recommendations r
   where r.status = 'pending' and r.feature <> 'what_if' and r.created_at < now() - make_interval(days => v_days);
  if cardinality(v_ids) = 0 then
    return 0;
  end if;
  update public.price_suggestions set status = 'expired', decided_at = now(), decision_note = v_note
   where recommendation_id = any(v_ids) and status = 'pending';
  update public.notify_suggestions set status = 'expired', decided_at = now()
   where recommendation_id = any(v_ids) and status = 'pending';
  update public.shelf_guides set status = 'expired', decided_at = clock_timestamp(), decision_note = v_note
   where recommendation_id = any(v_ids) and status = 'pending';
  update public.ai_recommendations set status = 'expired', decided_at = now(), decision_note = v_note
   where id = any(v_ids) and status = 'pending';
  return cardinality(v_ids);
end;
$$;

-- As 0186, with old AI suggestions expired.
create or replace function public.purge_housekeeping()
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.purge_housekeeping_base();
  perform public.ai_purge_readings();
  perform public.purge_area_waitlist();
  perform core.purge_location_requests();
  perform public.purge_open_waitlist();
  -- messages build (0186): messages older than Settings > Messages in Account's days.
  perform core.purge_account_messages();
  -- aiwait build (0196, point 149): AI suggestions nobody decided within Settings' days are marked Expired.
  perform core.expire_ai_suggestions();
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 5. The AI scorecard counts them (as 0091, with expired at the end: the share of the period's suggestions)
-- ---------------------------------------------------------------------------------------------
drop function public.admin_ai_scorecard(integer);
create function public.admin_ai_scorecard(p_days integer default 30)
returns table (feature text, name text, suggestions bigint, task_completion numeric, decided numeric, acceptance numeric, accepted_unchanged numeric,
               ai_ms_median numeric, decide_min_median numeric, complaints_per_100 numeric, expired numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return query
    with r as (
      select x.*, x.status in ('accepted', 'edited', 'rejected') as is_decided
        from public.ai_recommendations x
       where x.created_at > now() - make_interval(days => greatest(1, least(coalesce(p_days, 30), 365)))
    )
    select r.feature, coalesce(max(f.name), r.feature), count(*),
           round(count(*) filter (where r.status <> 'failed')::numeric / count(*), 4),
           round(count(*) filter (where r.is_decided)::numeric / count(*), 4),
           round(count(*) filter (where r.status in ('accepted', 'edited'))::numeric / nullif(count(*) filter (where r.is_decided), 0), 4),
           round(count(*) filter (where r.status = 'accepted')::numeric / nullif(count(*) filter (where r.is_decided), 0), 4),
           (percentile_cont(0.5) within group (order by r.latency_ms))::numeric,
           round((percentile_cont(0.5) within group (order by extract(epoch from r.decided_at - r.created_at) / 60) filter (where r.is_decided))::numeric, 2),
           round(100.0 * count(*) filter (where r.status = 'rejected' and r.decision_note is not null) / count(*), 2),
           -- aiwait build (0196): nobody decided them within Settings' days.
           round(count(*) filter (where r.status = 'expired')::numeric / count(*), 4)
      from r left join public.ai_features f on f.key = r.feature
     group by r.feature
     order by count(*) desc, r.feature;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 6. Needs you today (latest 0188), with the line "AI suggestions waiting for a person" (group Checks)
-- ---------------------------------------------------------------------------------------------
create or replace function core.needs_you_today(p_store_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_now timestamptz := now();
  v_today date := core.ist_today();
  v_lines jsonb := '[]'::jsonb;
  n integer;
  v_oldest timestamptz;
  v_amount bigint;
  v_store uuid;
  v_items jsonb;
begin
  -- ===================================================================== Money
  -- Refunds the gateway could not make (six errors, or cancelled by it): Support > Failed refunds lists them first.
  select count(*), min(r.updated_at), sum(r.amount) into n, v_oldest, v_amount
    from public.refunds r join public.payments p on p.id = r.payment_id join public.orders o on o.id = p.order_id
   where r.status = 'failed' and (p_store_id is null or o.store_id = p_store_id);
  if n > 0 then
    v_lines := v_lines || jsonb_build_object('group', 'money', 'key', 'refunds_failed', 'count', n, 'oldest_at', v_oldest, 'amount', v_amount,
                                             'href', '/support/refunds');
  end if;
  -- Customers' dues (failed or refused deliveries) still open: Orders > At the door, dues.
  select count(*), min(d.created_at), sum(d.owed) into n, v_oldest, v_amount
    from public.customer_dues d join public.orders o on o.id = d.order_id
   where d.status = 'open' and d.owed > 0 and (p_store_id is null or o.store_id = p_store_id);
  if n > 0 then
    v_lines := v_lines || jsonb_build_object('group', 'money', 'key', 'dues_open', 'count', n, 'oldest_at', v_oldest, 'amount', v_amount,
                                             'href', '/orders/door#dues');
  end if;
  -- B2B prices held by the move check (more than the setting's 30 %): Inventory > B2B prices, Waiting for you.
  select count(*), min(h.created_at) into n, v_oldest
    from public.b2b_price_holds h
   where h.status = 'pending' and (p_store_id is null or h.store_id = p_store_id);
  if n > 0 then
    v_lines := v_lines || jsonb_build_object('group', 'money', 'key', 'b2b_prices_held', 'count', n, 'oldest_at', v_oldest,
                                             'href', '/inventory/b2b-prices');
  end if;
  -- Cash handovers not confirmed in time: the rider's (in the app) and the admin's (cash a store handed over).
  select count(*), min((w.details->>'at')::timestamptz), sum((w.details->>'amount')::bigint) into n, v_oldest, v_amount
    from core.cash_alerts_wanted(v_now) w
   where w.what in ('rider_unconfirmed', 'admin_unconfirmed') and (p_store_id is null or w.store_id = p_store_id);
  if n > 0 then
    v_lines := v_lines || jsonb_build_object('group', 'money', 'key', 'cash_unconfirmed', 'count', n, 'oldest_at', v_oldest, 'amount', v_amount,
                                             'href', '/ops/cash?view=unconfirmed');
  end if;
  -- Cash above the rider limit, or above a store's alert amount; waiting since its alert opened.
  select count(*), min(a.opened_at) into n, v_oldest
    from core.cash_alerts_wanted(v_now) w
    left join public.console_alerts a on a.kind = 'cash' and a.closed_at is null and a.details->>'what' = w.what and a.details->>'key' = w.key
   where w.what in ('rider_limit', 'store_amount') and (p_store_id is null or w.store_id = p_store_id);
  if n > 0 then
    v_lines := v_lines || jsonb_build_object('group', 'money', 'key', 'cash_over', 'count', n, 'oldest_at', v_oldest,
                                             'href', '/ops/cash?view=over');
  end if;

  -- ===================================================================== Orders and delivery
  select count(*), min(a.created_at) into n, v_oldest
    from public.support_approvals a join public.support_tickets t on t.id = a.ticket_id left join public.orders o on o.id = t.order_id
   where a.status = 'pending' and a.kind in ('refund', 'missing_items') and (p_store_id is null or o.store_id = p_store_id);
  if n > 0 then
    v_lines := v_lines || jsonb_build_object('group', 'orders', 'key', 'approvals', 'count', n, 'oldest_at', v_oldest,
                                             'href', '/support/approvals?view=refunds');
  end if;
  select count(*), min(a.created_at) into n, v_oldest
    from public.support_approvals a join public.support_tickets t on t.id = a.ticket_id left join public.orders o on o.id = t.order_id
   where a.status = 'pending' and a.kind = 'failed_delivery' and (p_store_id is null or o.store_id = p_store_id);
  if n > 0 then
    v_lines := v_lines || jsonb_build_object('group', 'orders', 'key', 'failed_deliveries', 'count', n, 'oldest_at', v_oldest,
                                             'href', '/support/approvals?view=failed_delivery');
  end if;
  -- B2B orders the shop has not confirmed: the answer is due within 30 minutes, or late (cancelled by the
  -- 5-minute job once past it).
  select count(*), min(o.created_at) into n, v_oldest
    from public.orders o
   where o.status = 'awaiting_confirmation' and o.channel = 'b2b' and o.respond_by < v_now + interval '30 minutes'
     and (p_store_id is null or o.store_id = p_store_id);
  if n > 0 then
    v_lines := v_lines || jsonb_build_object('group', 'orders', 'key', 'b2b_late', 'count', n, 'oldest_at', v_oldest,
                                             'href', '/orders/history?view=b2b_waiting');
  end if;

  -- ===================================================================== Stock
  -- Low stock: the open alerts. "Open" goes to the store with the most (or the store asked for).
  select count(*), min(a.opened_at) into n, v_oldest
    from public.console_alerts a
   where a.kind = 'low_stock' and a.closed_at is null and (p_store_id is null or a.store_id = p_store_id);
  if n > 0 then
    select a.store_id into v_store from public.console_alerts a
     where a.kind = 'low_stock' and a.closed_at is null and a.store_id is not null and (p_store_id is null or a.store_id = p_store_id)
     group by a.store_id order by count(*) desc, min(a.opened_at) limit 1;
    v_lines := v_lines || jsonb_build_object('group', 'stock', 'key', 'low_stock', 'count', n, 'oldest_at', v_oldest,
                                             'href', '/inventory/levels' || coalesce('?store=' || v_store, ''));
  end if;
  -- (Built on the messages build's 0186 definition: its "didn't reach the phone" line is kept below.)
  -- forecast build (0188, point 144): items falling short before the supplier can deliver (booked mornings plus
  -- the forecast, or the 28-day average, pass stock plus what is on order within the lead time): the item, the
  -- store and the shortfall of the five largest; "Open" goes to the "what to buy" list of the store with the most.
  select coalesce(jsonb_agg(jsonb_build_object('store_id', f.store_id, 'store_code', s.code, 'name', f.name, 'unit_label', f.unit_label, 'short_by', f.short_by)
                            order by f.short_by desc, f.name, s.code), '[]'::jsonb)
    into v_items
    from core.falling_short(p_store_id) f join public.stores s on s.id = f.store_id;
  n := jsonb_array_length(v_items);
  if n > 0 then
    select (e->>'store_id')::uuid into v_store from jsonb_array_elements(v_items) e
     group by 1 order by count(*) desc, sum((e->>'short_by')::int) desc limit 1;
    v_lines := v_lines || jsonb_build_object('group', 'stock', 'key', 'falling_short', 'count', n, 'oldest_at', null,
                                             'items', (select jsonb_agg(e - 'store_id' order by k) from jsonb_array_elements(v_items) with ordinality x(e, k) where k <= 5),
                                             'href', '/buying/suggestions?view=short&store=' || v_store);
  end if;
  -- reports build (0192, point 155): products above the complaint line in the last 30 days (Settings > Reports >
  -- Complaint line); "Open" goes to Reports > Complaints. Nothing is hidden or stopped by itself: a person decides.
  select count(*) into n from core.complaint_products_above(p_store_id);
  if n > 0 then
    v_lines := v_lines || jsonb_build_object('group', 'stock', 'key', 'complaints_above', 'count', n, 'oldest_at', null,
                                             'href', '/reports/complaints' || coalesce('?store=' || p_store_id, ''));
  end if;
  -- Supplier orders due (expected today or before) and not received; waiting since the expected day began.
  select count(*), core.ist_day_start(min(po.expected_at)) into n, v_oldest
    from public.purchase_orders po
   where po.status in ('sent', 'partly_received') and po.expected_at <= v_today and (p_store_id is null or po.store_id = p_store_id);
  if n > 0 then
    v_lines := v_lines || jsonb_build_object('group', 'stock', 'key', 'purchase_orders', 'count', n, 'oldest_at', v_oldest,
                                             'href', '/buying/orders?view=due' || coalesce('&store=' || p_store_id, ''));
  end if;
  -- Transfer sheets sent and not received yet (from or to the store).
  select count(*), min(t.sent_at) into n, v_oldest
    from public.stock_transfers t
   where t.status = 'on_the_way' and (p_store_id is null or p_store_id in (t.from_store_id, t.to_store_id));
  if n > 0 then
    v_lines := v_lines || jsonb_build_object('group', 'stock', 'key', 'transfers_on_the_way', 'count', n, 'oldest_at', v_oldest,
                                             'href', '/stock/transfers?view=on_the_way' || coalesce('&store=' || p_store_id, ''));
  end if;
  -- Transfer lines received short, not settled yet.
  select count(*), min(g.received_at) into n, v_oldest
    from core.transfer_open_gaps() g
   where p_store_id is null or p_store_id in (g.from_store_id, g.to_store_id);
  if n > 0 then
    v_lines := v_lines || jsonb_build_object('group', 'stock', 'key', 'transfer_gaps', 'count', n, 'oldest_at', v_oldest,
                                             'href', '/stock/transfers?view=gaps' || coalesce('&store=' || p_store_id, ''));
  end if;
  -- Items found out of stock while packing (the register said they were there): Stock checks, to recount.
  select count(*), min(f.created_at) into n, v_oldest
    from public.pick_failures f
   where f.kind = 'out_of_stock' and f.resolved_at is null and (p_store_id is null or f.store_id = p_store_id);
  if n > 0 then
    select f.store_id into v_store from public.pick_failures f
     where f.kind = 'out_of_stock' and f.resolved_at is null and (p_store_id is null or f.store_id = p_store_id)
     group by f.store_id order by count(*) desc, min(f.created_at) limit 1;
    v_lines := v_lines || jsonb_build_object('group', 'stock', 'key', 'packing_mismatch', 'count', n, 'oldest_at', v_oldest,
                                             'href', '/stock/checks?view=out_of_stock&store=' || v_store);
  end if;

  -- ===================================================================== Customers
  select count(*), min(t.created_at) into n, v_oldest
    from public.support_tickets t left join public.orders o on o.id = t.order_id
   where t.status not in ('resolved', 'closed') and t.first_response_at is null and t.first_response_due < v_now
     and (p_store_id is null or coalesce(t.store_id, o.store_id) = p_store_id);
  if n > 0 then
    v_lines := v_lines || jsonb_build_object('group', 'customers', 'key', 'tickets_overdue', 'count', n, 'oldest_at', v_oldest,
                                             'href', '/support?view=overdue');
  end if;
  -- messages build (0186, point 150): messages of the last 24 hours that reached no phone and went by no SMS
  -- (core.message_not_reached): Admin > Notifications > Messages in Account lists them.
  select count(*), min(x.planned_at) into n, v_oldest
    from public.notify_sends x
   where x.planned_at >= v_now - interval '24 hours' and (x.status in ('failed', 'dropped') or x.sms = 'failed')
     and core.message_not_reached(x.kind, x.status, x.error, x.sms) and (p_store_id is null or x.store_id = p_store_id);
  if n > 0 then
    v_lines := v_lines || jsonb_build_object('group', 'customers', 'key', 'messages_not_reached', 'count', n, 'oldest_at', v_oldest,
                                             'href', '/notifications?view=not_reached');
  end if;

  -- ===================================================================== Stores
  -- Paused now by the busy rule, worked out as the Store log's busy section shows it (core.store_busy; the last
  -- written state can be stale until something asks again). Since when: the last written change, when it is this.
  select count(*), min(case when w.state = b.state then w.since end) into n, v_oldest
    from public.stores s cross join lateral core.store_busy(s.id) b
    left join public.store_busy_now w on w.store_id = s.id
   where s.kind = 'dark_store' and b.state in ('paused_busy', 'paused_no_riders') and (p_store_id is null or s.id = p_store_id);
  if n > 0 then
    v_lines := v_lines || jsonb_build_object('group', 'stores', 'key', 'paused_stores', 'count', n, 'oldest_at', v_oldest,
                                             'href', '/stores/log?view=paused' || coalesce('&store=' || p_store_id, '') || '#busy');
  end if;

  -- ===================================================================== Checks (they belong to no store)
  if p_store_id is null then
    -- Pricing and margins: the city-wide values still marked "to review" (no row yet counts as to review, as
    -- the page shows it).
    select count(*), min(v.updated_at) into n, v_oldest
      from public.pricing_keys k left join public.pricing_values v on v.key = k.key and v.store_id is null
     where coalesce(v.to_review, true);
    if n > 0 then
      v_lines := v_lines || jsonb_build_object('group', 'checks', 'key', 'pricing_to_review', 'count', n, 'oldest_at', v_oldest,
                                               'href', '/pricing?view=to_review');
    end if;
    -- Account deletions past their date (the hourly job is two hours late, or something is still open) or a
    -- delivery partner's, which an admin deletes.
    select count(*), min(coalesce(d.erase_after, d.requested_at)) into n, v_oldest
      from public.account_deletions d
     where d.status = 'waiting' and (d.erase_after is null or d.erase_after < v_now - interval '2 hours');
    if n > 0 then
      v_lines := v_lines || jsonb_build_object('group', 'checks', 'key', 'deletions_stuck', 'count', n, 'oldest_at', v_oldest,
                                               'href', '/people/deletions?view=late');
    end if;
    -- Catalogue pages Cloudflare has not forgotten after the speed settings' minutes (only once a token was
    -- seen, as the purge alert: without one the pages expire after 5 minutes by themselves).
    select count(*), min(c.queued_at) into n, v_oldest
      from public.catalog_purges c cross join public.speed_settings s cross join public.catalog_purge_state st
     where c.status = 'waiting' and c.queued_at < v_now - make_interval(mins => s.purge_alert_minutes) and st.token_seen_at is not null;
    if n > 0 then
      v_lines := v_lines || jsonb_build_object('group', 'checks', 'key', 'purges_stuck', 'count', n, 'oldest_at', v_oldest,
                                               'href', '/reports/speed#purge');
    end if;
    -- aiwait build (0196, point 149): AI suggestions waiting for a staff decision (Console > AI > Waiting for you).
    select count(*), min(w.created_at) into n, v_oldest from core.ai_waiting_rows() w;
    if n > 0 then
      v_lines := v_lines || jsonb_build_object('group', 'checks', 'key', 'ai_waiting', 'count', n, 'oldest_at', v_oldest,
                                               'href', '/ai/waiting');
    end if;
  end if;

  return v_lines;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 7. Who may call what (as 0062: nothing without a login; the cores for the database's own functions only)
-- ---------------------------------------------------------------------------------------------
revoke execute on function core.ai_expire_days(), core.ai_waiting_page(public.ai_recommendations), core.ai_waiting_about(public.ai_recommendations),
  core.ai_waiting_rows(), core.expire_ai_suggestions()
  from public, anon, authenticated, service_role;
revoke execute on function public.admin_ai_waiting(), public.admin_set_ai_waiting_settings(integer), public.admin_ai_scorecard(integer)
  from public, anon, service_role;
grant execute on function public.admin_ai_waiting(), public.admin_set_ai_waiting_settings(integer), public.admin_ai_scorecard(integer)
  to authenticated;
