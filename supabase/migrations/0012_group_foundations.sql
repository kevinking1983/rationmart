-- Group foundations, while there is still no production data.
--
-- RATION is a brand of Z Rainbow Pride Private Limited, and more brands (and possibly more
-- companies) will follow. Who sells, under which registrations and into which payment account
-- is data in the `core` schema, not code:
--
--   core.legal_entities    companies (Z Rainbow Pride Private Limited)
--   core.brands            trading brands of a company (RATION), with support and grievance contacts
--   core.registrations     GSTIN, FSSAI, TAN, CIN ... with effective dates
--   core.payment_accounts  merchant accounts (Razorpay) per company and brand, with effective dates
--   core.document_series   per brand, document type and financial year numbering
--
-- Business tables stay in `public`; every store belongs to a brand, and every order and payment
-- is stamped with its brand, legal entity and payment account when it is created. Also:
--   - order numbers per brand and financial year: RT26-0100001 (RT, FY 2026-27, sequence)
--   - random (uuid) keys for order_events, wallet_transactions and coupon_redemptions
--   - a tax snapshot on each order line (HSN, GST rate, taxable value, tax)
--   - public.company_details() for the website and apps' legal and contact pages
--
-- The core tables are not exposed through the API; edit them in the SQL editor (see
-- docs/RUNBOOK.md) until the HQ area of the Business Console has screens for them.

create schema if not exists core;
grant usage on schema core to service_role;

-- ---------------------------------------------------------------------------
-- Companies, brands, registrations, payment accounts
-- ---------------------------------------------------------------------------
create table core.legal_entities (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z0-9]{2,10}$'),
  legal_name text not null,
  entity_type text not null default 'private_limited' check (entity_type in ('private_limited', 'public_limited', 'llp', 'partnership', 'proprietorship')),
  registered_address text,
  state_code text check (state_code ~ '^[0-9]{2}$'),  -- GST state code, e.g. 29 = Karnataka
  email text,
  phone text,
  website text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table core.brands (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z0-9]{2,12}$'),
  name text not null,
  legal_entity_id uuid not null references core.legal_entities (id),
  order_prefix text not null unique check (order_prefix ~ '^[A-Z]{2,4}$'),
  website text,
  support_email text,
  support_phone text,                        -- E.164 without "+", e.g. 919876543210
  grievance_officer_name text,
  grievance_officer_email text,
  grievance_officer_phone text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table core.registrations (
  id uuid primary key default gen_random_uuid(),
  legal_entity_id uuid not null references core.legal_entities (id),
  kind text not null check (kind in ('gstin', 'fssai', 'tan', 'pan', 'cin', 'udyam', 'trade_licence', 'tcs_gstin')),
  number text not null,
  state_code text check (state_code ~ '^[0-9]{2}$'),
  valid_from date not null default current_date,
  valid_to date,
  document_url text,
  notes text,
  created_at timestamptz not null default now(),
  check (valid_to is null or valid_to >= valid_from)
);
create index registrations_entity_idx on core.registrations (legal_entity_id, kind, valid_from desc);

-- Identifiers only. Keys and secrets live in Supabase Edge Function secrets, never here.
create table core.payment_accounts (
  id uuid primary key default gen_random_uuid(),
  legal_entity_id uuid not null references core.legal_entities (id),
  brand_id uuid references core.brands (id),
  provider text not null default 'razorpay' check (provider in ('razorpay')),
  label text not null,
  merchant_ref text,                         -- e.g. the Razorpay merchant id
  mode text not null default 'test' check (mode in ('test', 'live')),
  valid_from timestamptz not null default now(),
  valid_to timestamptz,
  created_at timestamptz not null default now()
);

do $$
declare
  t text;
begin
  foreach t in array array['legal_entities', 'brands'] loop
    execute format('create trigger %I_set_updated_at before update on core.%I for each row execute function public.set_updated_at()', t, t);
  end loop;
  foreach t in array array['legal_entities', 'brands', 'registrations', 'payment_accounts'] loop
    execute format('alter table core.%I enable row level security', t);
  end loop;
end $$;

insert into core.legal_entities (code, legal_name, entity_type, website)
values ('ZRP', 'Z Rainbow Pride Private Limited', 'private_limited', 'https://zrainbowpride.com');

insert into core.brands (code, name, legal_entity_id, order_prefix, website, support_email)
select 'RATION', 'RATION', id, 'RT', 'https://ration.zrainbowpride.com', 'ration.support@zrainbowpride.com'
  from core.legal_entities where code = 'ZRP';

-- Default brand for new stores. In public and security definer because it runs as whoever
-- inserts the store (an admin through the API), who has no access to the core schema.
create or replace function public.default_brand_id()
returns uuid language sql stable security definer set search_path = public as $$
  select id from core.brands where code = 'RATION';
$$;

-- ---------------------------------------------------------------------------
-- Document numbering: <prefix><kind letter><yy>-<7 digits>, unique per brand, document type and
-- Indian financial year (April to March). RT26-0100001 is RATION's first order of FY 2026-27;
-- invoices (I) and credit notes (C) start at 0000001. At most 16 characters, as GST requires.
-- ---------------------------------------------------------------------------
create table core.document_series (
  brand_id uuid not null references core.brands (id),
  doc_type text not null check (doc_type in ('order', 'invoice', 'credit_note')),
  financial_year smallint not null,          -- the year the financial year starts in
  next_value bigint not null,
  primary key (brand_id, doc_type, financial_year)
);
alter table core.document_series enable row level security;

create or replace function core.financial_year(p_at timestamptz default now())
returns smallint language sql stable as $$
  select (extract(year from p_at at time zone 'Asia/Kolkata')
          - case when extract(month from p_at at time zone 'Asia/Kolkata') < 4 then 1 else 0 end)::smallint;
$$;

create or replace function core.next_document_number(p_brand_id uuid, p_doc_type text, p_at timestamptz default now())
returns text
language plpgsql
security definer
set search_path = core, public
as $$
declare
  v_fy smallint := core.financial_year(p_at);
  v_prefix text;
  v_n bigint;
begin
  select order_prefix into v_prefix from core.brands where id = p_brand_id;
  if v_prefix is null then
    raise exception 'BRAND_NOT_FOUND' using errcode = 'P0001';
  end if;
  insert into core.document_series (brand_id, doc_type, financial_year, next_value)
  values (p_brand_id, p_doc_type, v_fy, case when p_doc_type = 'order' then 100001 else 1 end)
  on conflict do nothing;
  -- The row lock serialises numbering per brand and type; a rolled-back order releases its number.
  update core.document_series set next_value = next_value + 1
   where brand_id = p_brand_id and doc_type = p_doc_type and financial_year = v_fy
  returning next_value - 1 into v_n;
  return v_prefix
    || case p_doc_type when 'invoice' then 'I' when 'credit_note' then 'C' else '' end
    || lpad((v_fy % 100)::text, 2, '0') || '-' || lpad(v_n::text, 7, '0');
end;
$$;

-- ---------------------------------------------------------------------------
-- Stores belong to a brand; orders and payments are stamped when created
-- ---------------------------------------------------------------------------
alter table public.stores add column brand_id uuid references core.brands (id);
update public.stores set brand_id = public.default_brand_id();
alter table public.stores alter column brand_id set not null, alter column brand_id set default public.default_brand_id();

alter table public.orders
  add column brand_id uuid references core.brands (id),
  add column legal_entity_id uuid references core.legal_entities (id);
update public.orders o set brand_id = s.brand_id, legal_entity_id = b.legal_entity_id
  from public.stores s join core.brands b on b.id = s.brand_id where s.id = o.store_id;
alter table public.orders alter column brand_id set not null, alter column legal_entity_id set not null;
alter table public.orders alter column order_number drop default;
drop sequence public.order_number_seq;

create or replace function public.orders_stamp_entity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  select s.brand_id, b.legal_entity_id into new.brand_id, new.legal_entity_id
    from public.stores s join core.brands b on b.id = s.brand_id
   where s.id = new.store_id;
  if new.order_number is null then
    new.order_number := core.next_document_number(new.brand_id, 'order', coalesce(new.created_at, now()));
  end if;
  return new;
end;
$$;
create trigger orders_stamp_entity before insert on public.orders
  for each row execute function public.orders_stamp_entity();

alter table public.payments
  add column legal_entity_id uuid references core.legal_entities (id),
  add column payment_account_id uuid references core.payment_accounts (id);
update public.payments p set legal_entity_id = o.legal_entity_id from public.orders o where o.id = p.order_id;
alter table public.payments alter column legal_entity_id set not null;

-- The merchant account in force for the order's brand (or its company) when the payment starts.
create or replace function public.payments_stamp_entity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_brand uuid;
begin
  select brand_id, legal_entity_id into v_brand, new.legal_entity_id from public.orders where id = new.order_id;
  if new.provider = 'razorpay' and new.payment_account_id is null then
    select a.id into new.payment_account_id
      from core.payment_accounts a
     where a.provider = 'razorpay' and a.legal_entity_id = new.legal_entity_id
       and (a.brand_id is null or a.brand_id = v_brand)
       and a.valid_from <= now() and (a.valid_to is null or a.valid_to > now())
     order by (a.brand_id is not null) desc, (a.mode = 'live') desc, a.valid_from desc
     limit 1;
  end if;
  return new;
end;
$$;
create trigger payments_stamp_entity before insert on public.payments
  for each row execute function public.payments_stamp_entity();

-- ---------------------------------------------------------------------------
-- Tax snapshot on each order line. Prices are GST-inclusive; the line's taxable value and tax
-- are split out at the product's rate when the order is placed. Order-level discounts and fees
-- are apportioned when the invoice is issued.
-- ---------------------------------------------------------------------------
alter table public.products add column hsn_code text check (hsn_code ~ '^[0-9]{4,8}$');

alter table public.order_items
  add column hsn_code text,
  add column gst_rate numeric(5,2) not null default 0,
  add column taxable_value bigint,
  add column tax_amount bigint;

create or replace function public.order_items_tax_snapshot()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  select hsn_code, tax_rate into new.hsn_code, new.gst_rate from public.products where id = new.product_id;
  new.gst_rate := coalesce(new.gst_rate, 0);
  new.taxable_value := round(new.line_total * 100.0 / (100 + new.gst_rate))::bigint;
  new.tax_amount := new.line_total - new.taxable_value;
  return new;
end;
$$;
create trigger order_items_tax_snapshot before insert on public.order_items
  for each row execute function public.order_items_tax_snapshot();

update public.order_items oi
   set hsn_code = p.hsn_code, gst_rate = p.tax_rate,
       taxable_value = round(oi.line_total * 100.0 / (100 + p.tax_rate))::bigint,
       tax_amount = oi.line_total - round(oi.line_total * 100.0 / (100 + p.tax_rate))::bigint
  from public.products p where p.id = oi.product_id;
alter table public.order_items alter column taxable_value set not null, alter column tax_amount set not null;

-- ---------------------------------------------------------------------------
-- Random keys instead of counters (merging data from several brands or companies later
-- cannot collide, and ids do not reveal volumes)
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['order_events', 'wallet_transactions', 'coupon_redemptions'] loop
    execute format('alter table public.%I drop constraint %I', t, t || '_pkey');
    execute format('alter table public.%I alter column id drop identity', t);
    execute format('alter table public.%I alter column id type uuid using gen_random_uuid()', t);
    execute format('alter table public.%I alter column id set default gen_random_uuid()', t);
    execute format('alter table public.%I add primary key (id)', t);
  end loop;
end $$;
-- With random keys, events are ordered by time; clock_timestamp keeps two events written in one
-- transaction in the order they happened.
alter table public.order_events alter column created_at set default clock_timestamp();

-- ---------------------------------------------------------------------------
-- Company details for the legal, about and contact pages (public information only)
-- ---------------------------------------------------------------------------
create or replace function public.company_details(p_brand text default 'RATION')
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'brand', b.name,
    'legal_name', e.legal_name,
    'website', coalesce(b.website, e.website),
    'support_email', b.support_email,
    'support_phone', b.support_phone,
    'registered_address', e.registered_address,
    'cin', (select number from core.registrations r where r.legal_entity_id = e.id and r.kind = 'cin' and r.valid_from <= current_date and (r.valid_to is null or r.valid_to >= current_date) order by r.valid_from desc limit 1),
    'gstin', (select number from core.registrations r where r.legal_entity_id = e.id and r.kind = 'gstin' and r.valid_from <= current_date and (r.valid_to is null or r.valid_to >= current_date) order by (r.state_code = e.state_code) desc nulls last, r.valid_from desc limit 1),
    'fssai', (select number from core.registrations r where r.legal_entity_id = e.id and r.kind = 'fssai' and r.valid_from <= current_date and (r.valid_to is null or r.valid_to >= current_date) order by r.valid_from desc limit 1),
    'grievance_officer', case when b.grievance_officer_name is not null then jsonb_build_object('name', b.grievance_officer_name, 'email', b.grievance_officer_email, 'phone', b.grievance_officer_phone) end
  )
  from core.brands b join core.legal_entities e on e.id = b.legal_entity_id
  where b.code = upper(p_brand) and b.is_active;
$$;
grant execute on function public.company_details(text) to anon, authenticated;

-- The CSV import takes an optional hsn_code column (body as in 0011 otherwise).
create or replace function public.staff_import_products(p_rows jsonb, p_store_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r jsonb;
  v_row integer;
  v_cat_ids uuid[];
  v_missing text;
  v_brand_id uuid;
  v_brand text;
  v_product_id uuid;
  v_inserted boolean;
  v_created integer := 0;
  v_updated integer := 0;
  v_brands integer := 0;
  v_errors jsonb := '[]'::jsonb;
  v_slug text;
  v_base text;
  i integer;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 500 then
    raise exception 'BATCH_TOO_LARGE' using errcode = 'P0001';
  end if;

  for r in select * from jsonb_array_elements(p_rows) loop
    v_row := coalesce((r->>'row')::integer, 0);
    begin
      if coalesce(trim(r->>'name'), '') = '' or coalesce(trim(r->>'unit_label'), '') = '' or coalesce(trim(r->>'slug'), '') = '' then
        raise exception 'name, unit_label and slug are required';
      end if;
      if (r->>'price')::bigint <= 0 or (r->>'price')::bigint > (r->>'mrp')::bigint then
        raise exception 'price must be positive and not above MRP';
      end if;

      select array_agg(c.id order by s.ord), string_agg(case when c.id is null then s.slug end, ', ')
        into v_cat_ids, v_missing
      from jsonb_array_elements_text(coalesce(r->'subcategories', '[]'::jsonb)) with ordinality as s(slug, ord)
      left join public.categories c on c.slug = s.slug;
      if v_missing is not null then
        raise exception 'unknown subcategory: %', v_missing;
      end if;
      if v_cat_ids is null or array_length(v_cat_ids, 1) is null then
        raise exception 'at least one subcategory is required';
      end if;

      v_brand := nullif(trim(r->>'brand'), '');
      v_brand_id := null;
      if v_brand is not null then
        select id into v_brand_id from public.brands where lower(name) = lower(v_brand);
        if v_brand_id is null then
          v_base := trim(both '-' from regexp_replace(lower(v_brand), '[^a-z0-9]+', '-', 'g'));
          v_slug := coalesce(nullif(v_base, ''), 'brand');
          i := 2;
          while exists (select 1 from public.brands where slug = v_slug) loop
            v_slug := v_base || '-' || i;
            i := i + 1;
          end loop;
          insert into public.brands (name, slug) values (v_brand, v_slug) returning id into v_brand_id;
          v_brands := v_brands + 1;
        end if;
      end if;

      insert into public.products as p (category_id, brand_id, name, slug, description, unit_label, mrp, price, tax_rate, images, tags, is_veg, is_active, orderable, image_credit, hsn_code)
      values (
        v_cat_ids[1], v_brand_id, trim(r->>'name'), trim(r->>'slug'), nullif(trim(r->>'description'), ''), trim(r->>'unit_label'),
        (r->>'mrp')::bigint, (r->>'price')::bigint, coalesce((r->>'tax_rate')::numeric, 0),
        case when nullif(trim(r->>'image_url'), '') is null then '{}'::text[] else array[trim(r->>'image_url')] end,
        coalesce(array(select jsonb_array_elements_text(r->'tags')), '{}'::text[]),
        (r->>'is_veg')::boolean, coalesce((r->>'is_active')::boolean, true), coalesce((r->>'orderable')::boolean, true),
        nullif(trim(r->>'image_credit'), ''), nullif(trim(r->>'hsn_code'), '')
      )
      on conflict (slug) do update set
        category_id = excluded.category_id, brand_id = excluded.brand_id, name = excluded.name, description = excluded.description,
        unit_label = excluded.unit_label, mrp = excluded.mrp, price = excluded.price, tax_rate = excluded.tax_rate,
        images = case when excluded.images = '{}'::text[] then p.images else excluded.images end,
        image_credit = case when excluded.images = '{}'::text[] then p.image_credit else excluded.image_credit end,
        hsn_code = coalesce(excluded.hsn_code, p.hsn_code), tags = excluded.tags, is_veg = excluded.is_veg, is_active = excluded.is_active, orderable = excluded.orderable, updated_at = now()
      returning id, (xmax = 0) into v_product_id, v_inserted;

      delete from public.product_categories where product_id = v_product_id and not (category_id = any (v_cat_ids));
      insert into public.product_categories (product_id, category_id, sort_order)
      select v_product_id, c, coalesce((select max(sort_order) from public.product_categories where category_id = c), 0) + 1
      from unnest(v_cat_ids) as c
      on conflict do nothing;

      if p_store_id is not null and r ? 'stock' and jsonb_typeof(r->'stock') = 'number' then
        if (r->>'stock')::integer < 0 then raise exception 'stock cannot be negative'; end if;
        insert into public.inventory (store_id, product_id, quantity) values (p_store_id, v_product_id, (r->>'stock')::integer)
        on conflict (store_id, product_id) do update set quantity = excluded.quantity, updated_at = now();
      end if;

      if v_inserted then v_created := v_created + 1; else v_updated := v_updated + 1; end if;
    exception when others then
      v_errors := v_errors || jsonb_build_object('row', v_row, 'message', sqlerrm);
    end;
  end loop;

  return jsonb_build_object('created', v_created, 'updated', v_updated, 'brands_created', v_brands, 'errors', v_errors);
end;
$$;

-- Background jobs (from 0011) as one call, for projects where pg_cron is enabled after the
-- migrations ran: select public.schedule_background_jobs();
create or replace function public.schedule_background_jobs()
returns text
language plpgsql
security definer
set search_path = public
as $$
begin
  if to_regnamespace('cron') is null then
    return 'pg_cron is not enabled: enable it under Database, Extensions, then run this again';
  end if;
  perform cron.schedule('ration-payments-worker', '*/5 * * * *', 'select public.kick_payments_worker()');
  perform cron.schedule('ration-expire-unpaid', '*/10 * * * *', 'select public.expire_unpaid_orders(30)');
  perform cron.schedule('ration-housekeeping', '17 3 * * *', 'select public.purge_housekeeping()');
  return 'scheduled';
end;
$$;
revoke execute on function public.schedule_background_jobs() from public, anon, authenticated;

revoke execute on function public.orders_stamp_entity() from public, anon, authenticated;
revoke execute on function public.payments_stamp_entity() from public, anon, authenticated;
revoke all on all functions in schema core from public, anon, authenticated;
