-- 0112: what the app reviewers need (decided 26 Nov 2026): deleting an account, and reporting an AI answer.
--
-- 1. Delete my account (Google Play and the App Store require it in the app, and Play also wants a web
--    page that works without the app: rationmart.in/account/delete, after logging in with the phone).
--    A customer asks from the app's or the website's Account; nothing is erased at once:
--    * the account waits account_deletion_settings.grace_days (7; Console > People > Account
--      deletions), and logging in again shows "Keep my account" until then;
--    * then the timed job erases it, once the customer has no open order and no unfinished refund
--      (an open order finishes first);
--    * erased: name, phone, email, saved addresses, the cart, what RATION remembers (preferences,
--      pairings, stock alerts, the monthly plan, shopping history), reviews, push tokens, waitlists,
--      photo orders that never became orders, the text of AI requests, the customer's own messages in
--      help requests, the street address on past orders (area and pincode kept; the delivery point is
--      kept only on orders a rider was paid for by distance) and the login itself (phone, identities,
--      sessions), so the same phone number starts a new, empty account;
--    * kept, as the privacy policy says: orders and bills, payments and refunds, the wallet balance and
--      every wallet entry, dues, coupons, ratings (without notes), B2B business details (GSTIN, for the
--      invoices), help requests (staff notes; the customer's words removed) and a one-way code of the
--      phone (for dues and the cash-on-delivery rule), all under "Deleted customer".
--    Delivery partners (employees) ask in the delivery app; an admin closes their account in the
--    Console once their last pay is settled (pay, tab, cash and attendance records are kept).
--    Staff, shop and owner accounts cannot delete themselves here: an admin closes them.
--    Support can file a request for a customer who asked by phone or e-mail (source "support").
--    Every request, cancel and erase is logged under the person who did it (account_deletions).
-- 2. Report an AI answer (Google Play's AI-generated content rule): every AI answer the customer sees
--    (the shopping assistant, AI search and photo search, Shopping list to cart) has a Report button.
--    A report keeps what was asked, the answer, the reason and the suggestion it is about; phone numbers
--    and e-mail addresses are removed before it is saved. Admins see them in Console > AI features >
--    AI reports and mark each reviewed or dismissed (logged under the admin).
--
-- Tables: account_deletion_settings (with the settings log trigger, "account_deletion"),
-- account_deletions, ai_reports.
-- Functions (new): my_account_deletion, request_account_deletion, cancel_account_deletion,
-- admin_account_deletions, admin_request_account_deletion, admin_cancel_account_deletion,
-- admin_erase_account_now, admin_update_account_deletion_settings, core.account_erase,
-- core.account_open_work, run_account_deletions, schedule_account_deletion_job, core.ai_report_scrub,
-- report_ai_answer, admin_ai_reports, admin_handle_ai_report.
-- Trigger replaced: orders_rider_tab_update (0060) now fires only when what a rider's pay is worked
-- out from changes (rider, status, delivery time, tip, store, delivery point), not for every change to
-- the address snapshot: erasing a street address must never touch a rider's earned line.
-- As in 0062, nothing here runs through PUBLIC or without a login.

-- ---------------------------------------------------------------------------------------------
-- 1. Account deletion
-- ---------------------------------------------------------------------------------------------
create table public.account_deletion_settings (
  id boolean primary key default true check (id),
  -- Days between the request and the erase, to change one's mind (the customer can press Keep my account).
  grace_days integer not null default 7 check (grace_days between 1 and 30),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.account_deletion_settings (id) values (true) on conflict do nothing;
alter table public.account_deletion_settings enable row level security;
create policy "account_deletion_settings admin read" on public.account_deletion_settings for select using (public.is_admin());
revoke all on table public.account_deletion_settings from public, anon, authenticated;
grant select on table public.account_deletion_settings to service_role;
create trigger log_setting_change after update on public.account_deletion_settings
  for each row execute function core.log_setting_change('account_deletion');

create table public.account_deletions (
  id uuid primary key default gen_random_uuid(),
  -- The profile is never deleted (orders and the wallet point to it); it is emptied instead.
  user_id uuid not null references public.profiles (id),
  kind text not null check (kind in ('customer', 'rider')),
  source text not null check (source in ('app', 'website', 'rider_app', 'support')),
  reason text check (char_length(reason) <= 500),
  status text not null default 'waiting' check (status in ('waiting', 'cancelled', 'done')),
  requested_at timestamptz not null default now(),
  -- The person themselves, or the admin who filed it for them (source support).
  requested_by uuid references public.profiles (id) on delete set null,
  -- Customers: requested_at + the grace days. Delivery partners: null (an admin erases).
  erase_after timestamptz,
  -- Why the timed job has not erased it yet ("open_orders", "refunds").
  waiting_for text,
  cancelled_at timestamptz,
  cancelled_by uuid references public.profiles (id) on delete set null,
  done_at timestamptz,
  -- Null: the timed job.
  done_by uuid references public.profiles (id) on delete set null,
  -- A one-way code (SHA-256) of the phone number, kept for dues and the cash-on-delivery rule.
  phone_hash text,
  -- What was erased and what was kept (counts), for the Console.
  summary jsonb
);
create unique index account_deletions_one_waiting on public.account_deletions (user_id) where status = 'waiting';
create index account_deletions_status_at on public.account_deletions (status, requested_at desc);
alter table public.account_deletions enable row level security;
create policy "account_deletions admin read" on public.account_deletions for select using (public.is_admin());
revoke all on table public.account_deletions from public, anon, authenticated;
grant select on table public.account_deletions to service_role;
comment on table public.account_deletions is 'Account deletion requests (0112): waiting through the grace days, then erased by run_account_deletions (customers) or by an admin (delivery partners).';

-- Orders and refunds the account still has under way: the erase waits for them.
create or replace function core.account_open_work(p_user uuid)
returns text language sql stable security definer set search_path = public as $$
  select case
    when exists (select 1 from public.orders o
                  where (o.user_id = p_user or o.rider_id = p_user)
                    and o.status in ('pending_payment', 'awaiting_confirmation', 'awaiting_customer', 'placed', 'accepted',
                                     'packing', 'ready', 'picked_up', 'out_for_delivery')) then 'open_orders'
    when exists (select 1 from public.refunds r join public.payments p on p.id = r.payment_id join public.orders o on o.id = p.order_id
                  where o.user_id = p_user and r.status in ('pending', 'processing', 'submitted')) then 'refunds'
  end;
$$;
revoke execute on function core.account_open_work(uuid) from public, anon, authenticated, service_role;

-- Who may delete their own account here: customers (B2B shops' buyers too) and delivery partners.
-- Anyone who works in the Console (staff, support, shops, the owner) is closed by an admin.
create or replace function core.account_kind(p_user uuid)
returns text language sql stable security definer set search_path = public as $$
  select case
    when exists (select 1 from public.owners where user_id = p_user)
      or exists (select 1 from public.store_members where user_id = p_user)
      or exists (select 1 from public.support_agents where user_id = p_user) then null
    when p.role = 'customer' then 'customer'
    when p.role = 'rider' then 'rider'
  end
  from public.profiles p where p.id = p_user;
$$;
revoke execute on function core.account_kind(uuid) from public, anon, authenticated, service_role;

-- Empties an account. Returns what was erased and kept. Callers check who asks and that nothing is
-- open (core.account_open_work). The profile row stays (orders, bills and the wallet point to it).
create or replace function core.account_erase(p_user uuid, p_by uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_profile public.profiles%rowtype;
  v_kind text;
  v_erased jsonb := '{}'::jsonb;
  v_kept jsonb;
  v_n integer;
  v_auth boolean := true;
  v_set text;
  r record;
  -- Kept: money, orders, the B2B buyer's tax details, ratings, staff tables, and tables handled below.
  v_keep text[] := array['profiles', 'customer_dues', 'business_profiles', 'coupons', 'order_ratings', 'delivery_ratings',
                         'owners', 'store_members', 'support_agents', 'admin_auto_work', 'two_step_resets', 'photo_requests'];
begin
  select * into v_profile from public.profiles where id = p_user for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  v_kind := coalesce(core.account_kind(p_user), 'customer');

  if v_kind = 'customer' then
    -- Photo orders that never became an order go; those that did keep their photos with the bill.
    delete from public.photo_requests pr where pr.user_id = p_user and not exists (select 1 from public.orders o where o.photo_request_id = pr.id);
    get diagnostics v_n = row_count;
    if v_n > 0 then v_erased := v_erased || jsonb_build_object('photo_requests', v_n); end if;
    update public.photo_requests set note = null where user_id = p_user and note is not null;
    -- Shopping history (views, searches, cart changes).
    delete from public.analytics_events where user_id = p_user;
    get diagnostics v_n = row_count;
    if v_n > 0 then v_erased := v_erased || jsonb_build_object('analytics_events', v_n); end if;
    -- Everything else that belongs only to the person (it would go with the profile): addresses, cart,
    -- preferences, pairings, stock alerts, plans, reviews, push tokens, waitlists, sign-ups, and tables
    -- added later that point to the person the same way.
    for r in
      select c.conrelid::regclass::text as tbl, a.attname::text as col
        from pg_constraint c
        join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
       where c.contype = 'f' and c.confdeltype = 'c' and array_length(c.conkey, 1) = 1
         and c.confrelid in ('public.profiles'::regclass, 'auth.users'::regclass)
         and a.attname = 'user_id'
         and c.conrelid::regclass::text <> all (v_keep)
       order by 1
    loop
      execute format('delete from %s where %I = $1', r.tbl, r.col) using p_user;
      get diagnostics v_n = row_count;
      if v_n > 0 then v_erased := v_erased || jsonb_build_object(r.tbl, v_n); end if;
    end loop;
    -- Past orders: the street address goes, the area and pincode stay. The delivery point stays only
    -- where a rider was paid by the distance to it. A B2B order's buyer details stay (the invoice).
    update public.orders o
       set address_snapshot = jsonb_strip_nulls(jsonb_build_object(
             'label', o.address_snapshot->'label', 'area', o.address_snapshot->'area', 'city', o.address_snapshot->'city',
             'state', o.address_snapshot->'state', 'pincode', o.address_snapshot->'pincode', 'erased', true)
             || case when o.rider_id is not null
                       or exists (select 1 from public.rider_tab_lines l where l.order_id = o.id)
                       or exists (select 1 from public.failed_deliveries f where f.order_id = o.id)
                     then jsonb_strip_nulls(jsonb_build_object('lat', o.address_snapshot->'lat', 'lng', o.address_snapshot->'lng'))
                     else '{}'::jsonb end),
           customer_note = null
     where o.user_id = p_user and o.business_snapshot is null and o.address_snapshot is not null
       and not (o.address_snapshot ? 'erased');
    get diagnostics v_n = row_count;
    if v_n > 0 then v_erased := v_erased || jsonb_build_object('order_addresses', v_n); end if;
    update public.orders set customer_note = null where user_id = p_user and customer_note is not null;
    update public.order_ratings set note = null where user_id = p_user and note is not null;
    -- Help requests stay (refund approvals hang on them); the customer's own words go.
    update public.support_messages set body = '(Removed when the account was deleted)', attachments = '{}'
     where author_id = p_user and body is distinct from '(Removed when the account was deleted)';
    get diagnostics v_n = row_count;
    if v_n > 0 then v_erased := v_erased || jsonb_build_object('support_messages', v_n); end if;
  else
    -- A delivery partner: offline at once, live position and phones gone; pay records stay.
    delete from public.rider_locations where rider_id = p_user;
    delete from public.push_tokens where user_id = p_user;
    update public.rider_offers set status = 'cancelled', closed_at = now() where rider_id = p_user and status = 'offered';
  end if;

  -- What was asked of the AI (the text); the counts stay for the AI scorecard.
  update public.ai_recommendations
     set input_summary = null, output = null, final_output = null, text_deleted_at = coalesce(text_deleted_at, now())
   where requested_by = p_user and (input_summary is not null or output is not null or final_output is not null);
  get diagnostics v_n = row_count;
  if v_n > 0 then v_erased := v_erased || jsonb_build_object('ai_texts', v_n); end if;

  update public.profiles
     set full_name = case when v_kind = 'rider' then 'Deleted delivery partner' else 'Deleted customer' end,
         phone = null, email = null, avatar_url = null, referral_code = null
   where id = p_user;

  -- The login: no phone, no e-mail, no way back in. Columns and tables are checked first (the test
  -- database has a small copy of auth.users). Without the rights, the rest still counts and the
  -- Console shows that the login needs removing by hand.
  begin
    select string_agg(format('%I = %s', c.column_name, case c.column_name when 'raw_user_meta_data' then '''{}''::jsonb'
                                                                          when 'phone_change' then ''''''
                                                                          when 'email_change' then ''''''
                                                                          else 'null' end), ', ')
      into v_set
      from information_schema.columns c
     where c.table_schema = 'auth' and c.table_name = 'users'
       and c.column_name in ('phone', 'email', 'phone_change', 'email_change', 'raw_user_meta_data');
    if v_set is not null then
      execute format('update auth.users set %s where id = $1', v_set) using p_user;
    end if;
    if to_regclass('auth.identities') is not null then execute 'delete from auth.identities where user_id = $1' using p_user; end if;
    if to_regclass('auth.sessions') is not null then execute 'delete from auth.sessions where user_id = $1' using p_user; end if;
    if to_regclass('auth.refresh_tokens') is not null then execute 'delete from auth.refresh_tokens where user_id::text = $1::text' using p_user; end if;
    if to_regclass('auth.mfa_factors') is not null then execute 'delete from auth.mfa_factors where user_id = $1' using p_user; end if;
  exception when insufficient_privilege then
    v_auth := false;
  end;

  v_kept := jsonb_strip_nulls(jsonb_build_object(
    'orders', (select count(*) from public.orders where user_id = p_user or rider_id = p_user),
    'wallet_balance', v_profile.wallet_balance,
    'wallet_entries', (select count(*) from public.wallet_transactions where user_id = p_user),
    'dues', (select count(*) from public.customer_dues where user_id = p_user),
    'help_requests', (select count(*) from public.support_tickets where user_id = p_user),
    'business_details', (select count(*) from public.business_profiles where user_id = p_user)));
  return jsonb_build_object('kind', v_kind, 'erased', v_erased, 'kept', v_kept, 'login_removed', v_auth, 'by', p_by);
end;
$$;
revoke execute on function core.account_erase(uuid, uuid) from public, anon, authenticated, service_role;

-- The SHA-256 of the phone number's digits.
create or replace function core.phone_one_way(p_phone text)
returns text language sql immutable set search_path = public as $$
  select case when nullif(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), '') is null then null
              else encode(sha256(convert_to(regexp_replace(p_phone, '\D', '', 'g'), 'UTF8')), 'hex') end;
$$;
revoke execute on function core.phone_one_way(text) from public, anon, authenticated, service_role;

-- Runs one erase and closes the request; returns the summary, or null while something is open.
create or replace function core.account_deletion_run(p_id uuid, p_by uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  d public.account_deletions%rowtype;
  v_open text;
  v_summary jsonb;
begin
  select * into d from public.account_deletions where id = p_id for update;
  if not found or d.status <> 'waiting' then
    return null;
  end if;
  v_open := core.account_open_work(d.user_id);
  if v_open is not null then
    update public.account_deletions set waiting_for = v_open where id = p_id and waiting_for is distinct from v_open;
    return null;
  end if;
  update public.account_deletions set phone_hash = coalesce(phone_hash, core.phone_one_way((select phone from public.profiles where id = d.user_id)))
   where id = p_id;
  v_summary := core.account_erase(d.user_id, p_by);
  update public.account_deletions set status = 'done', done_at = now(), done_by = p_by, waiting_for = null, summary = v_summary where id = p_id;
  return v_summary;
end;
$$;
revoke execute on function core.account_deletion_run(uuid, uuid) from public, anon, authenticated, service_role;

-- What the account screen shows: whether a deletion is waiting, its date, and what is kept.
create or replace function public.my_account_deletion()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  d public.account_deletions%rowtype;
  v_kind text;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  v_kind := core.account_kind(v_uid);
  select * into d from public.account_deletions where user_id = v_uid and status = 'waiting';
  return jsonb_build_object(
    'can_delete', v_kind is not null,
    'kind', v_kind,
    'grace_days', (select grace_days from public.account_deletion_settings),
    -- The date shown before confirming: when an account asked for now would be deleted (customers).
    'erase_if_asked_now', case when v_kind = 'customer' then now() + make_interval(days => (select grace_days from public.account_deletion_settings)) end,
    'waiting', d.id is not null,
    'requested_at', d.requested_at,
    'erase_after', d.erase_after,
    'waiting_for', coalesce(d.waiting_for, core.account_open_work(v_uid)),
    'wallet_balance', (select wallet_balance from public.profiles where id = v_uid),
    'dues', coalesce((select sum(owed) from public.customer_dues where user_id = v_uid and status = 'open'), 0));
end;
$$;

-- The person asks to delete their own account (app, website or the delivery app). Asking again
-- while one waits changes nothing.
create or replace function public.request_account_deletion(p_reason text default null, p_source text default 'app')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_kind text;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  if coalesce(p_source, '') not in ('app', 'website', 'rider_app') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  v_kind := core.account_kind(v_uid);
  if v_kind is null then
    raise exception 'STAFF_ACCOUNT' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.account_deletions where user_id = v_uid and status = 'waiting') then
    insert into public.account_deletions (user_id, kind, source, reason, requested_by, erase_after)
    values (v_uid, v_kind, p_source, left(nullif(trim(p_reason), ''), 500), v_uid,
            case when v_kind = 'customer' then now() + make_interval(days => (select grace_days from public.account_deletion_settings)) end);
  end if;
  return public.my_account_deletion();
end;
$$;

-- "Keep my account": the person stops their own waiting request.
create or replace function public.cancel_account_deletion()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  update public.account_deletions set status = 'cancelled', cancelled_at = now(), cancelled_by = v_uid
   where user_id = v_uid and status = 'waiting';
  return public.my_account_deletion();
end;
$$;

-- The timed job (hourly): customers whose grace days are over and who have nothing open.
create or replace function public.run_account_deletions()
returns integer language plpgsql security definer set search_path = public as $$
declare
  r record;
  n integer := 0;
begin
  for r in select id from public.account_deletions where status = 'waiting' and kind = 'customer' and erase_after <= now() order by erase_after loop
    if core.account_deletion_run(r.id, null) is not null then
      n := n + 1;
    end if;
  end loop;
  return n;
end;
$$;
revoke execute on function public.run_account_deletions() from public, anon, authenticated;

-- For projects where pg_cron is enabled after the migrations ran (the runner calls it at every start).
create or replace function public.schedule_account_deletion_job()
returns text language plpgsql security definer set search_path = public as $$
begin
  if to_regnamespace('cron') is null then
    return 'pg_cron is not enabled: enable it under Database, Extensions, then run this again';
  end if;
  perform cron.schedule('ration-account-deletions', '23 * * * *', 'select public.run_account_deletions()');
  return 'scheduled';
end;
$$;
revoke execute on function public.schedule_account_deletion_job() from public, anon, authenticated;
do $$
begin
  if to_regnamespace('cron') is not null then
    perform cron.schedule('ration-account-deletions', '23 * * * *', 'select public.run_account_deletions()');
  end if;
end $$;

-- Admins: the requests (newest first), with the setting.
create or replace function public.admin_account_deletions(p_status text default null, p_limit integer default 100)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'grace_days', (select grace_days from public.account_deletion_settings),
    'counts', jsonb_build_object(
      'waiting', (select count(*) from public.account_deletions where status = 'waiting'),
      'done', (select count(*) from public.account_deletions where status = 'done'),
      'cancelled', (select count(*) from public.account_deletions where status = 'cancelled')),
    'requests', coalesce((
      select jsonb_agg(x order by x.requested_at desc)
        from (select d.id, d.user_id, d.kind, d.source, d.reason, d.status, d.requested_at, d.erase_after, d.done_at, d.cancelled_at,
                     d.summary, p.full_name as name, p.phone,
                     coalesce(case when d.status = 'waiting' then core.account_open_work(d.user_id) end, d.waiting_for) as waiting_for,
                     rb.full_name as requested_by_name, (d.requested_by is distinct from d.user_id) as filed_by_staff,
                     cb.full_name as cancelled_by_name, db.full_name as done_by_name
                from public.account_deletions d
                join public.profiles p on p.id = d.user_id
                left join public.profiles rb on rb.id = d.requested_by
                left join public.profiles cb on cb.id = d.cancelled_by
                left join public.profiles db on db.id = d.done_by
               where p_status is null or d.status = p_status
               order by d.requested_at desc
               limit least(greatest(coalesce(p_limit, 100), 1), 500)) x), '[]'::jsonb));
end;
$$;

-- Support files a request for a customer or delivery partner who asked by phone or e-mail (after
-- checking it is them). Customers get the same grace days.
create or replace function public.admin_request_account_deletion(p_phone text, p_reason text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_digits text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_user uuid;
  v_kind text;
  v_id uuid;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if length(v_digits) = 10 then v_digits := '91' || v_digits; end if;
  select id into v_user from public.profiles where phone = v_digits;
  if v_user is null then
    raise exception 'USER_NOT_FOUND' using errcode = 'P0001';
  end if;
  v_kind := core.account_kind(v_user);
  if v_kind is null then
    raise exception 'STAFF_ACCOUNT' using errcode = 'P0001';
  end if;
  select id into v_id from public.account_deletions where user_id = v_user and status = 'waiting';
  if v_id is null then
    insert into public.account_deletions (user_id, kind, source, reason, requested_by, erase_after)
    values (v_user, v_kind, 'support', left(nullif(trim(p_reason), ''), 500), auth.uid(),
            case when v_kind = 'customer' then now() + make_interval(days => (select grace_days from public.account_deletion_settings)) end)
    returning id into v_id;
  end if;
  return v_id;
end;
$$;

create or replace function public.admin_cancel_account_deletion(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  update public.account_deletions set status = 'cancelled', cancelled_at = now(), cancelled_by = auth.uid()
   where id = p_id and status = 'waiting';
  if not found then
    raise exception 'NOT_WAITING' using errcode = 'P0001';
  end if;
end;
$$;

-- An admin erases now: a delivery partner whose last pay is settled, or a customer who asked not to
-- wait. Never while an order or refund is open.
create or replace function public.admin_erase_account_now(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  d public.account_deletions%rowtype;
  v_open text;
  v_summary jsonb;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into d from public.account_deletions where id = p_id;
  if not found or d.status <> 'waiting' then
    raise exception 'NOT_WAITING' using errcode = 'P0001';
  end if;
  if d.user_id = auth.uid() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  v_open := core.account_open_work(d.user_id);
  if v_open is not null then
    raise exception '%', case v_open when 'refunds' then 'OPEN_REFUNDS' else 'OPEN_ORDERS' end using errcode = 'P0001';
  end if;
  v_summary := core.account_deletion_run(p_id, auth.uid());
  if v_summary is null then
    raise exception 'OPEN_ORDERS' using errcode = 'P0001';
  end if;
  return v_summary;
end;
$$;

create or replace function public.admin_update_account_deletion_settings(p_grace_days integer)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_grace_days is null or p_grace_days not between 1 and 30 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  update public.account_deletion_settings set grace_days = p_grace_days, updated_by = auth.uid(), updated_at = now() where id;
  return (select to_jsonb(s) - 'id' from public.account_deletion_settings s);
end;
$$;

revoke execute on function public.my_account_deletion(), public.request_account_deletion(text, text), public.cancel_account_deletion(),
  public.admin_account_deletions(text, integer), public.admin_request_account_deletion(text, text), public.admin_cancel_account_deletion(uuid),
  public.admin_erase_account_now(uuid), public.admin_update_account_deletion_settings(integer) from public, anon;
grant execute on function public.my_account_deletion(), public.request_account_deletion(text, text), public.cancel_account_deletion(),
  public.admin_account_deletions(text, integer), public.admin_request_account_deletion(text, text), public.admin_cancel_account_deletion(uuid),
  public.admin_erase_account_now(uuid), public.admin_update_account_deletion_settings(integer) to authenticated, service_role;

-- From 0060: the rider's tab line is worked out again only when what it is worked out from changes.
-- Before, any change to the address snapshot (erasing a street address, 0112) re-ran it, and a rider
-- with no tab any more would have lost an earned line.
drop trigger if exists orders_rider_tab_update on public.orders;
create trigger orders_rider_tab_update after update of rider_id, status, delivered_at, tip, store_id, address_snapshot on public.orders
  for each row
  when (old.rider_id is distinct from new.rider_id or old.status is distinct from new.status
        or old.delivered_at is distinct from new.delivered_at or old.tip is distinct from new.tip
        or old.store_id is distinct from new.store_id
        or (old.address_snapshot->>'lat') is distinct from (new.address_snapshot->>'lat')
        or (old.address_snapshot->>'lng') is distinct from (new.address_snapshot->>'lng'))
  execute function public.rider_tab_order_changed();

-- ---------------------------------------------------------------------------------------------
-- 2. Reporting an AI answer
-- ---------------------------------------------------------------------------------------------
create table public.ai_reports (
  id uuid primary key default gen_random_uuid(),
  feature text not null references public.ai_features (key),
  -- The suggestion the answer came from, when the app had one (only the reporter's own).
  recommendation_id uuid references public.ai_recommendations (id) on delete set null,
  reporter_id uuid references public.profiles (id) on delete set null,
  surface text not null check (surface in ('website', 'app')),
  reason text not null check (reason in ('wrong', 'harmful', 'offensive', 'not_relevant', 'other')),
  note text check (char_length(note) <= 500),
  -- What the customer asked and what the AI answered, phone numbers and e-mail addresses removed.
  asked text check (char_length(asked) <= 1000),
  answer text not null check (char_length(answer) between 1 and 3000),
  status text not null default 'new' check (status in ('new', 'reviewed', 'dismissed')),
  staff_note text check (char_length(staff_note) <= 500),
  handled_by uuid references public.profiles (id) on delete set null,
  handled_at timestamptz,
  created_at timestamptz not null default now()
);
create index ai_reports_status_at on public.ai_reports (status, created_at desc);
create index ai_reports_reporter_at on public.ai_reports (reporter_id, created_at);
alter table public.ai_reports enable row level security;
create policy "ai_reports admin read" on public.ai_reports for select using (public.is_admin());
revoke all on table public.ai_reports from public, anon, authenticated;
grant select on table public.ai_reports to service_role;
comment on table public.ai_reports is 'Customers'' reports of an AI answer (0112, Google Play''s AI-generated content rule). No phone numbers or e-mail addresses.';

-- Indian mobile numbers (with or without +91 or 0, spaces or dashes) and e-mail addresses out of a
-- text. Order and help request numbers stay (they are not phone numbers).
create or replace function core.ai_report_scrub(p_text text)
returns text language sql immutable set search_path = public as $$
  select nullif(trim(regexp_replace(regexp_replace(coalesce(p_text, ''),
           '(?<![0-9A-Za-z+])(\+?0?91[ -]*|0[ -]*)?[6-9]([ -]*[0-9]){9}(?![0-9])', '[phone number removed]', 'g'),
           '[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}', '[e-mail removed]', 'g')), '');
$$;
revoke execute on function core.ai_report_scrub(text) from public, anon, authenticated, service_role;

-- A customer reports an AI answer. At most 20 a day per person.
create or replace function public.report_ai_answer(p_feature text, p_answer text, p_reason text, p_asked text default null,
                                                   p_note text default null, p_recommendation_id uuid default null, p_surface text default 'app')
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_rec uuid;
  v_answer text := left(core.ai_report_scrub(p_answer), 3000);
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  if coalesce(p_feature, '') not in ('voice_order', 'smart_search', 'photo_search', 'lens_search', 'list_to_cart', 'photo_reading')
     or coalesce(p_reason, '') not in ('wrong', 'harmful', 'offensive', 'not_relevant', 'other')
     or coalesce(p_surface, '') not in ('website', 'app') or v_answer is null then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if (select count(*) from public.ai_reports where reporter_id = v_uid and created_at > now() - interval '1 day') >= 20 then
    raise exception 'REPORT_LIMIT' using errcode = 'P0001';
  end if;
  -- Only a suggestion made for this person is linked (never someone else's).
  select id into v_rec from public.ai_recommendations where id = p_recommendation_id and requested_by = v_uid;
  insert into public.ai_reports (feature, recommendation_id, reporter_id, surface, reason, note, asked, answer)
  values (p_feature, v_rec, v_uid, p_surface, p_reason, left(core.ai_report_scrub(p_note), 500), left(core.ai_report_scrub(p_asked), 1000), v_answer)
  returning id into v_id;
  return v_id;
end;
$$;

-- Admins: the reports (newest first), with the suggestion's provider and model and the counts.
create or replace function public.admin_ai_reports(p_status text default 'new', p_limit integer default 100)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'counts', jsonb_build_object(
      'new', (select count(*) from public.ai_reports where status = 'new'),
      'reviewed', (select count(*) from public.ai_reports where status = 'reviewed'),
      'dismissed', (select count(*) from public.ai_reports where status = 'dismissed')),
    'reports', coalesce((
      select jsonb_agg(x order by x.created_at desc)
        from (select r.id, r.feature, f.name as feature_name, r.recommendation_id, r.surface, r.reason, r.note, r.asked, r.answer,
                     r.status, r.staff_note, r.handled_at, h.full_name as handled_by_name, r.created_at,
                     a.provider, a.model, a.status as suggestion_status
                from public.ai_reports r
                join public.ai_features f on f.key = r.feature
                left join public.ai_recommendations a on a.id = r.recommendation_id
                left join public.profiles h on h.id = r.handled_by
               where p_status is null or r.status = p_status
               order by r.created_at desc
               limit least(greatest(coalesce(p_limit, 100), 1), 500)) x), '[]'::jsonb));
end;
$$;

-- An admin marks a report reviewed (something to fix: the note says what) or dismissed.
create or replace function public.admin_handle_ai_report(p_id uuid, p_status text, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if coalesce(p_status, '') not in ('new', 'reviewed', 'dismissed') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  update public.ai_reports
     set status = p_status, staff_note = left(nullif(trim(p_note), ''), 500),
         handled_by = case when p_status = 'new' then null else auth.uid() end,
         handled_at = case when p_status = 'new' then null else now() end
   where id = p_id;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
end;
$$;

revoke execute on function public.report_ai_answer(text, text, text, text, text, uuid, text), public.admin_ai_reports(text, integer),
  public.admin_handle_ai_report(uuid, text, text) from public, anon;
grant execute on function public.report_ai_answer(text, text, text, text, text, uuid, text), public.admin_ai_reports(text, integer),
  public.admin_handle_ai_report(uuid, text, text) to authenticated, service_role;
