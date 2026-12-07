-- 0193: a monthly statement for each business (build "statement", pause of 6 Dec 2026; docs/TODO.md point 154,
-- next-level review point 154; owner, 6 Dec 2026: "yes, your suggestion").
--
-- Built on the GST tax invoice (0155): every delivered B2B order has one in tax_invoices, kept as issued, and the
-- Edge Function tax-invoice makes its PDF. Nothing new is issued or numbered here: a statement only lists the
-- invoices that are there.
--   1. public.business_statement_months: the months a business has invoices in (the screens' month picker).
--   2. public.business_statement: one month's statement: every invoice of the month (number, date, seller and
--      GSTIN, taxable value, CGST, SGST or IGST, total, how paid) with the totals and the totals per seller (GST
--      credit is claimed per supplier), and the month's delivered orders that have no invoice (the shop has no
--      GSTIN yet). The Edge Function makes the statement PDF and the CSV file from it.
--   3. public.business_statement_invoices: every invoice of the month as public.tax_invoice gives one, for "all
--      the month's invoices in one PDF" (the same generator as the single invoice).
--   4. On the 1st of each month (from 9 am India time, with the Business orders job): "Your <month> statement is
--      ready", kept in Account > Messages (public.message_add, 0186, kind 'statement') and sent as a notification,
--      once per business and month (business_statement_sends).
-- Only the business itself, RationMart's admins and support (and the service key, naming the business) see a
-- statement; the shops do not (a statement covers every shop the business bought from). A summary only: the
-- invoices stay the tax documents; credit notes and the CA's questions (To-discuss #70 to #76) are unchanged.
-- Console 2's own and pushed orders keep their own series (To-discuss #80): a statement lists their invoices as
-- they were issued and changes no number. No AI.
--
-- New: table business_statement_sends; functions core.statement_whose, core.statement_json,
-- core.statement_messages, public.business_statement_months, public.business_statement,
-- public.business_statement_invoices.
-- Replaced (latest definition in brackets): core.run_b2b_jobs (0162), with the statement messages.
-- Altered: the storage bucket tax-invoices (0155) also takes CSV files, up to 20 MB.
-- As in 0062, nothing here runs without a login; each function is granted to who needs it.

-- ---------------------------------------------------------------------------------------------
-- 1. Who may see a business's statement
-- ---------------------------------------------------------------------------------------------
-- The business whose statement it is: the caller's own (p_user_id empty or their own id), any business for
-- admins and support, any business the service key names. Refusals: UNAUTHENTICATED, FORBIDDEN, NOT_BUSINESS (no
-- business details and no Business order).
create or replace function core.statement_whose(p_user_id uuid)
returns uuid language plpgsql stable security definer set search_path = public as $$
declare
  v_user uuid := coalesce(p_user_id, auth.uid());
begin
  if v_user is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  if auth.uid() is not null then
    -- The shops' staff are not let in: a statement lists every shop the business bought from.
    if public.current_role() is null or (v_user <> auth.uid() and not public.is_support()) then
      raise exception 'FORBIDDEN' using errcode = 'P0001';
    end if;
  elsif public.current_role() is not null then
    -- An app or website caller without a login.
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.business_profiles b where b.user_id = v_user)
     and not exists (select 1 from public.orders o where o.user_id = v_user and o.channel = 'b2b') then
    raise exception 'NOT_BUSINESS' using errcode = 'P0001';
  end if;
  return v_user;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 2. The statement
-- ---------------------------------------------------------------------------------------------
-- One month's statement of a business (p_month: its first day). Money in paise. The month is the invoice date's
-- (the delivery day, India time), as the invoices are dated. How each invoice was paid is read now (a later
-- payment of dues shows), as the invoice reads it: captured payments, refunded ones too.
create or replace function core.statement_json(p_user uuid, p_month date)
returns jsonb language sql stable security definer set search_path = public as $$
  with inv as (
    select t.id, t.order_id, o.order_number, t.invoice_number, t.invoice_date, t.inter_state, t.place_of_supply,
           t.seller, t.buyer->>'gstin' as buyer_gstin,
           (t.totals->>'taxable')::bigint as taxable, (t.totals->>'cgst')::bigint as cgst, (t.totals->>'sgst')::bigint as sgst,
           (t.totals->>'igst')::bigint as igst, (t.totals->>'tax')::bigint as tax, (t.totals->>'total')::bigint as total,
           (select coalesce(jsonb_agg(jsonb_build_object('provider', p.provider, 'method', p.method, 'collected_via', p.collected_via,
                                                         'amount', p.amount) order by p.created_at), '[]'::jsonb)
              from public.payments p
             where p.order_id = t.order_id and p.amount > 0 and p.status in ('captured', 'partially_refunded', 'refunded')) as paid
      from public.tax_invoices t join public.orders o on o.id = t.order_id
     where o.user_id = p_user and t.invoice_date >= p_month and t.invoice_date < (p_month + interval '1 month')::date
  ), bp as (
    select b.* from public.business_profiles b where b.user_id = p_user
  )
  select jsonb_build_object(
    'business', jsonb_build_object(
      'user_id', p_user,
      'name', coalesce((select business_name from bp), (select full_name from public.profiles where id = p_user)),
      'legal_name', coalesce((select legal_name from bp), (select business_name from bp)),
      'gstin', (select gstin from bp)),
    'month', p_month,
    'month_label', trim(to_char(p_month, 'Month')) || ' ' || to_char(p_month, 'YYYY'),
    'from', p_month,
    'to', ((p_month + interval '1 month')::date - 1),
    -- The month is over (India time): the statement will not change, but for a late delivery's invoice.
    'complete', (p_month + interval '1 month')::date <= core.ist_today(),
    'made_at', now(),
    'made_on', coalesce((select b.name from core.brands b
                          where b.id = (select o.brand_id from public.orders o where o.user_id = p_user and o.channel = 'b2b'
                                         order by o.created_at desc limit 1)), 'RationMart'),
    'invoices', coalesce((select jsonb_agg(jsonb_build_object(
        'id', i.id, 'order_id', i.order_id, 'order_number', i.order_number, 'invoice_number', i.invoice_number,
        'invoice_date', i.invoice_date, 'seller', jsonb_build_object('legal_name', i.seller->>'legal_name', 'trade_name', i.seller->>'trade_name',
                                                                     'gstin', i.seller->>'gstin'),
        'buyer_gstin', i.buyer_gstin, 'place_of_supply', i.place_of_supply, 'place_of_supply_name', core.gst_state_name(i.place_of_supply),
        'inter_state', i.inter_state, 'taxable', i.taxable, 'cgst', i.cgst, 'sgst', i.sgst, 'igst', i.igst, 'tax', i.tax,
        'total', i.total, 'paid', i.paid) order by i.invoice_date, i.invoice_number) from inv i), '[]'::jsonb),
    'totals', (select jsonb_build_object('invoices', count(*), 'taxable', coalesce(sum(taxable), 0), 'cgst', coalesce(sum(cgst), 0),
                                         'sgst', coalesce(sum(sgst), 0), 'igst', coalesce(sum(igst), 0), 'tax', coalesce(sum(tax), 0),
                                         'total', coalesce(sum(total), 0),
                                         'same_state', count(*) filter (where not inter_state), 'other_state', count(*) filter (where inter_state))
                 from inv),
    'by_seller', coalesce((select jsonb_agg(x order by x->>'legal_name', x->>'gstin') from (
        select jsonb_build_object('legal_name', min(i.seller->>'legal_name'), 'trade_name', min(i.seller->>'trade_name'), 'gstin', i.seller->>'gstin',
                                  'invoices', count(*), 'taxable', sum(i.taxable), 'cgst', sum(i.cgst), 'sgst', sum(i.sgst), 'igst', sum(i.igst),
                                  'tax', sum(i.tax), 'total', sum(i.total)) as x
          from inv i group by i.seller->>'gstin') s), '[]'::jsonb),
    -- Delivered in the month without a tax invoice (the shop has no GSTIN yet, so none can be issued in its name).
    'missing', coalesce((select jsonb_agg(jsonb_build_object('order_id', o.id, 'order_number', o.order_number,
                                                             'delivered_on', (o.delivered_at at time zone 'Asia/Kolkata')::date) order by o.delivered_at)
                           from public.orders o
                          where o.user_id = p_user and o.channel = 'b2b' and o.delivered_at is not null
                            and o.status in ('delivered', 'refunded')
                            and (o.delivered_at at time zone 'Asia/Kolkata')::date >= p_month
                            and (o.delivered_at at time zone 'Asia/Kolkata')::date < (p_month + interval '1 month')::date
                            and not exists (select 1 from public.tax_invoices t where t.order_id = o.id)), '[]'::jsonb));
$$;

-- The months a business has invoices in, newest first, with how many and their total (the month picker), and the
-- business. The month now (India time) is always offered first, so the month so far can be looked at too.
create or replace function public.business_statement_months(p_user_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_user uuid := core.statement_whose(p_user_id);
  v_now date := date_trunc('month', core.ist_today())::date;
begin
  return jsonb_build_object(
    'business', (select jsonb_build_object('user_id', v_user, 'name', b.business_name, 'legal_name', coalesce(b.legal_name, b.business_name), 'gstin', b.gstin)
                   from public.business_profiles b where b.user_id = v_user),
    'this_month', v_now,
    'months', coalesce((select jsonb_agg(jsonb_build_object('month', m.month, 'invoices', m.n, 'total', m.total) order by m.month desc)
                          from (select date_trunc('month', t.invoice_date)::date as month, count(*) as n, sum((t.totals->>'total')::bigint) as total
                                  from public.tax_invoices t join public.orders o on o.id = t.order_id
                                 where o.user_id = v_user
                                 group by 1) m), '[]'::jsonb));
end;
$$;

-- One month's statement (p_month: any day of it). Refusals: as core.statement_whose, BAD_MONTH (empty, or after
-- this month).
create or replace function public.business_statement(p_month date, p_user_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_user uuid := core.statement_whose(p_user_id);
  v_month date := date_trunc('month', p_month)::date;
begin
  if v_month is null or v_month > date_trunc('month', core.ist_today())::date then
    raise exception 'BAD_MONTH' using errcode = 'P0001';
  end if;
  return core.statement_json(v_user, v_month);
end;
$$;

-- Every invoice of the month as public.tax_invoice gives it (core.tax_invoice_json), in date and number order:
-- "all the month's invoices in one PDF". Refusals: as public.business_statement.
create or replace function public.business_statement_invoices(p_month date, p_user_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_user uuid := core.statement_whose(p_user_id);
  v_month date := date_trunc('month', p_month)::date;
begin
  if v_month is null or v_month > date_trunc('month', core.ist_today())::date then
    raise exception 'BAD_MONTH' using errcode = 'P0001';
  end if;
  return coalesce((select jsonb_agg(core.tax_invoice_json(t.id) order by t.invoice_date, t.invoice_number)
                     from public.tax_invoices t join public.orders o on o.id = t.order_id
                    where o.user_id = v_user and t.invoice_date >= v_month and t.invoice_date < (v_month + interval '1 month')::date), '[]'::jsonb);
end;
$$;

-- The app opens the files through a link that works for 5 minutes, kept in the private bucket tax-invoices (0155):
-- it now takes the CSV file too, and the month's invoices in one PDF (up to 20 MB).
do $$
begin
  if to_regclass('storage.buckets') is null then
    raise notice 'storage schema not present; tax-invoices bucket not changed';
    return;
  end if;
  update storage.buckets set allowed_mime_types = array['application/pdf', 'text/csv'], file_size_limit = 20971520
   where id = 'tax-invoices';
end $$;

-- ---------------------------------------------------------------------------------------------
-- 3. "Your <month> statement is ready" on the 1st
-- ---------------------------------------------------------------------------------------------
-- Which business was told about which month's statement (once each; the message itself is in notify_sends).
create table public.business_statement_sends (
  user_id uuid not null references public.profiles (id) on delete cascade,
  month date not null check (extract(day from month) = 1),
  message_id uuid,
  invoices integer not null check (invoices > 0),
  total bigint not null,
  sent_at timestamptz not null default now(),
  primary key (user_id, month)
);
alter table public.business_statement_sends enable row level security;  -- no policies: the functions below
revoke all on table public.business_statement_sends from public, anon, authenticated;
grant select on table public.business_statement_sends to service_role;
comment on table public.business_statement_sends is
  'Monthly statements (0193): the "statement is ready" message each business got for each month, once.';

-- From 9 am India time on the 1st (and on any later day of the month, if a run was missed), every business with
-- invoices last month and no message about it yet gets one: kept in Account > Messages and pushed. A business is
-- one with business details. At most 200 a run (the job runs every 5 minutes). A message that cannot be kept is
-- skipped this run and tried again at the next. Answers how many were told.
create or replace function core.statement_messages(p_now timestamptz default now())
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_local timestamp := p_now at time zone 'Asia/Kolkata';
  v_month date := (date_trunc('month', v_local) - interval '1 month')::date;
  v_label text := trim(to_char(v_month, 'Month'));
  v_id uuid;
  v_n integer := 0;
  r record;
begin
  if v_local < date_trunc('month', v_local) + interval '9 hours' then
    return 0;
  end if;
  for r in select o.user_id, count(*)::integer as n, sum((t.totals->>'total')::bigint)::bigint as total
             from public.tax_invoices t join public.orders o on o.id = t.order_id
            where t.invoice_date >= v_month and t.invoice_date < (v_month + interval '1 month')::date
              and exists (select 1 from public.business_profiles b where b.user_id = o.user_id)
              and not exists (select 1 from public.business_statement_sends s where s.user_id = o.user_id and s.month = v_month)
            group by o.user_id
            order by o.user_id
            limit 200 loop
    begin
      v_id := public.message_add(
        r.user_id, 'statement', format('Your %s statement is ready', v_label),
        format('%s %s: %s, ₹%s in all. Download the statement, the list for Excel and all the invoices in Account > Statements.',
               v_label, to_char(v_month, 'YYYY'),
               case when r.n = 1 then '1 tax invoice' else r.n || ' tax invoices' end, public.rupees_text(r.total)),
        null, null, true, null);
      insert into public.business_statement_sends (user_id, month, message_id, invoices, total)
      values (r.user_id, v_month, v_id, r.n, r.total);
      v_n := v_n + 1;
    exception when others then
      raise warning 'statement message for % (%) not sent: %', r.user_id, v_month, sqlerrm;
    end;
  end loop;
  return v_n;
end;
$$;

-- As 0162, with the statement messages (statement build, 0193, marked). A problem with them never stops the
-- Business orders' own steps.
create or replace function core.run_b2b_jobs(p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_msgs integer;
  v_made integer;
  v_days integer;
  v_statements integer := 0;
begin
  if not pg_try_advisory_xact_lock(hashtext('ration.b2b_jobs')) then
    return jsonb_build_object('busy', true);
  end if;
  v_days := core.standing_day_start(p_now);
  v_msgs := core.standing_messages(p_now);
  -- A standing order is made whatever the shop's opening hours (it is delivered in the business's hours).
  perform set_config('ration.any_hours', 'on', true);
  v_made := core.standing_make(p_now);
  perform set_config('ration.any_hours', 'off', true);
  if v_made > 0 then
    v_days := v_days + core.standing_day_start(p_now);
  end if;
  update public.console_alerts a set closed_at = now(), close_reason = 'order_moved', updated_at = now()
   where a.kind = 'b2b_dues' and a.closed_at is null
     and not exists (select 1 from public.orders o where o.id::text = a.details->>'order_id' and o.status = 'pending_payment');
  -- statement build (0193, point 154): "Your <month> statement is ready" from 9 am on the 1st.
  begin
    v_statements := core.statement_messages(p_now);
  exception when others then
    raise warning 'statement messages not sent: %', sqlerrm;
  end;
  return jsonb_build_object('messages', v_msgs, 'made', v_made, 'day_start', v_days, 'statements', v_statements);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Grants (as 0062: nothing without a login)
-- ---------------------------------------------------------------------------------------------
revoke execute on function core.statement_whose(uuid), core.statement_json(uuid, date), core.statement_messages(timestamptz) from public;
revoke execute on function core.run_b2b_jobs(timestamptz) from public;
revoke execute on function public.business_statement_months(uuid), public.business_statement(date, uuid),
  public.business_statement_invoices(date, uuid) from public, anon;
grant execute on function public.business_statement_months(uuid), public.business_statement(date, uuid),
  public.business_statement_invoices(date, uuid) to authenticated, service_role;
