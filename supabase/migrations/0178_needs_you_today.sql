-- 0178: "Needs you today" grouped, and the "Built, waiting for you" card (build "needs", pause of 5 Dec 2026
-- evening; next-level review points 211 and 209). Plain figures from the database; nothing here is AI and nothing
-- here changes anything: each line only shows, and a person does each one on its own page.
--
-- 1. Point 211, "Needs you today" (the morning page, Console 1 = Console 2): everything waiting for a person,
--    grouped by kind of work, the most urgent group first (the owner's order: Money, Orders and delivery, Stock,
--    Customers, Stores, Checks), a group only when it has something, a line only when its count is above 0. Each
--    line: its key (the Console words it), the count, when the oldest started waiting, and the link straight to
--    that list already filtered to these items. core.needs_you_today(store) builds it; public.admin_needs_you_today
--    (admins) is what the page calls. A store's page shows only the lines that belong to a store (the checks and
--    a rider's cash belong to none). It is today's work, not a figure, so Console 2's real-figures lists do not
--    change it (as the old five kinds of report_morning_core, which stay there for older pages).
--      Money      refunds that failed (0161); customers' dues not paid (0073); B2B prices held by the 30% check
--                 (0174); cash handovers not confirmed in time, and cash above the limit or the store's alert
--                 amount (0171: the same conditions as the cash alerts, core.cash_alerts_wanted).
--      Orders     refund and missing-item claims waiting for approval; failed deliveries waiting for approval;
--                 B2B orders the shop has not confirmed, their answer due within 30 minutes or late (as the
--                 control room's "B2B orders waiting for the shop").
--      Stock      low stock (open alerts); supplier orders due and not received; transfers not received yet and
--                 transfer gaps to settle (0172); items found out of stock while packing, to recount (0176).
--      Customers  support tickets past their first-reply time.
--      Stores     stores paused (busy or no riders).
--      Checks     Pricing and margins values still "to review" (0141); account deletions past their date or
--                 waiting for an admin (0112); catalogue page refreshes stuck at Cloudflare (0152, as its alert).
-- 2. Point 209, "Built, waiting for you" (the Console home page, owner and admins): every switch still Off for a
--    ready feature, the AI features still Off, every timed job that should run but does not (missing, paused or
--    its last run failed). The list of switches is kept in one place, core.setup_switches(): every switch of a
--    settings table is in it, as a feature (with what it does and where it is turned on) or marked not a feature,
--    and supabase/tests/needs.sql fails when a new switch is missing from it. The timed jobs are listed in
--    core.setup_jobs() (scripts/setup-waiting.test.mjs checks every job the migrations schedule is in it). The
--    server's keys (Present or Missing, never a value) and the Edge Functions not deployed come from the Edge
--    Function setup-status, which only the server can tell.
--
-- New: core.needs_you_today, public.admin_needs_you_today, core.setup_switches, core.setup_jobs,
-- public.admin_setup_waiting. Nothing existing is replaced or altered. As in 0062, nothing here runs without a login.

-- ---------------------------------------------------------------------------------------------
-- 1. Needs you today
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
  end if;

  return v_lines;
end;
$$;

-- Console > Morning page, "Needs you today" (admins; Console 2 the same). p_store_id: one store's page.
create or replace function public.admin_needs_you_today(p_store_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return jsonb_build_object('at', now(), 'store_id', p_store_id, 'lines', core.needs_you_today(p_store_id));
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 2. Built, waiting for you
-- ---------------------------------------------------------------------------------------------
-- Every switch of a settings table (a true/false column of a table whose changes go to the settings log, or
-- whose name ends in _settings or _rules), in one place. feature: a ready feature that is Off until a person
-- switches it on (the card lists it while Off), with what it does and where it is turned on; not a feature: a
-- choice within a feature (the card never lists it), with why. supabase/tests/needs.sql fails when a switch is
-- missing here, so a new switch is never forgotten.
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
      ('support_settings', 'approve_full_order', false, 'Approval for a whole order''s refund', 'A rule within support limits.', null)
    ) as x (table_name, column_name, feature, label, does, href);
$$;

-- The timed jobs that should run (pg_cron). Every job a migration schedules is here
-- (scripts/setup-waiting.test.mjs). The runner schedules them all at every start (scripts/system/stack.mjs).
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

-- Console > Dashboard, "Built, waiting for you" (admins; Console 2 the same): the switches still Off, the AI
-- features still Off and the timed jobs that should run but do not. Only reads.
create or replace function public.admin_setup_waiting()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  s record;
  v_on boolean;
  v_switches jsonb := '[]'::jsonb;
  v_cron boolean := to_regclass('cron.job') is not null;
  v_jobs jsonb := '[]'::jsonb;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  for s in select * from core.setup_switches() x where x.feature order by x.key loop
    -- The names come from the list above, never from the caller. A table without its row counts as Off.
    if to_regclass('public.' || quote_ident(s.table_name)) is null then
      continue;
    end if;
    execute format('select bool_or(%I) from public.%I', s.column_name, s.table_name) into v_on;
    if not coalesce(v_on, false) then
      v_switches := v_switches || jsonb_build_object('key', s.key, 'label', s.label, 'does', s.does, 'href', s.href);
    end if;
  end loop;
  if v_cron then
    execute $q$
      select coalesce(jsonb_agg(jsonb_build_object('name', j.jobname, 'label', j.label, 'does', j.does, 'state', x.state, 'since', x.since)
                                order by j.jobname), '[]'::jsonb)
        from core.setup_jobs() j
        cross join lateral (
          select case when c.jobid is null then 'missing' when not c.active then 'paused' when r.status = 'failed' then 'failing' end as state,
                 r.start_time as since
            from (select 1) one
            left join cron.job c on c.jobname = j.jobname
            left join lateral (select d.status, d.start_time from cron.job_run_details d where d.jobid = c.jobid
                                order by d.start_time desc limit 1) r on true) x
       where x.state is not null
    $q$ into v_jobs;
  end if;
  return jsonb_build_object(
    'at', now(),
    'switches', v_switches,
    'ai_off', coalesce((select jsonb_agg(jsonb_build_object('key', f.key, 'name', f.name) order by f.name)
                          from public.ai_features f where f.mode = 'off'), '[]'::jsonb),
    'cron', v_cron,
    'jobs', v_jobs);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 3. Who may call what (as in 0062: nothing without a login; each function checks the caller itself)
-- ---------------------------------------------------------------------------------------------
revoke execute on function core.needs_you_today(uuid), core.setup_switches(), core.setup_jobs() from public, anon, authenticated, service_role;
revoke execute on function public.admin_needs_you_today(uuid), public.admin_setup_waiting() from public, anon, service_role;
grant execute on function public.admin_needs_you_today(uuid), public.admin_setup_waiting() to authenticated;
