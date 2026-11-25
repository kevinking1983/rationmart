-- 0101: Console loose ends (decided 25 Nov 2026, loose ends 3 to 6 of the second pause builds).
--
-- 1. A log of every settings change. The settings log made for "App download on the website"
--    (0095, admin_settings_log: which setting, who, before, after, when) is now written for every
--    setting the Console changes: payment options, login codes, wallet credits, cold chain (cold
--    wait), busy rule, delivery and door rules, catalogue, rider rules and pay, sizes, stock levels,
--    shelf guide, prices and staffing, order waits, alerts, support's missing-item rule, customer
--    ordering, app versions, AI features, freshness days and the Console's options. It is written
--    by a trigger on each settings table rather than inside each admin function, so a setting
--    changed by any function (Console 1, Console 2's owner functions, a direct admin write such as
--    the freshness days) is logged the same way and none can be missed. Only the values that
--    changed are kept (with the row's name for tables of many rows); the person is auth.uid()
--    (no login, such as a timed job or a migration: "System"). App download keeps logging in its
--    own function (0095), so it has no trigger. admin_settings_changes reads the log for the
--    Console: per setting (the last changes under each settings card) and as one list for admins
--    (Settings > Settings changes). Why: "who turned cash on delivery off, and when?" has an answer.
-- 2. QR-code downloads counted too. The website's QR code points to rationmart.in/get-app, which
--    counts the scan (a usage event 'app_download' with payload.from 'qr', through log_events) and
--    passes the phone on to the download link. admin_app_downloads now says phone taps, QR scans
--    and the total.
-- 3. "Turn on sounds" in the Console: the Console only (no database change).
-- 4. The control room's "Customers looked for it" also shows yesterday until noon (India time):
--    report_admin_control_room_core adds 'wanted_out_yesterday' under today's list, and both lists
--    carry their India day ('day'), so the morning restock check sees last night's demand.
--
-- Replaced here (latest definitions in brackets): admin_app_downloads (0095),
-- report_admin_control_room_core (0094).
-- New: core.log_setting_change and a trigger "log_setting_change" on admin_settings,
-- analytics_alert_settings, busy_rules, catalog_settings, delivery_rules, door_rules,
-- freshness_rules, login_code_settings, order_wait_rules, ordering_settings, payment_settings,
-- pricing_settings, rider_pay_rates, rider_rules, shelf_guide_settings, size_settings,
-- staffing_settings, stock_level_settings, store_ops_settings, support_settings,
-- wallet_credit_settings, app_status and ai_features; admin_settings_changes.
-- Tables altered: admin_settings_log (an index on at, for the one list).
-- As in 0062, nothing here runs through PUBLIC; each function is granted to who needs it.

-- ---------------------------------------------------------------------------------------------
-- 1. Every settings change logged
-- ---------------------------------------------------------------------------------------------
create index if not exists admin_settings_log_at on public.admin_settings_log (at desc, id desc);

-- Writes one log row for a change to a settings table. tg_argv[0]: the setting's name in the log;
-- tg_argv[1] (optional): the column naming the row in a table of many rows (a category, an app, an
-- AI feature), kept in before and after so the change says which. Only changed values are kept;
-- a jsonb object column (admin_settings.settings) is compared key by key inside it. Bookkeeping
-- columns (id, updated_at, updated_by) never count as a change, so a save that changes nothing
-- writes nothing. Runs with its owner's rights: nobody can write the log directly.
create or replace function core.log_setting_change()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_setting text := tg_argv[0];
  v_key text := case when tg_nargs > 1 then nullif(tg_argv[1], '') end;
  v_old jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) else '{}'::jsonb end;
  v_new jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) else '{}'::jsonb end;
  v_before jsonb := '{}'::jsonb;
  v_after jsonb := '{}'::jsonb;
  v_admin uuid;
  k text;
  sk text;
begin
  for k in select x from (select jsonb_object_keys(v_old) as x union select jsonb_object_keys(v_new)) z order by x loop
    continue when k in ('id', 'updated_at', 'updated_by') or k = v_key;
    if tg_op = 'UPDATE' and (jsonb_typeof(v_old->k) = 'object' or jsonb_typeof(v_new->k) = 'object') then
      for sk in select y from (select jsonb_object_keys(case when jsonb_typeof(v_old->k) = 'object' then v_old->k else '{}'::jsonb end) as y
                               union select jsonb_object_keys(case when jsonb_typeof(v_new->k) = 'object' then v_new->k else '{}'::jsonb end)) z2 order by y loop
        if (v_old->k->sk) is distinct from (v_new->k->sk) then
          v_before := v_before || jsonb_build_object(sk, v_old->k->sk);
          v_after := v_after || jsonb_build_object(sk, v_new->k->sk);
        end if;
      end loop;
    elsif tg_op <> 'UPDATE' or (v_old->k) is distinct from (v_new->k) then
      if tg_op <> 'INSERT' then v_before := v_before || jsonb_build_object(k, v_old->k); end if;
      if tg_op <> 'DELETE' then v_after := v_after || jsonb_build_object(k, v_new->k); end if;
    end if;
  end loop;
  if tg_op = 'UPDATE' and v_after = '{}'::jsonb then
    return null;
  end if;
  if v_key is not null then
    if tg_op <> 'INSERT' then v_before := jsonb_build_object(v_key, v_old->v_key) || v_before; end if;
    if tg_op <> 'DELETE' then v_after := jsonb_build_object(v_key, v_new->v_key) || v_after; end if;
  end if;
  -- The person logged in (a login with no profile, or none at all, counts as the system).
  select p.id into v_admin from public.profiles p where p.id = auth.uid();
  insert into public.admin_settings_log (setting, admin_id, before, after)
  values (v_setting, v_admin,
          case when tg_op = 'INSERT' then null else v_before end,
          case when tg_op = 'DELETE' then null else v_after end);
  return null;
end;
$$;
revoke execute on function core.log_setting_change() from public, anon, authenticated, service_role;

-- One trigger per settings table. Tables of one row change only by update; the freshness days are
-- rows an admin adds and removes; app versions and AI features are fixed rows (new AI features come
-- from migrations, not the Console).
do $$
declare
  t record;
begin
  for t in
    select * from (values
      ('admin_settings', 'console_options', null, 'update'),
      ('analytics_alert_settings', 'alerts', null, 'update'),
      ('busy_rules', 'busy_rule', null, 'update'),
      ('catalog_settings', 'catalogue', null, 'update'),
      ('delivery_rules', 'delivery_rules', null, 'update'),
      ('door_rules', 'door_rules', null, 'update'),
      ('freshness_rules', 'freshness_days', 'category_slug', 'insert or update or delete'),
      ('login_code_settings', 'login_codes', null, 'update'),
      ('order_wait_rules', 'order_wait', null, 'update'),
      ('ordering_settings', 'customer_ordering', null, 'update'),
      ('payment_settings', 'payment_options', null, 'update'),
      ('pricing_settings', 'pricing', null, 'update'),
      ('rider_pay_rates', 'rider_pay', null, 'update'),
      ('rider_rules', 'rider_rules', null, 'update'),
      ('shelf_guide_settings', 'shelf_guide', null, 'update'),
      ('size_settings', 'sizes', null, 'update'),
      ('staffing_settings', 'staffing', null, 'update'),
      ('stock_level_settings', 'stock_levels', null, 'update'),
      ('store_ops_settings', 'cold_chain', null, 'update'),
      ('support_settings', 'support', null, 'update'),
      ('wallet_credit_settings', 'wallet_credit', null, 'update'),
      ('app_status', 'app_versions', 'app', 'update'),
      ('ai_features', 'ai_features', 'key', 'update')
    ) as x(tbl, setting, key_col, ops)
  loop
    execute format('create trigger log_setting_change after %s on public.%I for each row execute function core.log_setting_change(%L%s)',
                   t.ops, t.tbl, t.setting, case when t.key_col is null then '' else format(', %L', t.key_col) end);
  end loop;
end $$;

-- The log for the Console (admins): newest first, optionally one setting and India days (both
-- included), 50 at a time (p_before_id: the last id of the page shown, for the next page).
create or replace function public.admin_settings_changes(p_setting text default null, p_from date default null, p_to date default null,
                                                         p_before_id bigint default null, p_limit integer default 50)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 200);
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_from is not null and p_to is not null and p_from > p_to then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', l.id, 'setting', l.setting, 'at', l.at, 'admin_name', p.full_name, 'admin_phone', p.phone,
                                        'by_system', l.admin_id is null, 'before', l.before, 'after', l.after) order by l.at desc, l.id desc)
      from (select x.* from public.admin_settings_log x
             where (p_setting is null or x.setting = p_setting)
               and (p_from is null or x.at >= p_from::timestamp at time zone 'Asia/Kolkata')
               and (p_to is null or x.at < (p_to + 1)::timestamp at time zone 'Asia/Kolkata')
               and (p_before_id is null or x.id < p_before_id)
             order by x.at desc, x.id desc
             limit v_limit) l
      left join public.profiles p on p.id = l.admin_id), '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 2. QR-code downloads counted too
-- ---------------------------------------------------------------------------------------------
-- As 0095, with the website's QR code (rationmart.in/get-app: payload.from 'qr') counted apart:
-- taps are the download button on an Android phone, scans the QR code, total both. 'clicks' stays
-- the taps (as before); visits are the visits that tapped.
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
             'clicks', (select count(*) from d where place <> 'qr'),
             'taps', (select count(*) from d where place <> 'qr'),
             'scans', (select count(*) from d where place = 'qr'),
             'total', (select count(*) from d),
             'visits', (select count(distinct session_id) from d where place <> 'qr'),
             'from_popup', (select count(*) from d where place = 'popup'),
             'from_top_bar', (select count(*) from d where place not in ('popup', 'qr')),
             'days', coalesce((select jsonb_agg(jsonb_build_object('day', x.day, 'clicks', x.taps, 'taps', x.taps, 'scans', x.scans, 'total', x.n) order by x.day)
                                 from (select day, count(*) as n, count(*) filter (where place <> 'qr') as taps, count(*) filter (where place = 'qr') as scans
                                         from d group by day) x), '[]'::jsonb)));
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 4. The control room: "Customers looked for it" yesterday too, until noon
-- ---------------------------------------------------------------------------------------------
-- As 0094, with: each row may carry its India day ('day'); today's "looked for it" list has it, and
-- until 12:00 India time a "yesterday" list (still out of stock now, looked at yesterday) follows it.
create or replace function public.report_admin_control_room_core(p_exclude uuid[] default null, p_only uuid[] default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v jsonb := '[]'::jsonb;
  r record;
  v_today date := core.ist_today();
  v_morning boolean := (now() at time zone 'Asia/Kolkata')::time < time '12:00';
begin
  for r in
    -- 10-minute orders late or close to their promise
    select 'late_orders' as kind, 'Orders late or about to be late' as title, count(*) as n,
           coalesce(jsonb_agg(jsonb_build_object('label', '#' || x.order_number || ' · ' || x.status || ' · ' || case when x.promised_at < now() then 'late by ' || ceil(extract(epoch from now() - x.promised_at) / 60) || ' min' else 'due in ' || ceil(extract(epoch from x.promised_at - now()) / 60) || ' min' end,
                                       'href', '/orders/' || x.id) order by x.promised_at) filter (where x.rn <= 5), '[]') as ex,
           null::date as day
      from (select o.*, row_number() over (order by o.promised_at) as rn from public.orders o
             where o.status in ('placed', 'accepted', 'packing', 'ready', 'picked_up', 'out_for_delivery') and o.promised_at is not null
               and o.promised_at < now() + interval '3 minutes' and o.channel = 'ten_min'
               and public.report_order_passes(o.id, p_exclude, p_only)) x
    union all
    select 'b2b_waiting', 'B2B orders waiting for the shop', count(*),
           coalesce(jsonb_agg(jsonb_build_object('label', '#' || x.order_number || ' · answer by ' || to_char(x.respond_by at time zone 'Asia/Kolkata', 'HH24:MI'), 'href', '/orders/' || x.id) order by x.respond_by) filter (where x.rn <= 5), '[]'),
           null
      from (select o.*, row_number() over (order by o.respond_by) as rn from public.orders o
             where o.status = 'awaiting_confirmation' and o.respond_by < now() + interval '30 minutes'
               and public.report_order_passes(o.id, p_exclude, p_only)) x
    union all
    select 'no_riders', 'Open 10-minute orders but no rider online', count(*),
           coalesce(jsonb_agg(jsonb_build_object('label', s.name || ' · ' || s.open_orders || ' open order(s)', 'href', '/orders')) filter (where true), '[]'),
           null
      from (select st.name, (select count(*) from public.orders o where o.store_id = st.id and o.status in ('placed', 'accepted', 'packing', 'ready') and o.rider_id is null
                                and public.report_order_passes(o.id, p_exclude, p_only)) as open_orders
              from public.stores st where st.kind = 'dark_store' and st.is_open) s
     where s.open_orders > 0 and not exists (select 1 from public.rider_locations rl where rl.is_online and rl.updated_at > now() - interval '10 minutes')
    union all
    -- Out of stock now and looked at today (from midnight India time); until noon also yesterday.
    select w.kind, w.title, count(x.name),
           coalesce(jsonb_agg(jsonb_build_object('label', x.name || ' · ' || x.store || ' · ' || x.views || ' view(s)', 'href', '/reports/unmet-demand') order by x.views desc) filter (where x.rn <= 5), '[]'),
           w.day
      from (values ('wanted_out', 'Out of stock and customers looked for it today', v_today),
                   ('wanted_out_yesterday', 'Out of stock and customers looked for it yesterday', v_today - 1)) w(kind, title, day)
      left join lateral (
        select p.name, st.name as store, count(*) as views, row_number() over (order by count(*) desc) as rn
          from public.analytics_events e join public.products p on p.id = e.product_id join public.stores st on st.id = e.store_id
          join public.inventory i on i.store_id = e.store_id and i.product_id = e.product_id
         where e.event = 'product_view' and e.created_at >= core.ist_day_start(w.day) and e.created_at < core.ist_day_start(w.day + 1)
           and i.quantity - i.reserved <= 0
           and p_only is null  -- not about orders: none with p_only (so too expiring batches and purchase orders)
         group by p.name, st.name) x on true
     where w.kind = 'wanted_out' or v_morning
     group by w.kind, w.title, w.day
    union all
    select 'expiring', 'Batches expiring within 2 days', count(*),
           coalesce(jsonb_agg(jsonb_build_object('label', p.name || ' · ' || b.quantity_left || ' left · ' || to_char(b.expiry_date, 'DD Mon'), 'href', '/stock/batches') order by b.expiry_date) filter (where true), '[]'),
           null
      from public.stock_batches b join public.products p on p.id = b.product_id
     where b.status = 'active' and b.quantity_left > 0 and b.expiry_date <= core.ist_today() + 2 and p_only is null
    union all
    select 'cant_find', 'Items pickers could not find', count(distinct (f.store_id, f.product_id)),
           coalesce(jsonb_agg(distinct jsonb_build_object('label', p.name, 'href', '/stock/checks')) filter (where true), '[]'),
           null
      from public.pick_failures f join public.products p on p.id = f.product_id
     where f.resolved_at is null and public.report_order_passes(f.order_id, p_exclude, p_only)
    union all
    select 'po_overdue', 'Purchase orders overdue', count(*),
           coalesce(jsonb_agg(jsonb_build_object('label', po.po_number || ' · ' || s.name || ' · expected ' || to_char(po.expected_at, 'DD Mon'), 'href', '/buying/orders') order by po.expected_at) filter (where true), '[]'),
           null
      from public.purchase_orders po join public.suppliers s on s.id = po.supplier_id
     where po.status in ('sent', 'partly_received') and po.expected_at < core.ist_today() and p_only is null
    union all
    select 'approvals', 'Waiting for an admin''s approval',
           (select count(*) from public.support_approvals a
             where a.status = 'pending'
               and public.report_order_passes((select t.order_id from public.support_tickets t where t.id = a.ticket_id), p_exclude, p_only)),
           jsonb_build_array(jsonb_build_object('label', 'Refunds, failed deliveries, missing items, stock left', 'href', '/support/approvals')),
           null
    union all
    select 'tickets_overdue', 'Support tickets past their first-response time', count(*),
           coalesce(jsonb_agg(jsonb_build_object('label', t.ticket_number, 'href', '/support/' || t.id) order by t.first_response_due) filter (where true), '[]'),
           null
      from public.support_tickets t
     where t.status = 'new' and t.first_response_at is null and t.first_response_due < now()
       and public.report_order_passes(t.order_id, p_exclude, p_only)
    union all
    select 'unpaid', 'Orders waiting for online payment over 15 minutes', count(*),
           coalesce(jsonb_agg(jsonb_build_object('label', '#' || o.order_number, 'href', '/orders/' || o.id)) filter (where true), '[]'),
           null
      from public.orders o
     where o.status = 'pending_payment' and o.created_at < now() - interval '15 minutes'
       and public.report_order_passes(o.id, p_exclude, p_only)
  loop
    if r.n > 0 then
      v := v || (jsonb_build_object('kind', r.kind, 'title', r.title, 'count', r.n,
                                    'examples', (select coalesce(jsonb_agg(e), '[]'::jsonb) from (select e from jsonb_array_elements(r.ex) e limit 5) z))
                 || case when r.day is not null then jsonb_build_object('day', r.day) else '{}'::jsonb end);
    end if;
  end loop;

  -- Orders sent with less freshness than promised (last 24 hours).
  select count(*) as n,
         coalesce(jsonb_agg(jsonb_build_object('label', coalesce('#' || f.reference || ' · ', '') || p.name || ' · expires ' || to_char(f.expiry_date, 'DD Mon')
                                                 || ' (promise ' || f.promised_days || ' d)',
                                               'href', coalesce('/orders/' || o.id, '/stock/batches')) order by f.created_at desc) filter (where f.rn <= 5), '[]') as ex
    into r
    from (select fb.*, row_number() over (order by fb.created_at desc) as rn from public.freshness_breaches fb
           where fb.created_at > now() - interval '24 hours'
             and public.report_order_passes((select x.id from public.orders x where x.order_number = fb.reference), p_exclude, p_only)) f
    join public.products p on p.id = f.product_id
    left join public.orders o on o.order_number = f.reference;
  if r.n > 0 then
    v := v || jsonb_build_array(jsonb_build_object('kind', 'freshness', 'title', 'Sent with less freshness than promised', 'count', r.n, 'examples', r.ex));
  end if;
  return jsonb_build_object('at', now(), 'items', v);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------------------------
revoke execute on function
  public.admin_settings_changes(text, date, date, bigint, integer),
  public.admin_app_downloads(date, date)
  from public, anon, service_role;
grant execute on function
  public.admin_settings_changes(text, date, date, bigint, integer),
  public.admin_app_downloads(date, date)
  to authenticated;
