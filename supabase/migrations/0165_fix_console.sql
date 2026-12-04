-- 0165: the console build's database part (scheduled bug fixes, 5 Dec 2026; docs/TODO.md r4, R6, R23,
-- R26, R29, P3, P5, P10).
--
-- 1. r4: ai_features.model kept a provider's model name as its default (0040), against the rule that
--    no model is named in the code. The default is gone and the column is cleared: the cloud route
--    takes a model only when an admin types one on the AI features page (the function skips that
--    provider without one).
-- 2. r4: redaction (ai_redact, the same rules as redact() in supabase/functions/ai-assist/util.ts)
--    now also takes out house, flat, plot and door numbers, road numbers and door numbers written the
--    Hyderabad way ("8-2-293/82"), and people's names where the words say it is a name ("my name
--    is", Mr / Mrs / Ms / Smt, "my brother Ravi", "Ravi garu", "Sharma ji").
-- 3. r4: the support limits (refunds above ₹200 a ticket need an admin, goodwill up to ₹50 an order,
--    a whole-order refund needs an admin, repeat claims, the first reply and resolution times) get a
--    Console card (Settings > Support limits): admin_update_support_rules, logged as "support".
-- 4. R29: What-if now goes through ai_begin like every AI feature (12 a minute, the daily allowance,
--    the mode). ai_begin refuses a feature whose monthly budget is 0, and What-if costs nothing, so
--    its budget is set to US$1 where it was still 0 (as market prices, 0076); it never spends it.
-- 5. R26: exports of customers' details (Orders history, morning bookings and pick lists, the waitlists) are recorded:
--    who, when, which list, how many rows and which filters were used (their names only, never the
--    values: a typed phone number stays out). console_record_export; console_export_log (admins read).
-- 6. R6: a stock transfer between locations kept the units but not their batch and expiry: the
--    receiving side went into the "no batch" pool. The arriving units now take the batches they
--    left from (code, expiry, cost, arrival), so short-life checks and first-to-expire picking go on.
-- 7. R23: one admin could file a deletion for any customer's number and erase it at once. Now the
--    admin who filed a request for someone else cannot also "Delete now": another admin does, or the
--    grace days run (SECOND_ADMIN). A request the person made themselves is as before.
-- 8. P3: reminders were handed to notify-order 50 at a time, and pg_net waits 5 seconds; notify-order
--    reported back only at the end of a batch, and a handed-over reminder was never handed over again,
--    so a batch cut short was marked dropped after 2 hours. Now batches of 10, notify-order confirms
--    each reminder as it goes (supabase/functions/notify-order), and a reminder handed over 15 minutes
--    ago and still not confirmed is handed over again (until the 2-hour limit). The sender stays Off.
-- 9. P5: target 1 on Reports > Speed ("server answer") counted every timed function, background jobs
--    and the AI included. It now counts only the answers customers wait for.
-- 10. P10: product_reviews_user_idx (0087) is covered by product_reviews_user_product_idx (0084).
--
-- Changed: public.ai_features (model: no default, may be empty; what_if's budget), public.product_reviews
-- (an index dropped).
-- Replaced (latest definition in brackets): public.ai_redact (0111), public.stock_movements_batches
-- (0130), public.admin_erase_account_now (0161), public.run_notifier (0154), core.speed_p95 (0152).
-- New: public.admin_update_support_rules, public.console_export_log, public.console_record_export.
-- As in 0062: nothing here is callable without a login.

-- ---------------------------------------------------------------------------------------------
-- 1. r4: no model named in the AI features' default
-- ---------------------------------------------------------------------------------------------
alter table public.ai_features alter column model drop default, alter column model drop not null;
comment on column public.ai_features.model is 'The cloud route''s model, typed by an admin on the AI features page; empty: that provider is skipped';
-- Housekeeping of a value nobody chose, not an admin's change: not written to the settings log.
alter table public.ai_features disable trigger log_setting_change;
update public.ai_features set model = null where model is not null;
alter table public.ai_features enable trigger log_setting_change;

-- ---------------------------------------------------------------------------------------------
-- 2. r4: addresses and names in free text
-- ---------------------------------------------------------------------------------------------
-- ai_redact (0111) and, after the phone numbers and PIN codes: street addresses and people's names in
-- free text. The same rules, in the same order, as ADDRESS_RULES and NAME_RULES in
-- supabase/functions/ai-assist/util.ts. Names only where the words say it is a name, so a product or
-- a brand ("Amul Butter") is never taken out.
create or replace function public.ai_redact(p_text text)
returns text language plpgsql immutable set search_path = public as $$
declare
  c_sep constant text := '[ -]';
  c_not_after constant text := '(?<![A-Za-z0-9])';
  v_patterns text[] := array[
    -- 1 Influx IDs: IN, the location code (letters, then up to 3 digits), YYMM, the number.
    c_not_after || 'IN' || c_sep || '*([A-Za-z]{1,8})' || c_sep || '?([0-9]{0,3})' || c_sep || '*([23][0-9](?:0[1-9]|1[0-2]))' || c_sep || '*([0-9]{1,7})(?![0-9])',
    -- 2-3 tickets, invoices, credit notes: all 9 digits grouped any way, or the year and a short number.
    c_not_after || 'RT([TIC])((?:' || c_sep || '*[0-9]){9})(?![0-9])',
    c_not_after || 'RT([TIC])' || c_sep || '*([0-9]{2})' || c_sep || '*([0-9]{1,7})(?![0-9])',
    -- 4 orders: the year and 12 digits, grouped any way.
    c_not_after || 'RT((?:' || c_sep || '*[0-9]){14})(?![0-9])',
    -- 5 purchase orders: YYMM and the number.
    c_not_after || 'PO' || c_sep || '*([0-9]{2})' || c_sep || '?(0[1-9]|1[0-2])' || c_sep || '*([0-9]{1,5})(?![0-9])'
  ];
  c_name constant text := '[A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2}';
  v text := regexp_replace(coalesce(p_text, ''), '[' || chr(57344) || '-' || chr(63743) || ']', '', 'g');
  v_kept text[] := '{}';
  m text[];
  i integer;
begin
  v := regexp_replace(v, '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}', '[email]', 'g');
  for i in 1 .. array_length(v_patterns, 1) loop
    loop
      exit when cardinality(v_kept) >= 200;
      m := regexp_match(v, v_patterns[i], 'i');
      exit when m is null;
      v_kept := v_kept || case i
        when 1 then 'IN' || upper(m[1]) || m[2] || m[3] || lpad(m[4], greatest(4, length(m[4])), '0')
        when 2 then 'RT' || upper(m[1]) || regexp_replace(m[2], '[^0-9]', '', 'g')
        when 3 then 'RT' || upper(m[1]) || m[2] || lpad(m[3], 7, '0')
        when 4 then 'RT' || regexp_replace(m[1], '[^0-9]', '', 'g')
        else 'PO' || m[1] || m[2] || lpad(m[3], 5, '0')
      end;
      -- The first match only: the same one regexp_match found.
      v := regexp_replace(v, v_patterns[i], chr(57343 + cardinality(v_kept)), 'i');
    end loop;
  end loop;
  v := regexp_replace(regexp_replace(v, '\+?\d[\d\s-]{8,}\d', '[number]', 'g'), '\m\d{6}\M', '[pin]', 'g');
  -- console build (0165, r4): street addresses. A house, flat, plot or door number with its word
  -- ("H.No 8-2-293/82", "Flat No. 302", "plot 45", "D.No 4-5"); a flat, block, room or house and its
  -- number ("flat 302", not "flat 20% off"); a road, street, lane or cross number ("Road No. 12");
  -- door numbers written the Hyderabad way ("8-2-293/82/A", "#12-3-45").
  v := regexp_replace(v, '\m(?:h\.?\s?no|house\s?(?:no|number)|d\.?\s?no|door\s?(?:no|number)?|plot\s?(?:no|number)?|flat\s?(?:no|number|#))\.?\s*[:#-]?\s*[a-z]?-?\d[a-z0-9/-]*', '[address]', 'gi');
  v := regexp_replace(v, '\m(?:flat|apartment|apt|block|room|house)\s+[a-z]?-?\d{1,4}[a-z]?(?!\d|\s*%)', '[address]', 'gi');
  v := regexp_replace(v, '\m(?:road|street|lane|cross)\s*(?:no\.?|number)?\s*#?\d{1,3}[a-z]?(?![a-z0-9])', '[address]', 'gi');
  v := regexp_replace(v, '(?<![a-z0-9/-])\d{1,2}-\d{1,3}(?:-\d{1,4})?/[a-z0-9]+(?:/[a-z0-9]+)*', '[address]', 'gi');
  v := regexp_replace(v, '#\s?\d+(?:[-/][a-z0-9]+)+', '[address]', 'gi');
  -- People's names where the words say so (case matters: a name starts with a capital).
  v := regexp_replace(v, '\m(?:Mr|Mrs|Ms|Smt|MR|MRS|MS|SMT)\.?\s+' || c_name, '[name]', 'g');
  v := regexp_replace(v, '\m([Mm]y name is|[Nn]ame is|[Nn]ame\s*:|[Mm]era naam)\s+(?:' || c_name || '|[a-z]+)', '\1 [name]', 'g');
  v := regexp_replace(v, '\m([Mm]y|[Oo]ur)\s+(husband|wife|son|daughter|brother|sister|mother|father|mom|mum|dad|friend|neighbour|neighbor|maid|driver|uncle|aunt|cousin|colleague|tenant|landlord)\s+' || c_name,
                      '\1 \2 [name]', 'g');
  v := regexp_replace(v, '\m' || c_name || '\s+(?:garu|ji|Garu|Ji)\M', '[name]', 'g');
  for i in 1 .. coalesce(cardinality(v_kept), 0) loop
    v := replace(v, chr(57343 + i), v_kept[i]);
  end loop;
  return v;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 3. r4: the support limits in Settings
-- ---------------------------------------------------------------------------------------------
-- Admins set the limits support works within (fixed rules the team controls; nothing here is AI).
-- Only the keys given change; each change is in the settings log as "support" (trigger, 0101).
-- Money in paise. Returns the settings as saved.
create or replace function public.admin_update_support_rules(p_patch jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  s public.support_settings%rowtype;
  k text;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_patch is null or jsonb_typeof(p_patch) <> 'object' then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  for k in select jsonb_object_keys(p_patch) loop
    if k not in ('approval_above', 'goodwill_limit', 'approve_full_order', 'repeat_claims', 'repeat_claims_days', 'first_response_minutes', 'resolution_hours') then
      raise exception 'BAD_REQUEST' using errcode = 'P0001';
    end if;
  end loop;
  select * into s from public.support_settings where id for update;
  begin
    s.approval_above := coalesce((p_patch->>'approval_above')::bigint, s.approval_above);
    s.goodwill_limit := coalesce((p_patch->>'goodwill_limit')::bigint, s.goodwill_limit);
    s.approve_full_order := coalesce((p_patch->>'approve_full_order')::boolean, s.approve_full_order);
    s.repeat_claims := coalesce((p_patch->>'repeat_claims')::integer, s.repeat_claims);
    s.repeat_claims_days := coalesce((p_patch->>'repeat_claims_days')::integer, s.repeat_claims_days);
    s.first_response_minutes := coalesce((p_patch->>'first_response_minutes')::integer, s.first_response_minutes);
    s.resolution_hours := coalesce((p_patch->>'resolution_hours')::integer, s.resolution_hours);
  exception when invalid_text_representation or numeric_value_out_of_range then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end;
  -- ₹1 to ₹10,000 a ticket; goodwill ₹0 (always an admin) to ₹5,000; the counts and times within reason.
  if s.approval_above not between 100 and 1000000 or s.goodwill_limit not between 0 and 500000
     or s.repeat_claims not between 1 and 100 or s.repeat_claims_days not between 1 and 365
     or s.first_response_minutes not between 1 and 1440 or s.resolution_hours not between 1 and 720 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  update public.support_settings
     set approval_above = s.approval_above, goodwill_limit = s.goodwill_limit, approve_full_order = s.approve_full_order,
         repeat_claims = s.repeat_claims, repeat_claims_days = s.repeat_claims_days,
         first_response_minutes = s.first_response_minutes, resolution_hours = s.resolution_hours, updated_at = now()
   where id;
  return (select to_jsonb(x) - 'id' from public.support_settings x where id);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 4. R29: What-if through ai_begin
-- ---------------------------------------------------------------------------------------------
-- What-if runs in our own function and costs nothing; ai_begin refuses a budget of 0, so it gets the
-- same US$1 as market prices (0076). Only where nobody changed it.
update public.ai_features set monthly_budget_usd = 1 where key = 'what_if' and monthly_budget_usd = 0;

-- ---------------------------------------------------------------------------------------------
-- 5. R26: exports of customers' details are recorded
-- ---------------------------------------------------------------------------------------------
create table public.console_export_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  person_id uuid references public.profiles (id) on delete set null,
  role text not null,
  what text not null check (what ~ '^[a-z_]{2,40}$'),
  rows integer not null check (rows >= 0),
  -- The filters' names only (never their values: a typed phone number stays out).
  filters text[] not null default '{}'
);
create index console_export_log_at on public.console_export_log (at desc);
create index console_export_log_person on public.console_export_log (person_id, at desc);
alter table public.console_export_log enable row level security;
create policy "console_export_log admin read" on public.console_export_log for select using (public.is_admin());
revoke all on table public.console_export_log from public, anon, authenticated;
grant select on table public.console_export_log to authenticated, service_role;

-- The Console records an export before the file is made (a refused record stops the export). Anyone
-- who works in the Console; never a customer or a rider.
create or replace function public.console_record_export(p_what text, p_rows integer, p_filters jsonb default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_role text := public.current_role()::text;
begin
  if auth.uid() is null or v_role is null or v_role in ('customer', 'rider') then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_what is null or p_what !~ '^[a-z_]{2,40}$' or p_rows is null or p_rows < 0 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  insert into public.console_export_log (person_id, role, what, rows, filters)
  values (auth.uid(), v_role, p_what, p_rows,
          coalesce((select array_agg(k order by k) from jsonb_object_keys(case when jsonb_typeof(p_filters) = 'object' then p_filters else '{}'::jsonb end) k), '{}'));
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 6. R6: a transfer keeps its batches
-- ---------------------------------------------------------------------------------------------
-- Stock lines and batches (as 0130), plus: units arriving by transfer (transfer_in) take the batches
-- the same units left from (the latest transfer_out with the same reference and item at the other
-- location, written in the same transaction: lines are stamped with the clock, so at or after the
-- transaction's start): a batch here with the same code, expiry, cost, bill and arrival. Units
-- that left the "no batch" pool, or a batch with neither code nor expiry, go to this pool as before.
create or replace function public.stock_movements_batches()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_batch uuid := nullif(current_setting('ration.batch_id', true), '')::uuid;
  v_code text := nullif(trim(current_setting('ration.batch_code', true)), '');
  v_expiry date := nullif(current_setting('ration.batch_expiry', true), '')::date;
  v_left integer;
  v_take integer;
  v_days integer;
  v_new uuid;
  b record;
  a record;
begin
  -- core.stock_line_insert_at allocates the line itself.
  if current_setting('ration.batch_skip', true) = 'on' then
    return null;
  end if;
  if new.quantity > 0 then
    v_left := new.quantity;
    if v_batch is null and new.kind in ('intake', 'opening') then
      insert into public.stock_batches (store_id, product_id, batch_code, expiry_date, reference, unit_cost, quantity_received, received_at, source_movement_id)
      values (new.store_id, new.product_id,
              case when v_code is not null then v_code when v_expiry is not null then 'Received ' || to_char(new.created_at at time zone 'Asia/Kolkata', 'YYYY-MM-DD') end,
              v_expiry, new.reference, new.unit_cost, new.quantity, new.created_at, new.id)
      returning id into v_batch;
      perform public.batch_move(v_batch, new.id, new.quantity);
      return null;
    end if;
    if v_batch is null and new.kind in ('return', 'failed_return', 'missing_return') and new.reference is not null then
      for a in
        select x.batch_id, -sum(x.quantity)::int as taken
          from public.batch_allocations x join public.stock_movements m on m.id = x.movement_id
         where m.reference = new.reference and m.store_id = new.store_id and m.product_id = new.product_id and m.id <> new.id
         group by x.batch_id having -sum(x.quantity) > 0
         order by max(x.created_at) desc
      loop
        exit when v_left <= 0;
        v_take := least(v_left, a.taken);
        perform public.batch_move(a.batch_id, new.id, v_take);
        v_left := v_left - v_take;
      end loop;
    end if;
    -- console build (0165, R6): a transfer's units keep their batch and expiry.
    if v_batch is null and new.kind = 'transfer_in' and new.reference is not null then
      for a in
        select sb.batch_code, sb.expiry_date, sb.received_at, sb.unit_cost, sb.reference, -sum(x.quantity)::int as moved
          from public.batch_allocations x
          join public.stock_batches sb on sb.id = x.batch_id
         where x.movement_id = (select m.id from public.stock_movements m
                                 where m.kind = 'transfer_out' and m.reference = new.reference and m.product_id = new.product_id
                                   and m.store_id <> new.store_id and m.created_at >= now()
                                 order by m.created_at desc, m.id desc limit 1)
           and (sb.batch_code is not null or sb.expiry_date is not null)
         group by sb.id, sb.batch_code, sb.expiry_date, sb.received_at, sb.unit_cost, sb.reference
         having -sum(x.quantity) > 0
         order by sb.expiry_date nulls last, sb.received_at, sb.id
      loop
        exit when v_left <= 0;
        v_take := least(v_left, a.moved);
        insert into public.stock_batches (store_id, product_id, batch_code, expiry_date, reference, unit_cost, quantity_received, received_at)
        values (new.store_id, new.product_id, a.batch_code, a.expiry_date, a.reference, a.unit_cost, v_take, a.received_at)
        returning id into v_new;
        perform public.batch_move(v_new, new.id, v_take);
        v_left := v_left - v_take;
      end loop;
    end if;
    if v_left > 0 then
      perform public.batch_move(coalesce(v_batch, public.stock_pool(new.store_id, new.product_id)), new.id, v_left);
    end if;
    return null;
  end if;

  -- Out: the named batch first, then active batches, first to expire first (no expiry last, then
  -- oldest delivery first). Order lines put batches that would break the freshness promise last.
  if new.kind = 'sale' and (select kind from public.stores where id = new.store_id) in ('dark_store', 'godown') then
    v_days := public.product_freshness_days(new.product_id);
  end if;
  v_left := -new.quantity;
  -- 0130: the units whose expiry the packer typed for this order leave from those batches first.
  if new.kind = 'sale' and new.reference is not null and v_batch is null then
    for a in
      select e.batch_id, sum(e.quantity)::int as typed
        from public.order_item_expiries e join public.orders o on o.id = e.order_id
       where o.order_number = new.reference and o.store_id = new.store_id and e.product_id = new.product_id and e.batch_id is not null
       group by e.batch_id
       order by min(e.typed_at), e.batch_id
    loop
      exit when v_left <= 0;
      select id, quantity_left, expiry_date into b from public.stock_batches
       where id = a.batch_id and store_id = new.store_id and product_id = new.product_id and status = 'active' and quantity_left > 0
       for update;
      continue when not found;
      v_take := least(v_left, a.typed, b.quantity_left);
      perform public.batch_move(b.id, new.id, -v_take);
      if v_days is not null and b.expiry_date is not null and b.expiry_date < core.ist_today() + v_days then
        insert into public.freshness_breaches (movement_id, store_id, product_id, reference, batch_id, expiry_date, promised_days, quantity)
        values (new.id, new.store_id, new.product_id, new.reference, b.id, b.expiry_date, v_days, v_take);
      end if;
      v_left := v_left - v_take;
    end loop;
  end if;
  for b in
    select id, quantity_left, expiry_date from public.stock_batches
     where store_id = new.store_id and product_id = new.product_id and quantity_left > 0
       and (id = v_batch or status = 'active')
     order by (id = v_batch) desc,
              (v_days is not null and expiry_date is not null and expiry_date < core.ist_today() + v_days),
              expiry_date nulls last, received_at, id
     for update
  loop
    exit when v_left <= 0;
    v_take := least(v_left, b.quantity_left);
    perform public.batch_move(b.id, new.id, -v_take);
    if v_days is not null and b.expiry_date is not null and b.expiry_date < core.ist_today() + v_days then
      insert into public.freshness_breaches (movement_id, store_id, product_id, reference, batch_id, expiry_date, promised_days, quantity)
      values (new.id, new.store_id, new.product_id, new.reference, b.id, b.expiry_date, v_days, v_take);
    end if;
    v_left := v_left - v_take;
  end loop;
  return null;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 7. R23: the admin who filed a request for someone else does not also erase it at once
-- ---------------------------------------------------------------------------------------------
-- As 0161, and SECOND_ADMIN: a request filed by staff for someone else is erased now only by
-- another admin (or by the hourly job after the grace days). The person's own request is as before.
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
  -- console build (0165, R23).
  if d.requested_by is distinct from d.user_id and d.requested_by = auth.uid() then
    raise exception 'SECOND_ADMIN' using errcode = 'P0001';
  end if;
  v_open := core.account_open_work(d.user_id);
  if v_open is not null then
    raise exception '%', case v_open when 'refunds' then 'OPEN_REFUNDS' when 'dues' then 'OPEN_DUES' else 'OPEN_ORDERS' end using errcode = 'P0001';
  end if;
  v_summary := core.account_deletion_run(p_id, auth.uid());
  if v_summary is null then
    raise exception 'OPEN_ORDERS' using errcode = 'P0001';
  end if;
  return v_summary;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 8. P3: reminders handed over in batches of 10, and again when not confirmed
-- ---------------------------------------------------------------------------------------------
-- The notifier's run (as 0154). Handing over: batches of 10 (notify-order sends them one customer
-- after another, within pg_net's 5-second wait), and a reminder handed over 15 minutes ago that
-- notify-order never confirmed (it confirms each one as it goes) is handed over again, until the
-- 2-hour limit drops it (core.notify_plan).
create or replace function public.run_notifier(p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_learned integer;
  v_planned integer;
  v_posted integer := 0;
  v_batch jsonb;
  st public.notify_state%rowtype;
  v_local timestamp := p_now at time zone 'Asia/Kolkata';
  v_user uuid;
begin
  select * into st from public.notify_state where id;
  -- rv-notify (0146): learning every customer's 400 days of orders took about 8 ms a customer (80 s
  -- for 10,000) every hour, and grows with the history. Now: everyone once a night (02:00-05:00
  -- India time, or when a day and a half went by, or when the rules changed: learned_at is null), and
  -- hourly only the customers with a delivery since the last learning; the windows that opened or
  -- stopped since are brought up to date in one statement.
  if st.learned_at is null or st.full_learned_at is null or st.full_learned_at < p_now - interval '36 hours'
     or (v_local::time >= '02:00' and v_local::time < '05:00' and st.full_learned_at < p_now - interval '12 hours') then
    v_learned := core.notify_learn(null, p_now);
    -- b2bhome build (0154): Business buyers too, from their Business orders.
    v_learned := v_learned + core.b2b_learn(null, p_now);
    update public.notify_state set learned_at = p_now, full_learned_at = p_now where id;
  elsif st.learned_at < p_now - interval '1 hour' then
    v_learned := 0;
    -- An hour's margin: a delivery stamped just before the last learning may have been saved after it.
    for v_user in
      select distinct o.user_id from public.orders o
       where o.status = 'delivered' and o.delivered_at >= st.learned_at - interval '1 hour' and o.delivered_at <= p_now
    loop
      v_learned := v_learned + core.notify_learn(v_user, p_now);
    end loop;
    -- b2bhome build (0154): the businesses with a Business delivery since, the same way.
    for v_user in
      select distinct o.user_id from public.orders o
       where o.status = 'delivered' and o.channel = 'b2b' and o.delivered_at >= st.learned_at - interval '1 hour' and o.delivered_at <= p_now
    loop
      v_learned := v_learned + core.b2b_learn(v_user, p_now);
    end loop;
    perform core.notify_refresh_status(p_now);
    perform core.b2b_refresh_status(p_now);
    update public.notify_state set learned_at = p_now where id;
  end if;
  v_planned := core.notify_plan(p_now);
  update public.notify_state set planned_at = p_now where id;
  loop
    -- console build (0165, P3): 10 at a time, and the unconfirmed ones again after 15 minutes.
    with b as (
      select x.id from public.notify_sends x
       where x.status = 'queued' and (x.posted_at is null or x.posted_at < now() - interval '15 minutes')
       order by x.planned_at limit 10
    ), u as (
      update public.notify_sends x set posted_at = now() from b where x.id = b.id
      returning x.id, x.user_id, x.title, x.body, x.opens
    )
    select jsonb_agg(jsonb_build_object('id', u.id, 'user_id', u.user_id, 'title', u.title, 'body', u.body, 'opens', u.opens)) into v_batch from u;
    exit when v_batch is null;
    perform core.notify_post(jsonb_build_object('type', 'NUDGE', 'sends', v_batch));
    v_posted := v_posted + jsonb_array_length(v_batch);
  end loop;
  return jsonb_build_object('learned', v_learned, 'planned', v_planned, 'posted', v_posted);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 9. P5: target 1 counts the answers customers wait for
-- ---------------------------------------------------------------------------------------------
-- As 0152. The server: only the functions a customer's screen waits on (placing and cancelling an
-- order, payment options and paying, the delivery time, logging in, the morning and dues payments,
-- the area waitlist). Background jobs (rider offers, payments worker, purges, reminders, SMS, the
-- two-day plan, morning routes), the gateways' webhooks, the AI and What-if, and the Console's own
-- functions (people, tax invoices) are left out.
create or replace function core.speed_p95(p_key text, p_from timestamptz, p_to timestamptz, p_app text default null)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when p_key = 'server' then
    (select jsonb_build_object('p95_ms', round(percentile_cont(0.95) within group (order by s.ms))::integer, 'samples', count(*))
       from public.speed_samples s where s.source = 'server' and s.at >= p_from and s.at < p_to
        and s.name in ('place-order', 'cancel-order', 'payment-options', 'pay-order', 'verify-payment', 'delivery-eta',
                       'login-code', 'reviewer-login', 'morning-pay', 'pay-dues', 'waitlist-join'))
  else
    (select jsonb_build_object('p95_ms', round(percentile_cont(0.95) within group (order by (e.payload->>'ms')::integer))::integer, 'samples', count(*))
       from public.analytics_events e
      where e.event = 'screen_timing' and e.created_at >= p_from and e.created_at < p_to
        and e.payload->>'screen' = core.speed_target_screen(p_key)
        and (p_app is null or e.app = p_app)
        and (p_key not in ('home', 'reopen') or e.app = 'app')
        and (p_key <> 'web_first_page' or e.app = 'web'))
  end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 10. P10: a duplicate index
-- ---------------------------------------------------------------------------------------------
drop index if exists public.product_reviews_user_idx;

-- ---------------------------------------------------------------------------------------------
-- Who may call what (0062: nothing without a login unless on purpose)
-- ---------------------------------------------------------------------------------------------
revoke execute on function public.admin_update_support_rules(jsonb), public.console_record_export(text, integer, jsonb) from public, anon;
grant execute on function public.admin_update_support_rules(jsonb), public.console_record_export(text, integer, jsonb) to authenticated, service_role;
revoke execute on function core.speed_p95(text, timestamptz, timestamptz, text) from public, anon, authenticated;
