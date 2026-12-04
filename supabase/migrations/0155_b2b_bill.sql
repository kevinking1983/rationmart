-- 0155: the GST tax invoice for every Business order, What-if with B2B and the store scorecard with the B2B
-- shops (build "b2bbill", pause of 3 Dec 2026; docs/TODO.md "B2B: built to the highest level for launch", "B2B
-- check of 3 Dec 2026" (the GST tax invoice; points 9 and 10) and "What-if for B2B too"; mockups 11, boards
-- WhatChanged-B2B, B2B-Invoice, Reports-WhatIf and Reports-StoreScorecard, approved as drawn).
--
-- 1. The GST tax invoice. Every B2B order gets one when it is delivered (the bill of that day): issued in the
--    seller's name (the shop: its legal name, trade name, address and GSTIN) with "Made on RationMart", numbered
--    per shop and financial year without gaps (PREFIX/26-27/000418, the prefix from the shop's settings, fixed
--    for the year once its first invoice is out), dated the delivery day (India time), with the buyer's GSTIN,
--    legal name and billing address (the order's business_snapshot), where it was delivered, the place of
--    supply, HSN, taxable value and CGST/SGST (same state) or IGST (another state) line by line, as the bill and
--    the CA's sales register split them. The invoice keeps everything it shows (tax_invoices), so it never
--    changes after it is issued. The PDF is made by the Edge Function tax-invoice from public.tax_invoice. Open
--    with the marketplace question and the accountant (nothing here decides them): whether RationMart also
--    appears as the marketplace, the numbering per shop, credit notes for part refunds, the delivery charge's
--    seller and SAC, discounts on the invoice, the signature.
-- 2. Reports > What-if with B2B: four B2B assumptions (businesses per shop's area, how often each type of
--    business orders, the business order size, the standing orders' share), the B2B shops with their minimum
--    and delivery fee (Pricing and margins, or the shop's own when it delivers itself), the B2B type mix, real
--    B2B orders and the groups of items with their share of B2B sales. "Use this value" for a B2B minimum or
--    delivery fee goes through Pricing and margins (b2b.min_order, b2b.delivery_fee) after the same
--    confirmation box, and admin_whatif_mark_used accepts the try under the admin.
-- 3. Reports > Store scorecard with the B2B shops: per shop and India week, the confirm time (placed to
--    accepted; shops that accept at once count 0), the fill rate (lines delivered as ordered after the shop's
--    review), on time inside the receiving hours (delivered inside the business's chosen time), standing orders
--    that came (of the week's standing order days not skipped, those delivered) and orders cancelled by the shop;
--    five targets the owner sets beside the stores' (Settings > Reports). Plain figures, no AI.
--
-- Nothing here is AI except What-if's estimates (an AI feature since 0142: they change nothing; "Use this value"
-- is the admin's, through Pricing and margins' own function, after the confirmation box).
--
-- New: tables tax_invoices, shop_invoice_series; columns stores.legal_name, stores.invoice_prefix; functions
-- core.gst_state_name, core.invoice_fy, core.shop_invoice_prefix, core.tax_invoice_issue, core.tax_invoice_on_delivery
-- (trigger orders_tax_invoice), core.tax_invoices_backfill, core.tax_invoice_json, core.b2b_confirm_minutes,
-- public.tax_invoice, public.shop_invoice_details, public.set_shop_invoice_details; the storage bucket tax-invoices
-- (private, read only by the Edge Function with the service key).
-- Altered: stores (legal_name, invoice_prefix); scorecard_targets (its key and lower-is-better checks take the five
-- B2B measures); whatif_assumptions (four rows); ai_features ('what_if' purpose mentions B2B); metric_definitions.
-- Replaced (latest definitions in brackets): core.scorecard_lower_better (0142), core.report_levels (0142),
-- admin_set_scorecard_target (0142), report_store_scorecard_core (0142), admin_whatif_inputs (0142),
-- admin_whatif_set_assumptions (0142), admin_whatif_mark_used (0142).
-- As in 0062, nothing here runs without a login; each function is granted to who needs it.

-- ---------------------------------------------------------------------------------------------
-- 1. The GST tax invoice
-- ---------------------------------------------------------------------------------------------
-- The shop's invoice details (its settings page, Console 1 and 2): the legal name the invoice is issued in
-- (the store's name is the trade name) and the invoice series prefix.
alter table public.stores
  add column legal_name text check (legal_name is null or char_length(legal_name) between 2 and 160),
  add column invoice_prefix text check (invoice_prefix is null or invoice_prefix ~ '^[A-Z0-9]{2,6}$');
comment on column public.stores.invoice_prefix is
  'B2B shops (0155): the tax invoice series prefix (2 to 6 capital letters or digits); a change applies from the next financial year once this year''s first invoice is out.';

-- The GST state's name for its two-digit code (as packages/api GST_STATES).
create or replace function core.gst_state_name(p_code text)
returns text language sql immutable set search_path = pg_catalog as $$
  select case p_code
    when '35' then 'Andaman and Nicobar Islands' when '37' then 'Andhra Pradesh' when '12' then 'Arunachal Pradesh'
    when '18' then 'Assam' when '10' then 'Bihar' when '04' then 'Chandigarh' when '22' then 'Chhattisgarh'
    when '26' then 'Dadra and Nagar Haveli and Daman and Diu' when '07' then 'Delhi' when '30' then 'Goa'
    when '24' then 'Gujarat' when '06' then 'Haryana' when '02' then 'Himachal Pradesh' when '01' then 'Jammu and Kashmir'
    when '20' then 'Jharkhand' when '29' then 'Karnataka' when '32' then 'Kerala' when '38' then 'Ladakh'
    when '31' then 'Lakshadweep' when '23' then 'Madhya Pradesh' when '27' then 'Maharashtra' when '14' then 'Manipur'
    when '17' then 'Meghalaya' when '15' then 'Mizoram' when '13' then 'Nagaland' when '21' then 'Odisha'
    when '34' then 'Puducherry' when '03' then 'Punjab' when '08' then 'Rajasthan' when '11' then 'Sikkim'
    when '33' then 'Tamil Nadu' when '36' then 'Telangana' when '16' then 'Tripura' when '09' then 'Uttar Pradesh'
    when '05' then 'Uttarakhand' when '19' then 'West Bengal' when '97' then 'Other territory' end;
$$;

-- The financial year of a day, as the invoice number writes it: 1 Apr 2026 to 31 Mar 2027 is '26-27'.
create or replace function core.invoice_fy(p_day date)
returns text language sql immutable set search_path = pg_catalog as $$
  select to_char(y, 'FM00') || '-' || to_char((y + 1) % 100, 'FM00')
    from (select (extract(year from p_day)::int - case when extract(month from p_day) < 4 then 1 else 0 end) % 100 as y) x;
$$;

-- The shop's prefix: its own, else its code's first letters and digits (at least 2).
create or replace function core.shop_invoice_prefix(p_store public.stores)
returns text language sql immutable set search_path = pg_catalog as $$
  select coalesce(p_store.invoice_prefix,
                  nullif(left(upper(regexp_replace(coalesce(p_store.code, ''), '[^A-Za-z0-9]', '', 'g')), 6), ''),
                  'INV');
$$;

-- One series per shop and financial year: the last number given (numbers never repeat or skip).
create table public.shop_invoice_series (
  store_id uuid not null references public.stores (id) on delete cascade,
  fy text not null check (fy ~ '^[0-9]{2}-[0-9]{2}$'),
  prefix text not null,
  last_number integer not null default 0 check (last_number >= 0),
  primary key (store_id, fy)
);
alter table public.shop_invoice_series enable row level security;  -- no policies: the functions below
revoke all on table public.shop_invoice_series from public, anon, authenticated;
grant select on table public.shop_invoice_series to service_role;

-- The invoices as issued: everything the PDF shows is kept here, so an invoice never changes afterwards.
-- Money in paise. lines: [{n, kind ('item' | 'fee' | 'unitemised'), name, unit_label, hsn, qty, rate (paise per unit
-- before tax, may carry fractions), taxable, gst_rate, cgst, sgst, igst, amount}]; totals: {taxable, cgst, sgst,
-- igst, tax, discount, other, total, items, fees}; tax_summary: [{rate, taxable, tax}].
create table public.tax_invoices (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.orders (id) on delete cascade,
  store_id uuid not null references public.stores (id),
  fy text not null,
  seq integer not null check (seq > 0),
  invoice_number text not null,
  invoice_date date not null,
  issued_at timestamptz not null default now(),
  place_of_supply text check (place_of_supply is null or place_of_supply ~ '^[0-9]{2}$'),
  inter_state boolean not null,
  seller jsonb not null,
  buyer jsonb not null,
  deliver_to jsonb not null,
  lines jsonb not null check (jsonb_typeof(lines) = 'array'),
  totals jsonb not null,
  tax_summary jsonb not null,
  payments jsonb not null default '[]',
  unique (store_id, fy, seq),
  -- Unique per seller (GST: per supplier and year): two shops may choose the same prefix.
  unique (store_id, invoice_number)
);
create index tax_invoices_store_idx on public.tax_invoices (store_id, invoice_date);
alter table public.tax_invoices enable row level security;  -- no policies: public.tax_invoice reads them
revoke all on table public.tax_invoices from public, anon, authenticated;
grant select on table public.tax_invoices to service_role;
comment on table public.tax_invoices is
  'GST tax invoices of B2B orders (0155): issued in the shop''s name on delivery, numbered per shop and financial year, kept as issued.';

-- Issues the invoice of a delivered B2B order (once; answers its id). Refusals: NOT_FOUND, NOT_B2B, NOT_READY
-- (not delivered), SELLER_GSTIN_MISSING (the shop has no GSTIN: no tax invoice can be issued in its name).
create or replace function core.tax_invoice_issue(p_order_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  o public.orders%rowtype;
  s public.stores%rowtype;
  v_id uuid;
  v_day date;
  v_fy text;
  v_prefix text;
  v_seq integer;
  v_seller_state text;
  v_buyer_gstin text;
  v_pos text;
  v_inter boolean;
  v_lines jsonb;
  v_items_total bigint;
  v_unitemised bigint;
  v_gap bigint;
  v_n integer;
  v_totals jsonb;
  v_summary jsonb;
  v_payments jsonb;
  v_snap jsonb;
begin
  select id into v_id from public.tax_invoices where order_id = p_order_id;
  if found then
    return v_id;
  end if;
  select * into o from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if o.channel <> 'b2b' then
    raise exception 'NOT_B2B' using errcode = 'P0001';
  end if;
  if o.status <> 'delivered' then
    raise exception 'NOT_READY' using errcode = 'P0001';
  end if;
  -- Another call may have issued it while this one waited for the order's lock.
  select id into v_id from public.tax_invoices where order_id = p_order_id;
  if found then
    return v_id;
  end if;
  select * into s from public.stores where id = o.store_id;
  if s.gstin is null then
    raise exception 'SELLER_GSTIN_MISSING' using errcode = 'P0001';
  end if;

  -- The bill of the delivery day (India time).
  v_day := (coalesce(o.delivered_at, now()) at time zone 'Asia/Kolkata')::date;
  v_fy := core.invoice_fy(v_day);
  insert into public.shop_invoice_series (store_id, fy, prefix) values (s.id, v_fy, core.shop_invoice_prefix(s))
  on conflict (store_id, fy) do nothing;
  update public.shop_invoice_series set last_number = last_number + 1
   where store_id = s.id and fy = v_fy
  returning last_number, prefix into v_seq, v_prefix;

  -- Place of supply: the buyer's state (its GSTIN's, as the form keeps them equal), else the delivery is local:
  -- the shop's own state. Same state: CGST and SGST; another state: IGST (as the bill and the books).
  v_snap := coalesce(o.business_snapshot, '{}'::jsonb);
  v_buyer_gstin := nullif(trim(v_snap->>'gstin'), '');
  v_seller_state := left(s.gstin, 2);
  v_pos := coalesce(nullif(v_snap->>'state_code', ''), left(v_buyer_gstin, 2), v_seller_state);
  v_inter := v_pos <> v_seller_state;

  -- Lines: the items delivered (quantity above 0), then the fees (at 18 %, as the bill), line by line split:
  -- CGST is half the line's tax rounded down, SGST the rest; IGST the whole tax.
  with it as (
    select i.name, i.unit_label, i.hsn_code, i.quantity, i.line_total, i.taxable_value, i.tax_amount,
           case when i.hsn_code is null and i.gst_rate = 0 then null else i.gst_rate end as rate, coalesce(par.name, i.name) as sort_name,
           i.substitute_for is not null as is_sub, i.id
      from public.order_items i left join public.order_items par on par.id = i.substitute_for
     where i.order_id = o.id and i.quantity > 0
  ), fee as (
    select f.ord, f.label, f.amount from (values (1, 'Delivery charge', o.delivery_fee), (2, 'Handling charge', o.handling_fee)) f(ord, label, amount)
     where f.amount > 0
  ), ln as (
    select row_number() over (order by it.sort_name, it.is_sub, it.name, it.id) as n, 'item' as kind, it.name, it.unit_label, it.hsn_code as hsn,
           it.quantity as qty, round(it.taxable_value::numeric / it.quantity, 4) as rate, it.taxable_value as taxable, it.rate as gst_rate,
           it.tax_amount as tax, it.line_total as amount
      from it
    union all
    select (select count(*) from it) + fee.ord, 'fee', fee.label, null, null, null, null,
           round(fee.amount * 100.0 / 118)::bigint, 18::numeric, fee.amount - round(fee.amount * 100.0 / 118)::bigint, fee.amount
      from fee
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'n', r.n, 'kind', r.kind, 'name', r.name, 'unit_label', r.unit_label, 'hsn', r.hsn, 'qty', r.qty, 'rate', r.rate,
           'taxable', r.taxable, 'gst_rate', r.gst_rate,
           'cgst', case when v_inter or r.gst_rate is null then 0 else r.tax / 2 end,
           'sgst', case when v_inter or r.gst_rate is null then 0 else r.tax - r.tax / 2 end,
           'igst', case when v_inter and r.gst_rate is not null then r.tax else 0 end,
           'amount', r.amount) order by r.n), '[]'::jsonb)
    into v_lines
    from ln r;

  -- A photo order billed by the shop's total carries a total without lines: one line without HSN or rate.
  select coalesce(sum(line_total), 0) into v_items_total from public.order_items where order_id = o.id;
  v_unitemised := greatest(o.subtotal - v_items_total, 0);
  if v_unitemised > 0 then
    v_n := jsonb_array_length(v_lines) + 1;
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'n', v_n, 'kind', 'unitemised', 'name', 'Items on the shop''s bill', 'unit_label', null, 'hsn', null, 'qty', null, 'rate', null,
      'taxable', v_unitemised, 'gst_rate', null, 'cgst', 0, 'sgst', 0, 'igst', 0, 'amount', v_unitemised));
  end if;

  -- Whatever the lines come to beyond the order's total is the discount (a coupon); a total above them is other
  -- charges (as the bill). The invoice always adds up to the order's total.
  v_gap := o.subtotal + o.delivery_fee + o.handling_fee + o.tip - o.total;
  select jsonb_build_object(
           'taxable', coalesce(sum((l->>'taxable')::bigint), 0), 'cgst', coalesce(sum((l->>'cgst')::bigint), 0),
           'sgst', coalesce(sum((l->>'sgst')::bigint), 0), 'igst', coalesce(sum((l->>'igst')::bigint), 0),
           'tax', coalesce(sum((l->>'cgst')::bigint + (l->>'sgst')::bigint + (l->>'igst')::bigint), 0),
           'items', coalesce(sum((l->>'amount')::bigint) filter (where l->>'kind' <> 'fee'), 0),
           'fees', coalesce(sum((l->>'amount')::bigint) filter (where l->>'kind' = 'fee'), 0),
           'lines', coalesce(sum((l->>'amount')::bigint), 0),
           'discount', greatest(v_gap, 0), 'other', greatest(-v_gap, 0), 'tip', o.tip, 'total', o.total)
    into v_totals
    from jsonb_array_elements(v_lines) l;
  select coalesce(jsonb_agg(jsonb_build_object('rate', x.rate, 'taxable', x.taxable, 'tax', x.tax) order by x.rate), '[]'::jsonb)
    into v_summary
    from (select (l->>'gst_rate')::numeric as rate, sum((l->>'taxable')::bigint) as taxable,
                 sum((l->>'cgst')::bigint + (l->>'sgst')::bigint + (l->>'igst')::bigint) as tax
            from jsonb_array_elements(v_lines) l where l->>'gst_rate' is not null group by 1) x;
  -- Paid (captured) by then: how and when.
  select coalesce(jsonb_agg(jsonb_build_object('provider', p.provider, 'method', p.method, 'collected_via', p.collected_via, 'amount', p.amount,
                                               'at', coalesce(p.collected_at, p.updated_at)) order by p.created_at), '[]'::jsonb)
    into v_payments
    from public.payments p
   where p.order_id = o.id and p.amount > 0 and p.status in ('captured', 'partially_refunded', 'refunded');

  insert into public.tax_invoices (order_id, store_id, fy, seq, invoice_number, invoice_date, place_of_supply, inter_state,
                                   seller, buyer, deliver_to, lines, totals, tax_summary, payments)
  values (o.id, s.id, v_fy, v_seq, v_prefix || '/' || v_fy || '/' || lpad(v_seq::text, 6, '0'), v_day, v_pos, v_inter,
          jsonb_build_object('legal_name', coalesce(s.legal_name, s.name), 'trade_name', s.name, 'address', s.address, 'gstin', s.gstin,
                             'state_code', v_seller_state, 'fssai', s.fssai_number),
          jsonb_build_object('legal_name', coalesce(nullif(v_snap->>'legal_name', ''), v_snap->>'business_name'),
                             'trade_name', v_snap->>'business_name', 'gstin', v_buyer_gstin,
                             'line', v_snap->'billing'->>'line', 'city', v_snap->'billing'->>'city', 'pincode', v_snap->'billing'->>'pincode',
                             'state_code', coalesce(nullif(v_snap->>'state_code', ''), left(v_buyer_gstin, 2))),
          jsonb_build_object('name', coalesce(v_snap->>'business_name', o.address_snapshot->>'recipient_name'),
                             'line', nullif(concat_ws(', ', nullif(trim(o.address_snapshot->>'line1'), ''), nullif(trim(o.address_snapshot->>'line2'), '')), ''),
                             'city', o.address_snapshot->>'city', 'pincode', o.address_snapshot->>'pincode', 'state', o.address_snapshot->>'state',
                             'delivered_at', o.delivered_at),
          v_lines, v_totals, v_summary, v_payments)
  returning id into v_id;
  return v_id;
end;
$$;

-- On delivery: the invoice is issued with the delivery (a problem never stops the delivery: the invoice is then
-- issued when it is first asked for). A restored order (Console 2) brings its own invoice back instead.
create or replace function core.tax_invoice_on_delivery()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('ration.restoring', true), '') = 'on' then
    return null;
  end if;
  begin
    perform core.tax_invoice_issue(new.id);
  exception when others then
    raise warning 'tax invoice for order % not issued: %', new.id, sqlerrm;
  end;
  return null;
end;
$$;
create trigger orders_tax_invoice after update of status on public.orders
  for each row when (new.status = 'delivered' and old.status is distinct from 'delivered' and new.channel = 'b2b')
  execute function core.tax_invoice_on_delivery();

-- Every delivered B2B order without an invoice gets one, in the order they were delivered (this migration, and
-- the test system after loading a test set with its triggers off). Shops without a GSTIN are left out.
create or replace function core.tax_invoices_backfill()
returns integer language plpgsql security definer set search_path = public as $$
declare
  r record;
  v_n integer := 0;
begin
  for r in select o.id from public.orders o join public.stores s on s.id = o.store_id
            where o.channel = 'b2b' and o.status = 'delivered' and s.gstin is not null
              and not exists (select 1 from public.tax_invoices t where t.order_id = o.id)
            order by o.delivered_at nulls last, o.created_at, o.id loop
    perform core.tax_invoice_issue(r.id);
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;
select core.tax_invoices_backfill();

-- The invoice as the PDF and the screens show it (names of the states, the order, the marketplace line).
create or replace function core.tax_invoice_json(p_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', t.id, 'order_id', t.order_id, 'order_number', o.order_number, 'store_id', t.store_id,
    'invoice_number', t.invoice_number, 'invoice_date', t.invoice_date, 'fy', t.fy, 'issued_at', t.issued_at,
    'standing', o.standing_order_id is not null,
    'standing_weekday', case when o.standing_order_id is not null then trim(to_char(t.invoice_date, 'Day')) end,
    'place_of_supply', jsonb_build_object('code', t.place_of_supply, 'name', core.gst_state_name(t.place_of_supply)),
    'reverse_charge', false, 'inter_state', t.inter_state,
    'seller', t.seller || jsonb_build_object('state_name', core.gst_state_name(t.seller->>'state_code')),
    'buyer', t.buyer || jsonb_build_object('state_name', core.gst_state_name(t.buyer->>'state_code')),
    'deliver_to', t.deliver_to || jsonb_build_object('delivered_at_ist',
                    to_char((t.deliver_to->>'delivered_at')::timestamptz at time zone 'Asia/Kolkata', 'FMDD Mon YYYY, FMHH12:MI am')),
    'lines', t.lines, 'totals', t.totals, 'tax_summary', t.tax_summary,
    'payments', (select coalesce(jsonb_agg(p || jsonb_build_object('at_ist', to_char((p->>'at')::timestamptz at time zone 'Asia/Kolkata', 'FMDD Mon YYYY, FMHH12:MI am'))), '[]'::jsonb)
                   from jsonb_array_elements(t.payments) p),
    -- "Made on RationMart": the platform the order was made on (whether RationMart also appears as the
    -- marketplace waits on the marketplace question).
    'made_on', coalesce((select b.name from core.brands b where b.id = o.brand_id), 'RationMart'))
    from public.tax_invoices t join public.orders o on o.id = t.order_id
   where t.id = p_id;
$$;

-- The invoice of an order (the order page's "Download tax invoice" in the app, on the website and in the
-- Console; the Edge Function tax-invoice makes the PDF from it). The buyer, support and admins, and the shop's
-- own staff. Issued now if the delivery's own try did not (see core.tax_invoice_on_delivery). Refusals:
-- NOT_FOUND, FORBIDDEN, NOT_B2B, NOT_READY (until delivered: "Tax invoice after delivery"), SELLER_GSTIN_MISSING.
create or replace function public.tax_invoice(p_order_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  o public.orders%rowtype;
begin
  select * into o from public.orders where id = p_order_id;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if public.current_role() is not null and o.user_id is distinct from auth.uid() and not public.is_support()
     and not public.is_store_member(o.store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if public.current_role() is null and auth.uid() is not null then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return core.tax_invoice_json(core.tax_invoice_issue(p_order_id));
end;
$$;

-- The shop's invoice details for its settings page (the shop's staff and admins).
create or replace function public.shop_invoice_details(p_store_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  s public.stores%rowtype;
  v_fy text := core.invoice_fy(core.ist_today());
begin
  select * into s from public.stores where id = p_store_id;
  if not found or s.kind <> 'retailer' or not public.can_work_store(p_store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'store_id', s.id, 'name', s.name, 'legal_name', s.legal_name, 'invoice_prefix', s.invoice_prefix,
    'prefix_now', coalesce((select x.prefix from public.shop_invoice_series x where x.store_id = s.id and x.fy = v_fy), core.shop_invoice_prefix(s)),
    'fy', v_fy,
    'issued_this_year', coalesce((select x.last_number from public.shop_invoice_series x where x.store_id = s.id and x.fy = v_fy), 0),
    'last_number', (select t.invoice_number from public.tax_invoices t where t.store_id = s.id order by t.issued_at desc, t.seq desc limit 1));
end;
$$;

-- Saves them. The legal name (2 to 160 characters; empty: the shop's name) and the prefix (2 to 6 capital letters
-- or digits; empty: from the shop's code). This year's series keeps the prefix it started with; a new one starts
-- on 1 April. Refusals: FORBIDDEN, BAD_LEGAL_NAME, BAD_PREFIX.
create or replace function public.set_shop_invoice_details(p_store_id uuid, p_legal_name text, p_invoice_prefix text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  s public.stores%rowtype;
  v_legal text := nullif(regexp_replace(btrim(coalesce(p_legal_name, '')), '\s+', ' ', 'g'), '');
  v_prefix text := nullif(upper(regexp_replace(coalesce(p_invoice_prefix, ''), '\s', '', 'g')), '');
begin
  select * into s from public.stores where id = p_store_id for update;
  if not found or s.kind <> 'retailer' or not public.can_work_store(p_store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if v_legal is not null and char_length(v_legal) not between 2 and 160 then
    raise exception 'BAD_LEGAL_NAME' using errcode = 'P0001';
  end if;
  if v_prefix is not null and v_prefix !~ '^[A-Z0-9]{2,6}$' then
    raise exception 'BAD_PREFIX' using errcode = 'P0001';
  end if;
  update public.stores set legal_name = v_legal, invoice_prefix = v_prefix where id = p_store_id;
  return public.shop_invoice_details(p_store_id);
end;
$$;

-- The PDFs the Edge Function hands to the customer app (a link that works for 5 minutes): a private bucket,
-- written and read only with the service key (no policies). Nothing is kept on the phone.
do $$
begin
  if to_regclass('storage.buckets') is null then
    raise notice 'storage schema not present; tax-invoices bucket not created';
    return;
  end if;
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('tax-invoices', 'tax-invoices', false, 5242880, array['application/pdf'])
  on conflict (id) do update set public = false;
end $$;

-- ---------------------------------------------------------------------------------------------
-- 2. Reports > Store scorecard: the B2B shops
-- ---------------------------------------------------------------------------------------------
alter table public.scorecard_targets drop constraint scorecard_targets_key_check;
alter table public.scorecard_targets drop constraint scorecard_targets_check;
alter table public.scorecard_targets drop constraint scorecard_targets_check1;
alter table public.scorecard_targets
  add constraint scorecard_targets_key_check check (key in ('packing_minutes', 'on_time_pct', 'fill_pct', 'check_pct', 'wastage_pct', 'cash_diff', 'busy_pauses',
                                                            'b2b_confirm_minutes', 'b2b_fill_pct', 'b2b_on_time_pct', 'b2b_standing_pct', 'b2b_cancelled_pct')),
  -- Lower is better for packing time, wastage, cash differences, busy pauses, the confirm time and cancellations.
  add constraint scorecard_targets_check check (case when key in ('packing_minutes', 'wastage_pct', 'cash_diff', 'busy_pauses', 'b2b_confirm_minutes', 'b2b_cancelled_pct')
                                                     then amber >= target else amber <= target end),
  add constraint scorecard_targets_check1 check (key not in ('on_time_pct', 'fill_pct', 'check_pct', 'b2b_fill_pct', 'b2b_on_time_pct', 'b2b_standing_pct', 'b2b_cancelled_pct')
                                                 or target <= 100);
-- The board's starting targets: confirm within 30 min, 97 % filled, 95 % on time in the receiving hours, 98 % of
-- standing orders came, at most 1 % cancelled by the shop.
insert into public.scorecard_targets (key, target, amber) values
  ('b2b_confirm_minutes', 30, 45), ('b2b_fill_pct', 97, 95), ('b2b_on_time_pct', 95, 90), ('b2b_standing_pct', 98, 95), ('b2b_cancelled_pct', 1, 2)
on conflict (key) do nothing;

create or replace function core.scorecard_lower_better(p_key text)
returns boolean language sql immutable as $$
  select p_key in ('packing_minutes', 'wastage_pct', 'cash_diff', 'busy_pauses', 'b2b_confirm_minutes', 'b2b_cancelled_pct');
$$;

-- As 0142, the B2B shops' five targets after the stores' seven.
create or replace function core.report_levels()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'morning', (select jsonb_agg(jsonb_build_object('key', m.key, 'level', m.level, 'below', core.morning_below(m.key), 'updated_at', m.updated_at,
                                                    'updated_by_name', (select coalesce(p.full_name, p.phone) from public.profiles p where p.id = m.updated_by))
                                 order by array_position(array['orders', 'sales', 'true_profit', 'on_time', 'problems', 'new_customers', 'returning_customers', 'avg_basket', 'wastage'], m.key))
                  from public.morning_levels m),
    'scorecard', (select jsonb_agg(jsonb_build_object('key', t.key, 'target', t.target, 'amber', t.amber, 'lower_better', core.scorecard_lower_better(t.key),
                                                      'b2b', t.key like 'b2b\_%', 'updated_at', t.updated_at,
                                                      'updated_by_name', (select coalesce(p.full_name, p.phone) from public.profiles p where p.id = t.updated_by))
                                   order by array_position(array['packing_minutes', 'on_time_pct', 'fill_pct', 'check_pct', 'wastage_pct', 'cash_diff', 'busy_pauses',
                                                                 'b2b_confirm_minutes', 'b2b_fill_pct', 'b2b_on_time_pct', 'b2b_standing_pct', 'b2b_cancelled_pct'], t.key))
                    from public.scorecard_targets t));
$$;

-- As 0142, with the B2B percentages kept at 100 or below.
create or replace function public.admin_set_scorecard_target(p_key text, p_target numeric, p_amber numeric)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.scorecard_targets where key = p_key) then
    raise exception 'UNKNOWN_VALUE' using errcode = 'P0001';
  end if;
  if p_target is null or p_amber is null or p_target < 0 or p_amber < 0 or p_target > 100000000 or p_amber > 100000000
     or (p_key in ('on_time_pct', 'fill_pct', 'check_pct', 'b2b_fill_pct', 'b2b_on_time_pct', 'b2b_standing_pct', 'b2b_cancelled_pct') and (p_target > 100 or p_amber > 100))
     or (core.scorecard_lower_better(p_key) and p_amber < p_target)
     or (not core.scorecard_lower_better(p_key) and p_amber > p_target) then
    raise exception 'BAD_VALUE' using errcode = 'P0001';
  end if;
  update public.scorecard_targets set target = p_target, amber = p_amber, updated_by = auth.uid(), updated_at = now()
   where key = p_key and (target, amber) is distinct from (p_target, p_amber);
  return public.admin_report_levels();
end;
$$;

-- Minutes from placed to the shop's answer (accepted, or changes sent to the business): the first event after
-- "awaiting confirmation" other than a cancellation. A shop that accepts at once answers when the order is made.
create or replace function core.b2b_confirm_minutes(p_order_id uuid, p_created timestamptz)
returns numeric language sql stable security definer set search_path = public as $$
  select extract(epoch from min(e.created_at) - p_created) / 60
    from public.order_events e
   where e.order_id = p_order_id and e.status not in ('awaiting_confirmation', 'cancelled', 'refunded');
$$;

-- As 0142 for the stores; besides them 'shops': the B2B shops (stores of kind retailer), one card each, with
-- their own five measures per India week (Monday to Sunday), oldest first:
--   b2b_confirm_minutes  the median minutes from placed to the shop's answer (shops that accept at once: 0),
--                        orders placed that week that were answered
--   b2b_fill_pct         order lines delivered as ordered after the shop's review (not reduced, removed or
--                        replaced), of the lines ordered, orders delivered that week
--   b2b_on_time_pct      delivered inside the business's chosen time (inside its receiving hours), of the orders
--                        delivered that week with a chosen time
--   b2b_standing_pct     of the week's standing order days that were due (not skipped by the business), those
--                        whose order was delivered
--   b2b_cancelled_pct    orders placed that week the shop cancelled (its staff, or not answered in time), of the
--                        orders placed that week
-- Rows that follow an order pass Console 2's lists (a due standing day without an order: only without p_only).
-- A store id gives that store's card, a shop's id that shop's.
create or replace function public.report_store_scorecard_core(p_weeks integer default 8, p_store_id uuid default null,
                                                              p_exclude uuid[] default null, p_only uuid[] default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_weeks integer := greatest(1, least(coalesce(p_weeks, 8), 26));
  v_monday date := (date_trunc('week', core.ist_today()::timestamp))::date;  -- this week's Monday: the last whole week ends the day before
  v_lists boolean := p_exclude is not null or p_only is not null;
  v_stores jsonb;
  v_shops jsonb;
begin
  with wk as (
    select (v_monday - 7 * g)::date as ws, core.ist_day_start((v_monday - 7 * g)::date) as wf, core.ist_day_start((v_monday - 7 * g + 7)::date) as wt
      from generate_series(1, v_weeks) g
  ), st as (
    select s.id, s.name, s.code, s.kind from public.stores s
     where s.kind in ('dark_store', 'godown') and (p_store_id is null or s.id = p_store_id)
  ), d as (
    select o.id, o.store_id, o.channel, o.created_at, o.delivered_at, coalesce(o.promised_at, o.slot_end) as due, wk.ws
      from public.orders o join wk on o.delivered_at >= wk.wf and o.delivered_at < wk.wt
     where o.status = 'delivered' and o.store_id in (select id from st) and public.report_order_passes(o.id, p_exclude, p_only)
  ), pk as (
    select x.store_id, x.ws, percentile_cont(0.5) within group (order by extract(epoch from x.ready_at - x.start_at) / 60) as med
      from (select d.store_id, d.ws,
                   (select min(e.created_at) from public.order_events e where e.order_id = d.id and e.status = 'ready') as ready_at,
                   case when d.channel = 'ten_min' then d.created_at
                        else coalesce((select min(e.created_at) from public.order_events e where e.order_id = d.id and e.status = 'packing'), d.created_at) end as start_at
              from d) x
     where x.ready_at is not null and x.ready_at >= x.start_at
     group by 1, 2
  ), ot as (
    select d.store_id, d.ws, count(*) as orders, count(*) filter (where d.due is not null) as timed,
           count(*) filter (where d.due is not null and d.delivered_at <= d.due) as on_time
      from d group by 1, 2
  ), fl as (
    select d.store_id, d.ws, count(*) filter (where i.substitute_for is null) as lines,
           count(*) filter (where i.substitute_for is null and i.change is null) as as_ordered,
           coalesce(sum(i.line_total), 0) as sales
      from d join public.order_items i on i.order_id = d.id
     group by 1, 2
  ), ck as (
    select l.store_id, wk.ws, count(*) as checks, count(*) filter (where l.outcome = 'matched') as matched
      from public.order_check_log l join wk on l.at >= wk.wf and l.at < wk.wt
     where l.store_id in (select id from st) and l.how in ('scan', 'camera', 'typed') and l.outcome in ('matched', 'wrong_item', 'too_many')
       and public.report_order_passes(l.order_id, p_exclude, p_only)
     group by 1, 2
  ), ws as (
    select t.store_id, wk.ws, sum(t.quantity * coalesce(c.last_unit_cost, 0)) as value
      from public.throw_outs t join wk on t.recorded_at >= wk.wf and t.recorded_at < wk.wt
      left join public.inventory_costs c on c.store_id = t.store_id and c.product_id = t.product_id
     where t.store_id in (select id from st) and p_only is null
     group by 1, 2
  ), cash_in as (
    select o.store_id, wk.ws, sum(p.amount) as amount
      from public.payments p join public.orders o on o.id = p.order_id join wk on p.collected_at >= wk.wf and p.collected_at < wk.wt
     where p.provider = 'cod' and p.collected_via = 'cash' and o.store_id in (select id from st) and not v_lists
     group by 1, 2
  ), cash_out as (
    select h.store_id, wk.ws, sum(h.amount) as amount
      from public.cash_handovers h join wk on h.created_at >= wk.wf and h.created_at < wk.wt
     where h.store_id in (select id from st) and not v_lists
     group by 1, 2
  ), bp as (
    select b.store_id, wk.ws, count(*) as pauses
      from public.store_busy_log b join wk on b.at >= wk.wf and b.at < wk.wt
     where b.store_id in (select id from st) and p_only is null
       and b.to_state in ('paused_busy', 'paused_no_riders') and b.from_state not in ('paused_busy', 'paused_no_riders')
     group by 1, 2
  ), cells as (
    select st.id as store_id, wk.ws, coalesce(ot.orders, 0) as orders,
           round(pk.med::numeric, 1) as packing_minutes,
           case when ot.timed > 0 then round(ot.on_time * 100.0 / ot.timed, 1) end as on_time_pct,
           case when fl.lines > 0 then round(fl.as_ordered * 100.0 / fl.lines, 1) end as fill_pct,
           case when ck.checks > 0 then round(ck.matched * 100.0 / ck.checks, 1) end as check_pct,
           case when p_only is not null then null
                when coalesce(fl.sales, 0) > 0 then round(coalesce(ws.value, 0) * 100.0 / fl.sales, 2)
                when coalesce(ws.value, 0) > 0 then null end as wastage_pct,
           coalesce(ws.value, 0) as wastage,
           case when v_lists then null else abs(coalesce(cash_in.amount, 0) - coalesce(cash_out.amount, 0)) end as cash_diff,
           case when p_only is not null or st.kind <> 'dark_store' then null else coalesce(bp.pauses, 0) end as busy_pauses
      from st cross join wk
      left join pk on pk.store_id = st.id and pk.ws = wk.ws
      left join ot on ot.store_id = st.id and ot.ws = wk.ws
      left join fl on fl.store_id = st.id and fl.ws = wk.ws
      left join ck on ck.store_id = st.id and ck.ws = wk.ws
      left join ws on ws.store_id = st.id and ws.ws = wk.ws
      left join cash_in on cash_in.store_id = st.id and cash_in.ws = wk.ws
      left join cash_out on cash_out.store_id = st.id and cash_out.ws = wk.ws
      left join bp on bp.store_id = st.id and bp.ws = wk.ws
  ), last_week as (
    select c.*, m.key, (to_jsonb(c)->>m.key)::numeric as value, core.scorecard_status(m.key, (to_jsonb(c)->>m.key)::numeric) as status
      from cells c cross join (select unnest(array['packing_minutes', 'on_time_pct', 'fill_pct', 'check_pct', 'wastage_pct', 'cash_diff', 'busy_pauses']) as key) m
     where c.ws = v_monday - 7
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'store_id', st.id, 'name', st.name, 'code', st.code, 'kind', st.kind,
      'weeks', (select jsonb_agg(jsonb_build_object('week_start', c.ws, 'orders', c.orders, 'packing_minutes', c.packing_minutes,
                                                    'on_time_pct', c.on_time_pct, 'fill_pct', c.fill_pct, 'check_pct', c.check_pct,
                                                    'wastage_pct', c.wastage_pct, 'wastage', c.wastage, 'cash_diff', c.cash_diff, 'busy_pauses', c.busy_pauses)
                                 order by c.ws) from cells c where c.store_id = st.id),
      'last', (select jsonb_object_agg(l.key, jsonb_build_object('value', l.value, 'status', l.status)) from last_week l where l.store_id = st.id),
      'counts', (select jsonb_build_object('green', count(*) filter (where l.status = 'green'), 'amber', count(*) filter (where l.status = 'amber'),
                                           'red', count(*) filter (where l.status = 'red')) from last_week l where l.store_id = st.id))
      order by st.kind desc, st.name), '[]'::jsonb)
    into v_stores
    from st;

  -- The B2B shops (0155).
  with wk as (
    select (v_monday - 7 * g)::date as ws, core.ist_day_start((v_monday - 7 * g)::date) as wf, core.ist_day_start((v_monday - 7 * g + 7)::date) as wt
      from generate_series(1, v_weeks) g
  ), sh as (
    select s.id, s.name, s.code, s.delivery_mode, s.order_mode from public.stores s
     where s.kind = 'retailer' and (p_store_id is null or s.id = p_store_id)
  ), placed as (
    select o.id, o.store_id, o.created_at, o.status, wk.ws
      from public.orders o join wk on o.created_at >= wk.wf and o.created_at < wk.wt
     where o.channel = 'b2b' and o.store_id in (select id from sh) and public.report_order_passes(o.id, p_exclude, p_only)
  ), cf as (
    select p.store_id, p.ws, percentile_cont(0.5) within group (order by greatest(m.mins, 0)) as med
      from placed p cross join lateral (select core.b2b_confirm_minutes(p.id, p.created_at) as mins) m
     where m.mins is not null
     group by 1, 2
  ), cx as (
    select p.store_id, p.ws, count(*) as placed,
           count(*) filter (where p.status = 'cancelled' and exists (
             select 1 from public.order_events e
              where e.order_id = p.id and e.status = 'cancelled'
                and (public.is_store_member_of(e.actor_id, p.store_id)
                     -- Not answered in time: cancelled while it still awaited the shop, by no one.
                     or (e.actor_id is null and not exists (select 1 from public.order_events e2 where e2.order_id = p.id and e2.created_at < e.created_at
                                                              and e2.status not in ('awaiting_confirmation', 'cancelled')))))) as by_shop
      from placed p group by 1, 2
  ), dl as (
    select o.id, o.store_id, o.delivered_at, o.deliver_from, o.deliver_to, wk.ws
      from public.orders o join wk on o.delivered_at >= wk.wf and o.delivered_at < wk.wt
     where o.channel = 'b2b' and o.status = 'delivered' and o.store_id in (select id from sh) and public.report_order_passes(o.id, p_exclude, p_only)
  ), bfl as (
    select dl.store_id, dl.ws, count(*) filter (where i.substitute_for is null) as lines,
           count(*) filter (where i.substitute_for is null and i.change is null) as as_ordered
      from dl join public.order_items i on i.order_id = dl.id
     group by 1, 2
  ), bot as (
    select dl.store_id, dl.ws, count(*) as delivered, count(*) filter (where dl.deliver_to is not null) as timed,
           count(*) filter (where dl.deliver_to is not null and dl.delivered_at >= dl.deliver_from and dl.delivered_at <= dl.deliver_to) as on_time
      from dl group by 1, 2
  ), sd as (
    select so.store_id, wk.ws, count(*) as due,
           count(*) filter (where o.status = 'delivered') as came
      from public.standing_order_days d
      join public.standing_orders so on so.id = d.standing_order_id
      join wk on d.on_date >= wk.ws and d.on_date < wk.ws + 7
      left join public.orders o on o.id = d.order_id
     where so.store_id in (select id from sh) and not d.skipped
       and (d.order_id is not null or d.made_at is not null or d.problem is not null)
       and (case when d.order_id is not null then public.report_order_passes(d.order_id, p_exclude, p_only) else p_only is null end)
     group by 1, 2
  ), cells as (
    select sh.id as store_id, wk.ws, coalesce(cx.placed, 0) as orders, coalesce(bot.delivered, 0) as delivered,
           round(cf.med::numeric, 1) as b2b_confirm_minutes,
           case when bfl.lines > 0 then round(bfl.as_ordered * 100.0 / bfl.lines, 1) end as b2b_fill_pct,
           case when bot.timed > 0 then round(bot.on_time * 100.0 / bot.timed, 1) end as b2b_on_time_pct,
           case when sd.due > 0 then round(sd.came * 100.0 / sd.due, 1) end as b2b_standing_pct,
           case when cx.placed > 0 then round(cx.by_shop * 100.0 / cx.placed, 1) end as b2b_cancelled_pct
      from sh cross join wk
      left join cf on cf.store_id = sh.id and cf.ws = wk.ws
      left join cx on cx.store_id = sh.id and cx.ws = wk.ws
      left join bfl on bfl.store_id = sh.id and bfl.ws = wk.ws
      left join bot on bot.store_id = sh.id and bot.ws = wk.ws
      left join sd on sd.store_id = sh.id and sd.ws = wk.ws
  ), last_week as (
    select c.*, m.key, (to_jsonb(c)->>m.key)::numeric as value, core.scorecard_status(m.key, (to_jsonb(c)->>m.key)::numeric) as status
      from cells c cross join (select unnest(array['b2b_confirm_minutes', 'b2b_fill_pct', 'b2b_on_time_pct', 'b2b_standing_pct', 'b2b_cancelled_pct']) as key) m
     where c.ws = v_monday - 7
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'store_id', sh.id, 'name', sh.name, 'code', sh.code, 'kind', 'retailer', 'delivery_mode', sh.delivery_mode, 'order_mode', sh.order_mode,
      'weeks', (select jsonb_agg(jsonb_build_object('week_start', c.ws, 'orders', c.orders, 'delivered', c.delivered,
                                                    'b2b_confirm_minutes', c.b2b_confirm_minutes, 'b2b_fill_pct', c.b2b_fill_pct,
                                                    'b2b_on_time_pct', c.b2b_on_time_pct, 'b2b_standing_pct', c.b2b_standing_pct,
                                                    'b2b_cancelled_pct', c.b2b_cancelled_pct)
                                 order by c.ws) from cells c where c.store_id = sh.id),
      'last', (select jsonb_object_agg(l.key, jsonb_build_object('value', l.value, 'status', l.status)) from last_week l where l.store_id = sh.id),
      'counts', (select jsonb_build_object('green', count(*) filter (where l.status = 'green'), 'amber', count(*) filter (where l.status = 'amber'),
                                           'red', count(*) filter (where l.status = 'red')) from last_week l where l.store_id = sh.id))
      order by sh.name), '[]'::jsonb)
    into v_shops
    from sh;

  return jsonb_build_object(
    'weeks', (select jsonb_agg((v_monday - 7 * g)::date order by g desc) from generate_series(1, v_weeks) g),
    'to', v_monday - 1,
    'lists', v_lists,
    'targets', core.report_levels()->'scorecard',
    'stores', v_stores,
    'shops', v_shops);
end;
$$;

-- Whether a person is on a shop's staff (the scorecard's "cancelled by the shop").
create or replace function public.is_store_member_of(p_user_id uuid, p_store_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select p_user_id is not null and exists (select 1 from public.store_members where store_id = p_store_id and user_id = p_user_id);
$$;

-- ---------------------------------------------------------------------------------------------
-- 3. Reports > What-if: B2B
-- ---------------------------------------------------------------------------------------------
update public.ai_features
   set purpose = 'Tries a change (delivery values and minimums, extra riders at certain hours, a new store''s area, a price change on a group of items, and for B2B its minimum and delivery, prices of a group of items and the standing orders'' share) on a simulation of the test set''s customers and businesses and shows the likely results as ranges (orders, average basket, profit, on time; for B2B the shops'' sales, our money from B2B "not yet"). Nothing changes for real customers: "Use this value" sends a tried value to Pricing and margins only after an admin says yes in the confirmation box, through Pricing and margins'' own function, logged under that admin.'
 where key = 'what_if';

insert into public.whatif_assumptions (key, value, seed, source, seed_source, sort) values
  -- Businesses that order from a B2B shop's area (a starting guess; the board's Kondapur 110): per shop, or this.
  ('b2b_businesses_per_area', '{"shop": 100, "stores": {}}', '{"shop": 100, "stores": {}}', 'judgement', 'judgement', 300),
  -- Orders a business places a week, by its type (the starting profiles per type: tiffin centres 2, restaurants
  -- 1.5, kirana 1, the others 1; an office pantry about every second week).
  ('b2b_orders_per_week', '{"kirana": 1, "restaurant": 1.5, "tiffin": 2, "bakery": 1.5, "tea_cafe": 1, "caterer": 1, "hostel_pg": 1, "office_pantry": 0.5, "other": 1}',
   '{"kirana": 1, "restaurant": 1.5, "tiffin": 2, "bakery": 1.5, "tea_cafe": 1, "caterer": 1, "hostel_pg": 1, "office_pantry": 0.5, "other": 1}', 'judgement', 'judgement', 310),
  -- Half the business orders between these (paise): the test set's business patterns, about ₹6,500 on average.
  ('basket_b2b', '{"low": 250000, "high": 1200000}', '{"low": 250000, "high": 1200000}', 'test_set', 'test_set', 320),
  -- The share of Business orders that come from standing orders (%).
  ('standing_share', '30', '30', 'judgement', 'judgement', 330)
on conflict (key) do nothing;

-- As 0142, with the B2B shops (their minimum and delivery fee: Pricing and margins' b2b values, or the shop's own
-- when it delivers itself), the real B2B figures (the type mix of the saved businesses, B2B orders and the
-- standing orders' share in the last 28 days) and the groups of items with their share of B2B sales.
create or replace function public.admin_whatif_inputs()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_28 timestamptz := core.ist_day_start(core.ist_today() - 28);
  v_90 timestamptz := core.ist_day_start(core.ist_today() - 90);
  v_today timestamptz := core.ist_day_start(core.ist_today());
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'open', public.ai_feature_open('what_if'),
    'assumptions', (select jsonb_agg(jsonb_build_object('key', a.key, 'value', a.value, 'seed', a.seed, 'source', a.source, 'seed_source', a.seed_source,
                                                        'updated_at', a.updated_at,
                                                        'updated_by_name', (select coalesce(p.full_name, p.phone) from public.profiles p where p.id = a.updated_by))
                                     order by a.sort) from public.whatif_assumptions a),
    'real', jsonb_build_object(
      'rider_pay', (select jsonb_build_object('per_drop', r.own_per_drop, 'per_km', r.own_per_km, 'minimum', r.own_minimum,
                                              'company_per_drop', r.company_per_drop, 'company_per_km', r.company_per_km)
                      from public.rider_pay_rates r where r.id),
      'bag_fee', core.pricing_value('shared.bag_fee', null),
      'bag_cost', core.pricing_value('shared.bag_cost', null),
      'fees', jsonb_build_object(
        'ten_min', jsonb_build_object('min_order', core.pricing_value('ten_min.min_order', null), 'small_cart_fee', core.pricing_value('ten_min.small_cart_fee', null),
                                      'small_cart_below', core.pricing_value('ten_min.small_cart_below', null), 'delivery_fee', core.pricing_value('ten_min.delivery_fee', null),
                                      'free_delivery_from', core.pricing_value('ten_min.free_delivery_from', null)),
        'two_day', jsonb_build_object('min_order', core.pricing_value('two_day.min_order', null), 'small_cart_fee', core.pricing_value('two_day.small_cart_fee', null),
                                      'small_cart_below', core.pricing_value('two_day.small_cart_below', null), 'delivery_fee', core.pricing_value('two_day.delivery_fee', null),
                                      'free_delivery_from', core.pricing_value('two_day.free_delivery_from', null)),
        'b2b', jsonb_build_object('min_order', core.pricing_value('b2b.min_order', null), 'small_cart_fee', 0, 'small_cart_below', 0,
                                  'delivery_fee', core.pricing_value('b2b.delivery_fee', null), 'free_delivery_from', core.pricing_value('b2b.free_delivery_from', null))),
      -- Cost prices: items with a goods-received cost, and the margin on what sold in the last 28 days where the cost was known.
      'cost_items', (select count(distinct c.product_id) from public.inventory_costs c),
      'costed_lines', (select count(*) from public.orders o join public.order_items i on i.order_id = o.id join public.order_item_costs c on c.order_item_id = i.id
                        where o.status = 'delivered' and o.delivered_at >= v_28 and o.delivered_at < v_today),
      'margin_pct', (select case when sum(i.line_total) > 0 then round((sum(i.line_total) - sum(c.unit_cost * i.quantity)) * 100.0 / sum(i.line_total), 1) end
                       from public.orders o join public.order_items i on i.order_id = o.id join public.order_item_costs c on c.order_item_id = i.id
                      where o.status = 'delivered' and o.delivered_at >= v_28 and o.delivered_at < v_today and c.unit_cost is not null),
      'market_prices', (select count(distinct m.commodity) from public.market_prices m where m.price_date >= core.ist_today() - 30),
      'market_prices_on', (select max(m.price_date) from public.market_prices m),
      -- 0155: B2B. The saved businesses by type (the mix the What-if weighs the orders a week with), and B2B
      -- orders delivered in the last 28 days with the share that came from standing orders.
      'b2b', jsonb_build_object(
        'types', coalesce((select jsonb_object_agg(x.t, x.n) from (select business_type as t, count(*) as n from public.business_profiles
                                                                   where business_type is not null group by 1) x), '{}'::jsonb),
        'orders_28d', (select count(*) from public.orders o where o.channel = 'b2b' and o.status = 'delivered' and o.delivered_at >= v_28 and o.delivered_at < v_today),
        'avg_order_28d', (select round(avg(o.total - o.tip)) from public.orders o where o.channel = 'b2b' and o.status = 'delivered' and o.delivered_at >= v_28 and o.delivered_at < v_today),
        'standing_pct_28d', (select case when count(*) > 0 then round(count(*) filter (where o.standing_order_id is not null) * 100.0 / count(*), 1) end
                               from public.orders o where o.channel = 'b2b' and o.status = 'delivered' and o.delivered_at >= v_28 and o.delivered_at < v_today))),
    'stores', coalesce((select jsonb_agg(jsonb_build_object(
        'id', s.id, 'name', s.name, 'code', s.code, 'kind', s.kind,
        'section', case s.kind when 'dark_store' then 'ten_min' else 'two_day' end,
        'fees', jsonb_build_object(
          'min_order', core.pricing_value(case s.kind when 'dark_store' then 'ten_min' else 'two_day' end || '.min_order', s.id),
          'small_cart_fee', core.pricing_value(case s.kind when 'dark_store' then 'ten_min' else 'two_day' end || '.small_cart_fee', s.id),
          'small_cart_below', core.pricing_value(case s.kind when 'dark_store' then 'ten_min' else 'two_day' end || '.small_cart_below', s.id),
          'delivery_fee', core.pricing_value(case s.kind when 'dark_store' then 'ten_min' else 'two_day' end || '.delivery_fee', s.id),
          'free_delivery_from', core.pricing_value(case s.kind when 'dark_store' then 'ten_min' else 'two_day' end || '.free_delivery_from', s.id)),
        -- Real orders, the last 28 days (they replace the assumptions after launch).
        'orders_28d', (select count(*) from public.orders o where o.store_id = s.id and o.status = 'delivered' and o.delivered_at >= v_28 and o.delivered_at < v_today),
        'avg_basket_28d', (select round(avg(o.total - o.tip)) from public.orders o where o.store_id = s.id and o.status = 'delivered' and o.delivered_at >= v_28 and o.delivered_at < v_today))
        order by s.kind desc, s.name)
      from public.stores s where s.kind in ('dark_store', 'godown')), '[]'::jsonb),
    -- 0155: the B2B shops. self_delivery: the shop delivers itself and keeps its own minimum and fee (a tried B2B
    -- minimum or delivery fee changes only our own deliveries).
    'b2b_shops', coalesce((select jsonb_agg(jsonb_build_object(
        'id', s.id, 'name', s.name, 'code', s.code, 'kind', 'retailer', 'section', 'b2b',
        'self_delivery', coalesce((r->>'self_delivery')::boolean, false),
        'fees', jsonb_build_object('min_order', coalesce((r->>'min_order')::bigint, 0), 'small_cart_fee', 0, 'small_cart_below', 0,
                                   'delivery_fee', coalesce((r->>'delivery_fee')::bigint, 0), 'free_delivery_from', coalesce((r->>'free_delivery_from')::bigint, 0)),
        'orders_28d', (select count(*) from public.orders o where o.store_id = s.id and o.status = 'delivered' and o.delivered_at >= v_28 and o.delivered_at < v_today),
        'avg_basket_28d', (select round(avg(o.total - o.tip)) from public.orders o where o.store_id = s.id and o.status = 'delivered' and o.delivered_at >= v_28 and o.delivered_at < v_today))
        order by s.name)
      from public.stores s cross join lateral (select core.fee_rules(s.id) as r) f where s.kind = 'retailer'), '[]'::jsonb),
    -- Groups of items for a price change: the top two levels of the catalogue with their share of item
    -- sales in the last 90 days (null: nothing sold, the assumption group_share is used); b2b_share: of B2B sales.
    'categories', coalesce((
      with sold as (
        select p.category_id, sum(i.line_total) as v, sum(i.line_total) filter (where o.channel = 'b2b') as b
          from public.orders o join public.order_items i on i.order_id = o.id join public.products p on p.id = i.product_id
         where o.status = 'delivered' and o.delivered_at >= v_90 and o.delivered_at < v_today
         group by 1
      ), tot as (select sum(v) as t, sum(b) as tb from sold)
      select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'parent_name', pc.name,
                                          'share', case when (select t from tot) > 0
                                                        then round(coalesce((select sum(sold.v) from sold join public.categories c2 on c2.id = sold.category_id
                                                                              where c2.id = c.id or c2.parent_id = c.id), 0) * 100.0 / (select t from tot), 1) end,
                                          'b2b_share', case when (select tb from tot) > 0
                                                            then round(coalesce((select sum(sold.b) from sold join public.categories c2 on c2.id = sold.category_id
                                                                                  where c2.id = c.id or c2.parent_id = c.id), 0) * 100.0 / (select tb from tot), 1) end)
                       order by coalesce(pc.sort_order, c.sort_order), pc.name nulls first, c.sort_order, c.name)
        from public.categories c left join public.categories pc on pc.id = c.parent_id
       where c.is_active and c.owner_store_id is null and (c.parent_id is null or pc.parent_id is null)), '[]'::jsonb));
end;
$$;

-- As 0142, with the B2B assumptions: businesses per shop's area (a number, and per shop), orders a week by type
-- of business (the nine types, numbers up to 50), the business order size (low below high) and the standing
-- orders' share (up to 100 %).
create or replace function public.admin_whatif_set_assumptions(p_values jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  k text;
  v jsonb;
  a public.whatif_assumptions%rowtype;
  v_area_keys constant text[] := array['customers_per_area', 'b2b_businesses_per_area'];
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_values) is distinct from 'object' then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  for k, v in select * from jsonb_each(p_values) loop
    select * into a from public.whatif_assumptions where key = k;
    if not found then
      raise exception 'UNKNOWN_VALUE' using errcode = 'P0001';
    end if;
    if jsonb_typeof(v) <> jsonb_typeof(a.seed)
       or (jsonb_typeof(v) = 'number' and (v::numeric < 0 or v::numeric > 100000000))
       or (jsonb_typeof(v) = 'array' and (jsonb_array_length(v) <> jsonb_array_length(a.seed)
                                         or exists (select 1 from jsonb_array_elements(v) e where jsonb_typeof(e) <> 'number' or e::numeric < 0)))
       or (jsonb_typeof(v) = 'object' and not (k = any (v_area_keys))
           and ((select array_agg(x order by x) from jsonb_object_keys(v) x) is distinct from (select array_agg(x order by x) from jsonb_object_keys(a.seed) x)
                or exists (select 1 from jsonb_each(v) e where jsonb_typeof(e.value) <> 'number' or e.value::numeric < 0)))
       or (k = 'customers_per_area' and (jsonb_typeof(v->'dark_store') is distinct from 'number' or jsonb_typeof(v->'godown') is distinct from 'number'
                                         or jsonb_typeof(coalesce(v->'stores', '{}')) <> 'object'
                                         or exists (select 1 from jsonb_each(coalesce(v->'stores', '{}')) e where jsonb_typeof(e.value) <> 'number' or e.value::numeric < 0)))
       or (k = 'b2b_businesses_per_area' and (jsonb_typeof(v->'shop') is distinct from 'number' or (v->>'shop')::numeric < 0
                                              or jsonb_typeof(coalesce(v->'stores', '{}')) <> 'object'
                                              or exists (select 1 from jsonb_each(coalesce(v->'stores', '{}')) e where jsonb_typeof(e.value) <> 'number' or e.value::numeric < 0)))
       or (k in ('fee_sensitivity', 'minimum_top_up', 'small_cart_top_up', 'group_share', 'on_time_base', 'bag_share', 'item_margin_pct', 'late_loss', 'standing_share')
           and v::numeric > 100)
       or (k in ('free_delivery_pull') and (v->>'share')::numeric > 100)
       or (k = 'b2b_orders_per_week' and exists (select 1 from jsonb_each(v) e where e.value::numeric > 50))
       or (k in ('basket_ten_min', 'basket_two_day', 'basket_b2b') and ((v->>'low')::numeric <= 0 or (v->>'high')::numeric <= (v->>'low')::numeric)) then
      raise exception 'BAD_VALUE:%', k using errcode = 'P0001';
    end if;
    update public.whatif_assumptions set value = v, source = 'owner', updated_by = auth.uid(), updated_at = now()
     where key = k and value is distinct from v;
  end loop;
  return public.admin_whatif_inputs();
end;
$$;

-- As 0142; a B2B try with a minimum or a delivery fee can be used too (Pricing and margins' b2b values).
create or replace function public.admin_whatif_mark_used(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  a public.ai_recommendations%rowtype;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into a from public.ai_recommendations where id = p_id and feature = 'what_if';
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if a.input_summary->'change'->>'type' is distinct from 'fees'
     and not (a.input_summary->'change'->>'type' = 'b2b'
              and (a.input_summary->'change'->'values' ? 'min_order' or a.input_summary->'change'->'values' ? 'delivery_fee')) then
    raise exception 'NOT_A_PRICE' using errcode = 'P0001';
  end if;
  update public.ai_recommendations set status = 'accepted', decided_by = auth.uid(), decided_at = now(),
         decision_note = 'Used in Pricing and margins'
   where id = p_id and status = 'pending';
  return core.whatif_run_json(p_id);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 4. How the figures are worked out
-- ---------------------------------------------------------------------------------------------
insert into public.metric_definitions (key, name, definition) values
  ('scorecard_b2b_confirm', 'Confirm time (B2B shops)', 'Median minutes from a Business order placed to the shop''s answer (accepted, or changes sent to the business), for the orders placed that week. A shop that accepts at once counts 0.'),
  ('scorecard_b2b_fill', 'Fill rate (B2B shops)', 'Order lines delivered as ordered after the shop''s review (not reduced, removed or replaced), of the lines ordered, for the Business orders delivered that week.'),
  ('scorecard_b2b_on_time', 'On time in receiving hours', 'Business orders delivered inside the time the business chose (always inside its receiving hours), of those delivered that week with a chosen time.'),
  ('scorecard_b2b_standing', 'Standing orders that came', 'Of the week''s standing order days that were due (not skipped by the business), those whose order was delivered.'),
  ('scorecard_b2b_cancelled', 'Cancelled by the shop', 'Business orders placed that week that the shop cancelled (its staff, or not answered in time), of the Business orders placed that week.')
on conflict (key) do update set name = excluded.name, definition = excluded.definition;

-- ---------------------------------------------------------------------------------------------
-- 5. Grants (as in 0062: nothing without a login; cores only for the database owner)
-- ---------------------------------------------------------------------------------------------
revoke execute on function core.gst_state_name(text), core.invoice_fy(date), core.shop_invoice_prefix(public.stores), core.tax_invoice_issue(uuid),
  core.tax_invoice_on_delivery(), core.tax_invoices_backfill(), core.tax_invoice_json(uuid), core.b2b_confirm_minutes(uuid, timestamptz),
  core.scorecard_lower_better(text), core.report_levels()
  from public, anon, authenticated, service_role;
revoke execute on function public.report_store_scorecard_core(integer, uuid, uuid[], uuid[]), public.is_store_member_of(uuid, uuid)
  from public, anon, authenticated, service_role;
revoke execute on function public.tax_invoice(uuid), public.shop_invoice_details(uuid), public.set_shop_invoice_details(uuid, text, text),
  public.admin_set_scorecard_target(text, numeric, numeric), public.admin_whatif_inputs(), public.admin_whatif_set_assumptions(jsonb),
  public.admin_whatif_mark_used(uuid)
  from public, anon;
grant execute on function public.tax_invoice(uuid), public.shop_invoice_details(uuid), public.set_shop_invoice_details(uuid, text, text),
  public.admin_set_scorecard_target(text, numeric, numeric), public.admin_whatif_inputs(), public.admin_whatif_set_assumptions(jsonb),
  public.admin_whatif_mark_used(uuid)
  to authenticated, service_role;
-- The What-if service (role ai_service, 0040) reads its inputs, as in 0142; the scorecard core stays closed to it.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'ai_service') then
    execute 'grant execute on function public.admin_whatif_inputs() to ai_service';
    execute 'revoke execute on function public.report_store_scorecard_core(integer, uuid, uuid[], uuid[]) from ai_service';
  end if;
end $$;
