-- 0075: the CA's Books (Console 2), the accountant role, and the Company page (owner's points 64,
-- 68, 74 and 90, Nov 2026).
--
-- * The accountant (the company's CA): a role that logs in to the Console and sees only the Books
--   (Console 2), to read and download. Added by the company owner only (People, add-person and
--   admin_add_person as before: they already take any role, owner only). Two-step login like an
--   admin: an accountant whose session has not passed the authenticator while they have one is
--   just a customer here (current_role), so no Books. Every other role check (is_admin, is_staff,
--   is_support, is_owner, the rider and partner checks) already says no to the new role: they
--   name the roles they let in. The value is added to public.user_role here and never used as an
--   enum literal in this file (a new enum value cannot be used in the transaction that adds it):
--   the functions compare role::text.
-- * The Company page (Console 1, so Console 2 too): the company (legal name, registered address and
--   state), the brand's support and grievance contacts (with a WhatsApp number), the registrations
--   with their dates (GSTIN with its start date, CIN, the company's FSSAI licence with its expiry,
--   PAN, TAN), each store's FSSAI licence (stores.fssai_number, fssai_valid_to), and the payment
--   accounts (core.payment_accounts: provider, merchant ID, test or live, from when; identifiers
--   only, never keys). Admins change them through the admin_company_* functions; every change is in
--   core.company_log. public.company_details() keeps its shape for the website and apps (plus
--   support_whatsapp).
-- * The Books: report functions for Console 2's service only (no app role runs them), with the
--   lists of orders to leave out (p_exclude) or keep only (p_only) as the report cores of 0049, so
--   Console 2 shows real figures (its own and pushed orders left out). Each checks that the person
--   Console 2 acts for is the company owner or an accountant. India time months.
--     books_sales_register   delivered orders of the month, each line with its GST split
--     books_gst_summary      by rate, by HSN, B2B by GSTIN, B2C by rate, the 3B figures, shops' sales
--     books_payments         the gateway's payments by account, pay on delivery, refunds, wallet
--     books_purchases        supplier bills received (GST paid) and supplier credit notes
--     books_stock_value      opening and closing stock value per location (and item)
--     books_rider_pay        what riders earned and were paid
--     books_company          the Company page's data
--   Customer details stay minimal: B2C rows carry the order number and amounts only; B2B rows the
--   business name and GSTIN.
-- * Month filed: the owner or the accountant marks a month filed (the owner can open it again,
--   with a reason; both kept in books_month_log). After that, a person's change to an order
--   delivered in that month is refused (MONTH_FILED:<YYYY-MM>) by triggers on orders and
--   order_items: a change of its amounts, status, delivery time, store or buyer, a change of its
--   lines, removing it (a void) or bringing it back (a restore). That covers Console 2's owner
--   functions (edit, void, restore) and anything else a person runs; corrections then go through
--   credit notes. The database itself (no person: pushes, pulls, the runner) is not stopped.

alter type public.user_role add value if not exists 'accountant';

-- ---------------------------------------------------------------------------
-- The accountant
-- ---------------------------------------------------------------------------
create or replace function public.current_role()
returns public.user_role
language sql
stable
security definer
set search_path = public
as $$
  select case
    when auth.uid() is not null then (
      select case
               when x.r = 'admin' and not public.two_step_ok(auth.uid()) then 'rider'::public.user_role
               -- An accountant without the second step is nobody special.
               when x.r::text = 'accountant' and not public.two_step_ok(auth.uid()) then 'customer'::public.user_role
               else x.r end
        from (select coalesce((select role from public.profiles where id = auth.uid()), 'customer'::public.user_role) as r) x)
    -- An app or website caller (the app key or a login token) that is nobody in particular.
    when coalesce(nullif(current_setting('request.jwt.claim.role', true), ''),
                  nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role') in ('anon', 'authenticated')
      then 'customer'::public.user_role
    -- The service key and the database itself: as before.
    else null
  end;
$$;

-- An accountant (the company's CA); for the person asking, only once their login passed the second step.
create or replace function public.is_accountant(p_uid uuid default auth.uid())
returns boolean language sql stable security definer set search_path = public as $$
  select p_uid is not null
     and exists (select 1 from public.profiles where id = p_uid and role::text = 'accountant')
     and (p_uid is distinct from auth.uid() or public.two_step_ok(p_uid));
$$;
revoke execute on function public.is_accountant(uuid) from public, anon;
grant execute on function public.is_accountant(uuid) to authenticated, service_role;

-- The admins, the owner and the accountants, and whether each has an authenticator (admins only),
-- so an admin can remove a lost one (as 0067, with the accountants).
create or replace function public.admin_two_step_people()
returns table (user_id uuid, full_name text, phone text, is_owner boolean, has_authenticator boolean, since timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if to_regclass('auth.mfa_factors') is null then
    return query
      select p.id, p.full_name, p.phone, exists (select 1 from public.owners o where o.user_id = p.id), false, null::timestamptz
        from public.profiles p
       where p.role::text in ('admin', 'accountant') or exists (select 1 from public.owners o where o.user_id = p.id)
       order by p.full_name nulls last, p.phone;
    return;
  end if;
  return query
    select p.id, p.full_name, p.phone, exists (select 1 from public.owners o where o.user_id = p.id),
           f.since is not null, f.since
      from public.profiles p
      left join lateral (select min(m.created_at) as since from auth.mfa_factors m
                          where m.user_id = p.id and m.status::text = 'verified' having count(*) > 0) f on true
     where p.role::text in ('admin', 'accountant') or exists (select 1 from public.owners o where o.user_id = p.id)
     order by p.full_name nulls last, p.phone;
end;
$$;
revoke execute on function public.admin_two_step_people() from public, anon, service_role;
grant execute on function public.admin_two_step_people() to authenticated;

-- Who may read the Books: the company owner or an accountant (with the second step), or the
-- database itself. Only Console 2's service calls the Books functions, as that person.
create or replace function public.books_check()
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or public.is_owner() or public.is_accountant() then
    return;
  end if;
  raise exception 'FORBIDDEN' using errcode = 'P0001';
end;
$$;

-- ---------------------------------------------------------------------------
-- The Company page: tables
-- ---------------------------------------------------------------------------
alter table core.brands add column support_whatsapp text check (support_whatsapp is null or support_whatsapp ~ '^[0-9]{10,13}$');

-- Each store's FSSAI licence (14 digits) and when it expires. The number may already be there
-- (0072 added it for loose items' labels).
alter table public.stores
  add column if not exists fssai_number text check (fssai_number is null or fssai_number ~ '^[0-9]{14}$'),
  add column fssai_valid_to date;

-- Cashfree is the main gateway (0065): its merchant account goes here too. Identifiers only.
alter table core.payment_accounts drop constraint payment_accounts_provider_check;
alter table core.payment_accounts add constraint payment_accounts_provider_check check (provider in ('razorpay', 'cashfree'));
alter table core.payment_accounts add column added_by uuid;

-- Every change made on the Company page: who, when, what, before and after.
create table core.company_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  changed_by uuid,
  what text not null,
  ref uuid,
  before jsonb,
  after jsonb
);
alter table core.company_log enable row level security;
revoke all on table core.company_log from public;

-- ---------------------------------------------------------------------------
-- The Company page: reading
-- ---------------------------------------------------------------------------
-- Everything the Company page shows, for a brand's company. Internal: called by admin_company and
-- books_company, which check who asks.
create or replace function core.company_snapshot(p_brand text default 'RATION')
returns jsonb language sql stable security definer set search_path = core, public as $$
  select jsonb_build_object(
    'entity', jsonb_build_object('id', e.id, 'code', e.code, 'legal_name', e.legal_name, 'entity_type', e.entity_type,
                                 'registered_address', e.registered_address, 'state_code', e.state_code, 'email', e.email,
                                 'phone', e.phone, 'website', e.website),
    'brand', jsonb_build_object('id', b.id, 'code', b.code, 'name', b.name, 'website', b.website, 'support_email', b.support_email,
                                'support_phone', b.support_phone, 'support_whatsapp', b.support_whatsapp,
                                'grievance_officer_name', b.grievance_officer_name, 'grievance_officer_email', b.grievance_officer_email,
                                'grievance_officer_phone', b.grievance_officer_phone),
    'registrations', coalesce((select jsonb_agg(jsonb_build_object(
        'id', r.id, 'kind', r.kind, 'number', r.number, 'state_code', r.state_code, 'valid_from', r.valid_from, 'valid_to', r.valid_to,
        'notes', r.notes, 'current', r.valid_from <= (now() at time zone 'Asia/Kolkata')::date
                                     and (r.valid_to is null or r.valid_to >= (now() at time zone 'Asia/Kolkata')::date))
        order by r.kind, r.valid_from desc)
      from core.registrations r where r.legal_entity_id = e.id), '[]'::jsonb),
    'stores', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'code', s.code, 'kind', s.kind,
                                                            'fssai_number', s.fssai_number, 'fssai_valid_to', s.fssai_valid_to, 'gstin', s.gstin)
                                         order by s.kind, s.name)
      from public.stores s where s.kind <> 'retailer' and s.brand_id = b.id), '[]'::jsonb),
    'payment_accounts', coalesce((select jsonb_agg(jsonb_build_object(
        'id', a.id, 'provider', a.provider, 'label', a.label, 'merchant_id', a.merchant_ref, 'mode', a.mode,
        'valid_from', a.valid_from, 'valid_to', a.valid_to, 'brand', (a.brand_id is not null),
        'current', a.valid_from <= now() and (a.valid_to is null or a.valid_to > now()))
        order by a.provider, a.mode, a.valid_from desc)
      from core.payment_accounts a where a.legal_entity_id = e.id and (a.brand_id is null or a.brand_id = b.id)), '[]'::jsonb),
    'log', coalesce((select jsonb_agg(x order by x.at desc) from (
        select l.at, l.what, p.full_name as by_name from core.company_log l left join public.profiles p on p.id = l.changed_by
         order by l.at desc limit 30) x), '[]'::jsonb)
  )
  from core.brands b join core.legal_entities e on e.id = b.legal_entity_id
  where b.code = upper(p_brand);
$$;
revoke execute on function core.company_snapshot(text) from public;

create or replace function public.admin_company(p_brand text default 'RATION')
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return core.company_snapshot(p_brand);
end;
$$;
revoke execute on function public.admin_company(text) from public, anon, service_role;
grant execute on function public.admin_company(text) to authenticated;

-- For the website and apps' legal, about and contact pages (as 0012, with the WhatsApp number).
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
    'support_whatsapp', b.support_whatsapp,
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

-- ---------------------------------------------------------------------------
-- The Company page: changes (admins)
-- ---------------------------------------------------------------------------
create or replace function core.company_note(p_what text, p_ref uuid, p_before jsonb, p_after jsonb)
returns void language sql security definer set search_path = core, public as $$
  insert into core.company_log (changed_by, what, ref, before, after) values (auth.uid(), p_what, p_ref, p_before, p_after);
$$;
revoke execute on function core.company_note(text, uuid, jsonb, jsonb) from public;

-- An Indian phone as the brand stores it (12 digits, 91 first), or null when empty; BAD_PHONE otherwise.
create or replace function core.clean_phone(p_raw text)
returns text language plpgsql immutable as $$
declare
  v text := regexp_replace(coalesce(p_raw, ''), '\D', '', 'g');
begin
  if v = '' then
    return null;
  end if;
  if length(v) = 10 then
    v := '91' || v;
  elsif length(v) = 11 and left(v, 1) = '0' then
    v := '91' || substr(v, 2);
  end if;
  -- Support lines may be landlines or toll-free numbers too: 10 to 13 digits.
  if v !~ '^[0-9]{10,13}$' then
    raise exception 'BAD_PHONE' using errcode = 'P0001';
  end if;
  return v;
end;
$$;

-- The company's and the brand's details. p: any of legal_name, registered_address, state_code,
-- email, phone, website (the company) and support_email, support_phone, support_whatsapp,
-- grievance_officer_name, grievance_officer_email, grievance_officer_phone (the brand). An empty
-- string clears a field (the legal name cannot be cleared).
create or replace function public.admin_company_save(p jsonb, p_brand text default 'RATION')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_brand core.brands%rowtype;
  v_entity core.legal_entities%rowtype;
  v_before jsonb;
  v_email text := '^[^@\s]+@[^@\s]+\.[^@\s]+$';
  f text;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p) <> 'object' then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  for f in select jsonb_object_keys(p) loop
    if f not in ('legal_name', 'registered_address', 'state_code', 'email', 'phone', 'website', 'support_email', 'support_phone',
                 'support_whatsapp', 'grievance_officer_name', 'grievance_officer_email', 'grievance_officer_phone') then
      raise exception 'BAD_REQUEST' using errcode = 'P0001';
    end if;
  end loop;
  select * into v_brand from core.brands where code = upper(p_brand) for update;
  if not found then
    raise exception 'BRAND_NOT_FOUND' using errcode = 'P0001';
  end if;
  select * into v_entity from core.legal_entities where id = v_brand.legal_entity_id for update;
  v_before := core.company_snapshot(p_brand);

  if p ? 'legal_name' then
    if length(trim(coalesce(p->>'legal_name', ''))) < 3 then
      raise exception 'LEGAL_NAME_REQUIRED' using errcode = 'P0001';
    end if;
    v_entity.legal_name := trim(p->>'legal_name');
  end if;
  if p ? 'registered_address' then v_entity.registered_address := nullif(trim(p->>'registered_address'), ''); end if;
  if p ? 'state_code' then
    v_entity.state_code := nullif(trim(p->>'state_code'), '');
    if v_entity.state_code is not null and v_entity.state_code !~ '^[0-9]{2}$' then
      raise exception 'BAD_STATE_CODE' using errcode = 'P0001';
    end if;
  end if;
  if p ? 'email' then v_entity.email := nullif(lower(trim(p->>'email')), ''); end if;
  if p ? 'phone' then v_entity.phone := core.clean_phone(p->>'phone'); end if;
  if p ? 'website' then v_entity.website := nullif(trim(p->>'website'), ''); end if;
  if p ? 'support_email' then v_brand.support_email := nullif(lower(trim(p->>'support_email')), ''); end if;
  if p ? 'support_phone' then v_brand.support_phone := core.clean_phone(p->>'support_phone'); end if;
  if p ? 'support_whatsapp' then v_brand.support_whatsapp := core.clean_phone(p->>'support_whatsapp'); end if;
  if p ? 'grievance_officer_name' then v_brand.grievance_officer_name := nullif(trim(p->>'grievance_officer_name'), ''); end if;
  if p ? 'grievance_officer_email' then v_brand.grievance_officer_email := nullif(lower(trim(p->>'grievance_officer_email')), ''); end if;
  if p ? 'grievance_officer_phone' then v_brand.grievance_officer_phone := core.clean_phone(p->>'grievance_officer_phone'); end if;
  if (v_entity.email is not null and v_entity.email !~ v_email) or (v_brand.support_email is not null and v_brand.support_email !~ v_email)
     or (v_brand.grievance_officer_email is not null and v_brand.grievance_officer_email !~ v_email) then
    raise exception 'BAD_EMAIL' using errcode = 'P0001';
  end if;
  if v_entity.website is not null and v_entity.website !~ '^https?://' then
    raise exception 'BAD_WEBSITE' using errcode = 'P0001';
  end if;

  update core.legal_entities
     set legal_name = v_entity.legal_name, registered_address = v_entity.registered_address, state_code = v_entity.state_code,
         email = v_entity.email, phone = v_entity.phone, website = v_entity.website
   where id = v_entity.id;
  update core.brands
     set support_email = v_brand.support_email, support_phone = v_brand.support_phone, support_whatsapp = v_brand.support_whatsapp,
         grievance_officer_name = v_brand.grievance_officer_name, grievance_officer_email = v_brand.grievance_officer_email,
         grievance_officer_phone = v_brand.grievance_officer_phone
   where id = v_brand.id;
  perform core.company_note('details', v_entity.id, jsonb_build_object('entity', v_before->'entity', 'brand', v_before->'brand'),
                            jsonb_build_object('entity', core.company_snapshot(p_brand)->'entity', 'brand', core.company_snapshot(p_brand)->'brand'));
  return core.company_snapshot(p_brand);
end;
$$;
revoke execute on function public.admin_company_save(jsonb, text) from public, anon, service_role;
grant execute on function public.admin_company_save(jsonb, text) to authenticated;

-- A registration's number as the law writes it, or the code of what is wrong with it.
create or replace function core.registration_problem(p_kind text, p_number text)
returns text language sql immutable as $$
  select case
    when p_kind not in ('gstin', 'fssai', 'tan', 'pan', 'cin', 'udyam', 'trade_licence', 'tcs_gstin') then 'BAD_KIND'
    when p_kind in ('gstin', 'tcs_gstin') and p_number !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z][A-Z][0-9A-Z]$' then 'BAD_GSTIN'
    when p_kind = 'fssai' and p_number !~ '^[0-9]{14}$' then 'BAD_FSSAI'
    when p_kind = 'cin' and p_number !~ '^[LU][0-9]{5}[A-Z]{2}[0-9]{4}[A-Z]{3}[0-9]{6}$' then 'BAD_CIN'
    when p_kind = 'pan' and p_number !~ '^[A-Z]{5}[0-9]{4}[A-Z]$' then 'BAD_PAN'
    when p_kind = 'tan' and p_number !~ '^[A-Z]{4}[0-9]{5}[A-Z]$' then 'BAD_TAN'
    when length(p_number) not between 3 and 40 then 'BAD_NUMBER'
  end;
$$;

-- Adds a registration (GSTIN, CIN, FSSAI ...) with the date it starts (and ends, e.g. an FSSAI
-- licence's expiry). The one of the same kind (and state) still open before it ends the day before.
-- A GSTIN's state is its first two digits.
create or replace function public.admin_registration_add(p_kind text, p_number text, p_valid_from date,
                                                         p_valid_to date default null, p_notes text default null, p_brand text default 'RATION')
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_entity uuid := (select legal_entity_id from core.brands where code = upper(p_brand));
  v_number text := upper(regexp_replace(coalesce(p_number, ''), '\s', '', 'g'));
  v_state text;
  v_problem text;
  v_id uuid;
  r record;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if v_entity is null then
    raise exception 'BRAND_NOT_FOUND' using errcode = 'P0001';
  end if;
  v_problem := core.registration_problem(p_kind, v_number);
  if v_problem is not null then
    raise exception '%', v_problem using errcode = 'P0001';
  end if;
  if p_valid_from is null or (p_valid_to is not null and p_valid_to < p_valid_from) then
    raise exception 'BAD_DATES' using errcode = 'P0001';
  end if;
  v_state := case when p_kind in ('gstin', 'tcs_gstin') then left(v_number, 2) end;
  if exists (select 1 from core.registrations where legal_entity_id = v_entity and kind = p_kind and number = v_number and valid_from = p_valid_from) then
    raise exception 'ALREADY_RECORDED' using errcode = 'P0001';
  end if;
  for r in
    select * from core.registrations
     where legal_entity_id = v_entity and kind = p_kind and state_code is not distinct from v_state
       and valid_from < p_valid_from and (valid_to is null or valid_to >= p_valid_from)
     for update
  loop
    update core.registrations set valid_to = p_valid_from - 1 where id = r.id;
    perform core.company_note('registration_ended', r.id, to_jsonb(r), (select to_jsonb(x) from core.registrations x where x.id = r.id));
  end loop;
  insert into core.registrations (legal_entity_id, kind, number, state_code, valid_from, valid_to, notes)
  values (v_entity, p_kind, v_number, v_state, p_valid_from, p_valid_to, nullif(trim(p_notes), ''))
  returning id into v_id;
  perform core.company_note('registration_added', v_id, null, (select to_jsonb(x) from core.registrations x where x.id = v_id));
  return v_id;
end;
$$;
revoke execute on function public.admin_registration_add(text, text, date, date, text, text) from public, anon, service_role;
grant execute on function public.admin_registration_add(text, text, date, date, text, text) to authenticated;

-- Corrects a registration (a mistyped number or date), or ends it (valid_to). Kept in the log.
create or replace function public.admin_registration_update(p_id uuid, p_number text, p_valid_from date, p_valid_to date, p_notes text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v core.registrations%rowtype;
  v_number text := upper(regexp_replace(coalesce(p_number, ''), '\s', '', 'g'));
  v_problem text;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into v from core.registrations where id = p_id for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  v_problem := core.registration_problem(v.kind, v_number);
  if v_problem is not null then
    raise exception '%', v_problem using errcode = 'P0001';
  end if;
  if p_valid_from is null or (p_valid_to is not null and p_valid_to < p_valid_from) then
    raise exception 'BAD_DATES' using errcode = 'P0001';
  end if;
  update core.registrations
     set number = v_number, valid_from = p_valid_from, valid_to = p_valid_to, notes = nullif(trim(p_notes), ''),
         state_code = case when kind in ('gstin', 'tcs_gstin') then left(v_number, 2) else state_code end
   where id = p_id;
  perform core.company_note('registration_changed', p_id, to_jsonb(v), (select to_jsonb(x) from core.registrations x where x.id = p_id));
end;
$$;
revoke execute on function public.admin_registration_update(uuid, text, date, date, text) from public, anon, service_role;
grant execute on function public.admin_registration_update(uuid, text, date, date, text) to authenticated;

-- A RATION location's FSSAI licence (14 digits) and its expiry; empty clears it.
create or replace function public.admin_store_fssai(p_store_id uuid, p_number text, p_valid_to date default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v public.stores%rowtype;
  v_number text := nullif(regexp_replace(coalesce(p_number, ''), '\s', '', 'g'), '');
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into v from public.stores where id = p_store_id for update;
  if not found or v.kind = 'retailer' then
    raise exception 'STORE_NOT_FOUND' using errcode = 'P0001';
  end if;
  if v_number is not null and v_number !~ '^[0-9]{14}$' then
    raise exception 'BAD_FSSAI' using errcode = 'P0001';
  end if;
  update public.stores set fssai_number = v_number, fssai_valid_to = case when v_number is null then null else p_valid_to end where id = p_store_id;
  perform core.company_note('store_fssai', p_store_id, jsonb_build_object('store', v.code, 'fssai_number', v.fssai_number, 'fssai_valid_to', v.fssai_valid_to),
                            jsonb_build_object('store', v.code, 'fssai_number', v_number, 'fssai_valid_to', case when v_number is null then null else p_valid_to end));
end;
$$;
revoke execute on function public.admin_store_fssai(uuid, text, date) from public, anon, service_role;
grant execute on function public.admin_store_fssai(uuid, text, date) to authenticated;

-- Records a merchant account (identifiers only: never a key or secret): the gateway, its merchant
-- ID, test or live, and from when. The account of the same gateway and mode open before it ends
-- when it starts (a test and a live account stand side by side).
create or replace function public.admin_payment_account_add(p_provider text, p_merchant_id text, p_mode text, p_valid_from date,
                                                            p_label text default null, p_brand text default 'RATION')
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_brand core.brands%rowtype;
  v_ref text := trim(coalesce(p_merchant_id, ''));
  v_from timestamptz := (p_valid_from::timestamp at time zone 'Asia/Kolkata');
  v_id uuid;
  r record;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into v_brand from core.brands where code = upper(p_brand);
  if not found then
    raise exception 'BRAND_NOT_FOUND' using errcode = 'P0001';
  end if;
  if p_provider not in ('cashfree', 'razorpay') or p_mode not in ('test', 'live') or p_valid_from is null then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  -- A merchant ID, not a key: short, plain, and not shaped like a secret (Cashfree's secret keys
  -- start cfsk_, Razorpay's key ids rzp_).
  if v_ref !~ '^[A-Za-z0-9_.-]{3,64}$' or v_ref ~* '^(cfsk_|rzp_)' or v_ref ~* 'secret' then
    raise exception 'BAD_MERCHANT_ID' using errcode = 'P0001';
  end if;
  for r in
    select * from core.payment_accounts
     where legal_entity_id = v_brand.legal_entity_id and (brand_id is null or brand_id = v_brand.id) and provider = p_provider and mode = p_mode
       and valid_from < v_from and (valid_to is null or valid_to > v_from)
     for update
  loop
    update core.payment_accounts set valid_to = v_from where id = r.id;
    perform core.company_note('payment_account_ended', r.id, to_jsonb(r), (select to_jsonb(x) from core.payment_accounts x where x.id = r.id));
  end loop;
  insert into core.payment_accounts (legal_entity_id, brand_id, provider, label, merchant_ref, mode, valid_from, added_by)
  values (v_brand.legal_entity_id, v_brand.id, p_provider,
          coalesce(nullif(trim(p_label), ''), initcap(p_provider) || ' ' || p_mode), v_ref, p_mode, v_from, auth.uid())
  returning id into v_id;
  perform core.company_note('payment_account_added', v_id, null, (select to_jsonb(x) from core.payment_accounts x where x.id = v_id));
  return v_id;
end;
$$;
revoke execute on function public.admin_payment_account_add(text, text, text, date, text, text) from public, anon, service_role;
grant execute on function public.admin_payment_account_add(text, text, text, date, text, text) to authenticated;

-- Ends a merchant account on a date (closed, or recorded by mistake). Kept in the log.
create or replace function public.admin_payment_account_end(p_id uuid, p_valid_to date)
returns void language plpgsql security definer set search_path = public as $$
declare
  v core.payment_accounts%rowtype;
  v_to timestamptz := (p_valid_to::timestamp at time zone 'Asia/Kolkata');
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into v from core.payment_accounts where id = p_id for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if p_valid_to is null or v_to < v.valid_from then
    raise exception 'BAD_DATES' using errcode = 'P0001';
  end if;
  update core.payment_accounts set valid_to = v_to where id = p_id;
  perform core.company_note('payment_account_ended', p_id, to_jsonb(v), (select to_jsonb(x) from core.payment_accounts x where x.id = p_id));
end;
$$;
revoke execute on function public.admin_payment_account_end(uuid, date) from public, anon, service_role;
grant execute on function public.admin_payment_account_end(uuid, date) to authenticated;

-- ---------------------------------------------------------------------------
-- Month filed
-- ---------------------------------------------------------------------------
create table public.books_filed_months (
  month date primary key check (month = date_trunc('month', month)::date),
  filed_at timestamptz not null default now(),
  filed_by uuid,
  note text check (char_length(note) <= 300)
);
alter table public.books_filed_months enable row level security;  -- no policies: the Books functions only
revoke all on table public.books_filed_months from public, anon, authenticated, service_role;

create table public.books_month_log (
  id bigint generated always as identity primary key,
  month date not null,
  action text not null check (action in ('filed', 'reopened')),
  at timestamptz not null default now(),
  by_user uuid,
  note text
);
alter table public.books_month_log enable row level security;
revoke all on table public.books_month_log from public, anon, authenticated, service_role;

-- The month (first day, India time) of a moment, when that month is filed; else null.
create or replace function public.books_filed_month_of(p_at timestamptz)
returns date language sql stable security definer set search_path = public as $$
  select f.month from public.books_filed_months f
   where p_at is not null and f.month = date_trunc('month', p_at at time zone 'Asia/Kolkata')::date;
$$;

-- The owner or an accountant marks a month filed (returns sent): from then on its orders are not
-- changed (corrections go through credit notes). Only a month that has ended.
create or replace function public.books_file_month(p_month date, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_month date := date_trunc('month', p_month)::date;
begin
  if auth.uid() is null or not (public.is_owner() or public.is_accountant()) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_month is null or v_month >= date_trunc('month', (now() at time zone 'Asia/Kolkata'))::date then
    raise exception 'MONTH_NOT_OVER' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.books_filed_months where month = v_month) then
    raise exception 'ALREADY_FILED' using errcode = 'P0001';
  end if;
  insert into public.books_filed_months (month, filed_by, note) values (v_month, auth.uid(), nullif(trim(p_note), ''));
  insert into public.books_month_log (month, action, by_user, note) values (v_month, 'filed', auth.uid(), nullif(trim(p_note), ''));
  return jsonb_build_object('month', v_month, 'filed', true);
end;
$$;

-- Only the owner opens a filed month again, with the reason (kept in the log).
create or replace function public.books_reopen_month(p_month date, p_note text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_month date := date_trunc('month', p_month)::date;
begin
  if auth.uid() is null or not public.is_owner() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if length(trim(coalesce(p_note, ''))) < 3 then
    raise exception 'REASON_REQUIRED' using errcode = 'P0001';
  end if;
  delete from public.books_filed_months where month = v_month;
  if not found then
    raise exception 'NOT_FILED' using errcode = 'P0001';
  end if;
  insert into public.books_month_log (month, action, by_user, note) values (v_month, 'reopened', auth.uid(), trim(p_note));
  return jsonb_build_object('month', v_month, 'filed', false);
end;
$$;

-- The last p_count months (newest first) and whether each is filed, with who filed it, and the log.
create or replace function public.books_months(p_count integer default 24)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_now date := date_trunc('month', (now() at time zone 'Asia/Kolkata'))::date;
begin
  perform public.books_check();
  return jsonb_build_object(
    'months', (select coalesce(jsonb_agg(jsonb_build_object(
        'month', to_char(m, 'YYYY-MM'), 'current', m = v_now, 'filed', f.month is not null, 'filed_at', f.filed_at,
        'filed_by', p.full_name, 'note', f.note) order by m desc), '[]'::jsonb)
      from generate_series((v_now - make_interval(months => least(greatest(coalesce(p_count, 24), 1), 120) - 1))::timestamp, v_now::timestamp, interval '1 month') g(m0)
      cross join lateral (select g.m0::date as m) x
      left join public.books_filed_months f on f.month = x.m
      left join public.profiles p on p.id = f.filed_by),
    'log', (select coalesce(jsonb_agg(jsonb_build_object('month', to_char(l.month, 'YYYY-MM'), 'action', l.action, 'at', l.at, 'by', p.full_name, 'note', l.note)
                                      order by l.at desc), '[]'::jsonb)
      from (select * from public.books_month_log order by at desc limit 50) l left join public.profiles p on p.id = l.by_user)
  );
end;
$$;

-- A person's change to an order delivered in a filed month is refused: its amounts, status,
-- delivery time, store or buyer, removing it (a void) or bringing it back (a restore). The
-- database itself (no person: pushes, pulls, the runner) is not stopped.
create or replace function public.books_orders_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_month date;
begin
  if auth.uid() is null or not exists (select 1 from public.books_filed_months) then
    return coalesce(new, old);
  end if;
  if tg_op = 'DELETE' then
    v_month := public.books_filed_month_of(old.delivered_at);
  elsif tg_op = 'INSERT' then
    v_month := public.books_filed_month_of(new.delivered_at);
  elsif (old.subtotal, old.discount, old.delivery_fee, old.handling_fee, old.total, old.status, old.delivered_at, old.store_id, old.user_id,
         old.payment_method, old.business_snapshot)
        is distinct from
        (new.subtotal, new.discount, new.delivery_fee, new.handling_fee, new.total, new.status, new.delivered_at, new.store_id, new.user_id,
         new.payment_method, new.business_snapshot) then
    v_month := coalesce(public.books_filed_month_of(old.delivered_at), public.books_filed_month_of(new.delivered_at));
  end if;
  if v_month is not null then
    raise exception 'MONTH_FILED:%', to_char(v_month, 'YYYY-MM') using errcode = 'P0001';
  end if;
  return coalesce(new, old);
end;
$$;
create trigger orders_books_guard before insert or update or delete on public.orders
  for each row execute function public.books_orders_guard();

-- The same for the lines of such an order: added, removed, or a change of item, quantity, price or tax.
create or replace function public.books_order_items_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_month date;
begin
  if auth.uid() is null or not exists (select 1 from public.books_filed_months) then
    return coalesce(new, old);
  end if;
  if tg_op = 'UPDATE' and (old.order_id, old.product_id, old.quantity, old.unit_price, old.line_total, old.taxable_value, old.tax_amount, old.gst_rate, old.hsn_code)
                          is not distinct from
                          (new.order_id, new.product_id, new.quantity, new.unit_price, new.line_total, new.taxable_value, new.tax_amount, new.gst_rate, new.hsn_code) then
    return new;
  end if;
  select public.books_filed_month_of(o.delivered_at) into v_month from public.orders o where o.id = coalesce(new.order_id, old.order_id);
  if v_month is null and tg_op = 'UPDATE' and new.order_id <> old.order_id then
    select public.books_filed_month_of(o.delivered_at) into v_month from public.orders o where o.id = old.order_id;
  end if;
  if v_month is not null then
    raise exception 'MONTH_FILED:%', to_char(v_month, 'YYYY-MM') using errcode = 'P0001';
  end if;
  return coalesce(new, old);
end;
$$;
create trigger order_items_books_guard before insert or update or delete on public.order_items
  for each row execute function public.books_order_items_guard();

-- ---------------------------------------------------------------------------
-- The Books (Console 2's service only)
-- ---------------------------------------------------------------------------
-- The company's GST state: its GSTIN in force at a date (first two digits), else its state code.
create or replace function public.books_home_state(p_at date)
returns text language sql stable security definer set search_path = public as $$
  select coalesce(
    (select left(r.number, 2) from core.registrations r join core.brands b on b.legal_entity_id = r.legal_entity_id
      where b.code = 'RATION' and r.kind = 'gstin' and r.valid_from <= p_at and (r.valid_to is null or r.valid_to >= p_at)
      order by r.valid_from desc limit 1),
    (select e.state_code from core.legal_entities e join core.brands b on b.legal_entity_id = e.id where b.code = 'RATION'));
$$;

-- The company's GSTIN in force at a date.
create or replace function public.books_home_gstin(p_at date)
returns text language sql stable security definer set search_path = public as $$
  select r.number from core.registrations r join core.brands b on b.legal_entity_id = r.legal_entity_id
   where b.code = 'RATION' and r.kind = 'gstin' and r.valid_from <= p_at and (r.valid_to is null or r.valid_to >= p_at)
   order by r.valid_from desc limit 1;
$$;

-- Every sale line of the orders delivered in a month (India time), with its GST split: CGST and
-- SGST half each within the seller's state, IGST to a business buyer in another state. The
-- seller is RATION (its dark stores and godowns) or a B2B shop (a retailer, selling under its own
-- GSTIN through RATION). B2B: the buyer has a GSTIN on the order. Lines at 0 (taken off) are left out.
create or replace function public.books_sale_lines(p_month date, p_store_id uuid, p_exclude uuid[], p_only uuid[])
returns table (
  order_id uuid, order_number text, delivered_on date, store_id uuid, store_code text, store_name text,
  seller text, seller_gstin text, b2b boolean, buyer_name text, buyer_gstin text, place_of_supply text,
  item_name text, item_code text, hsn_code text, gst_rate numeric, quantity integer, unit_price bigint,
  taxable_value bigint, cgst bigint, sgst bigint, igst bigint, tax bigint, line_total bigint, payment_method text
)
language sql stable security definer set search_path = public as $$
  with b as (
    select (date_trunc('month', p_month::timestamp) at time zone 'Asia/Kolkata') as v_from,
           ((date_trunc('month', p_month::timestamp) + interval '1 month') at time zone 'Asia/Kolkata') as v_to
  ), o as (
    select o.*, s.code as s_code, s.name as s_name, s.kind as s_kind, s.gstin as s_gstin,
           nullif(o.business_snapshot->>'gstin', '') as buyer_gstin,
           (o.delivered_at at time zone 'Asia/Kolkata')::date as d
      from public.orders o join public.stores s on s.id = o.store_id, b
     where o.delivered_at >= b.v_from and o.delivered_at < b.v_to
       and o.status::text in ('delivered', 'refunded')
       and (p_store_id is null or o.store_id = p_store_id)
       and public.report_order_passes(o.id, p_exclude, p_only)
  ), x as (
    select o.*, case when o.s_kind = 'retailer' then left(o.s_gstin, 2) else public.books_home_state(o.d) end as seller_state
      from o
  )
  select x.id, x.order_number, x.d, x.store_id, x.s_code, x.s_name,
         case when x.s_kind = 'retailer' then 'Shop: ' || x.s_name else 'RATION' end,
         case when x.s_kind = 'retailer' then x.s_gstin else public.books_home_gstin(x.d) end,
         x.buyer_gstin is not null,
         case when x.buyer_gstin is not null then x.business_snapshot->>'business_name' end,
         x.buyer_gstin,
         coalesce(left(x.buyer_gstin, 2), x.seller_state),
         i.name, p.item_code, i.hsn_code, i.gst_rate, i.quantity, i.unit_price, i.taxable_value,
         case when inter then 0 else i.tax_amount / 2 end,
         case when inter then 0 else i.tax_amount - i.tax_amount / 2 end,
         case when inter then i.tax_amount else 0 end,
         i.tax_amount, i.line_total, x.payment_method::text
    from x
    join public.order_items i on i.order_id = x.id
    left join public.products p on p.id = i.product_id
    cross join lateral (select x.buyer_gstin is not null and x.seller_state is not null and left(x.buyer_gstin, 2) <> x.seller_state as inter) t
   where i.quantity > 0
   order by x.delivered_at, x.order_number, i.name;
$$;

-- Sales register: every line, and every order with its fees and total.
create or replace function public.books_sales_register(p_month date, p_store_id uuid default null, p_exclude uuid[] default null, p_only uuid[] default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_from timestamptz := (date_trunc('month', p_month::timestamp) at time zone 'Asia/Kolkata');
  v_to timestamptz := ((date_trunc('month', p_month::timestamp) + interval '1 month') at time zone 'Asia/Kolkata');
begin
  perform public.books_check();
  return (
    with l as (select * from public.books_sale_lines(p_month, p_store_id, p_exclude, p_only)),
    o as (
      select o.id, o.order_number, (o.delivered_at at time zone 'Asia/Kolkata')::date as d, s.code as store_code,
             case when s.kind = 'retailer' then 'Shop: ' || s.name else 'RATION' end as seller,
             nullif(o.business_snapshot->>'gstin', '') as buyer_gstin, o.business_snapshot->>'business_name' as buyer_name,
             o.subtotal, o.discount, o.delivery_fee, o.handling_fee, o.tip, o.total, o.payment_method::text as payment_method, o.delivered_at
        from public.orders o join public.stores s on s.id = o.store_id
       where o.delivered_at >= v_from and o.delivered_at < v_to and o.status::text in ('delivered', 'refunded')
         and (p_store_id is null or o.store_id = p_store_id) and public.report_order_passes(o.id, p_exclude, p_only)
    ), ot as (
      select l.order_id, sum(l.taxable_value) as taxable, sum(l.tax) as tax, sum(l.line_total) as items from l group by l.order_id
    )
    select jsonb_build_object(
      'month', to_char(p_month, 'YYYY-MM'),
      'lines', coalesce((select jsonb_agg(jsonb_build_object(
          'order_number', l.order_number, 'date', l.delivered_on, 'store', l.store_code, 'seller', l.seller, 'seller_gstin', l.seller_gstin,
          'type', case when l.b2b then 'B2B' else 'B2C' end, 'buyer_name', l.buyer_name, 'buyer_gstin', l.buyer_gstin,
          'place_of_supply', l.place_of_supply, 'item', l.item_name, 'item_code', l.item_code, 'hsn', l.hsn_code, 'gst_rate', l.gst_rate,
          'quantity', l.quantity, 'unit_price', l.unit_price, 'taxable_value', l.taxable_value, 'cgst', l.cgst, 'sgst', l.sgst, 'igst', l.igst,
          'tax', l.tax, 'line_total', l.line_total)) from l), '[]'::jsonb),
      'orders', coalesce((select jsonb_agg(jsonb_build_object(
          'order_number', o.order_number, 'date', o.d, 'store', o.store_code, 'seller', o.seller,
          'type', case when o.buyer_gstin is not null then 'B2B' else 'B2C' end,
          'buyer_name', case when o.buyer_gstin is not null then o.buyer_name end, 'buyer_gstin', o.buyer_gstin,
          'items', coalesce(ot.items, 0), 'taxable_value', coalesce(ot.taxable, 0), 'tax', coalesce(ot.tax, 0),
          'discount', o.discount, 'delivery_fee', o.delivery_fee, 'handling_fee', o.handling_fee, 'tip', o.tip, 'total', o.total,
          'payment_method', o.payment_method) order by o.delivered_at, o.order_number)
        from o left join ot on ot.order_id = o.id), '[]'::jsonb),
      'totals', (select jsonb_build_object('orders', (select count(*) from o), 'lines', count(*), 'taxable_value', coalesce(sum(l.taxable_value), 0),
                                           'cgst', coalesce(sum(l.cgst), 0), 'sgst', coalesce(sum(l.sgst), 0), 'igst', coalesce(sum(l.igst), 0),
                                           'tax', coalesce(sum(l.tax), 0), 'line_total', coalesce(sum(l.line_total), 0),
                                           'fees', (select coalesce(sum(delivery_fee + handling_fee), 0) from o),
                                           'discounts', (select coalesce(sum(discount), 0) from o),
                                           'tips', (select coalesce(sum(tip), 0) from o),
                                           'order_totals', (select coalesce(sum(total), 0) from o))
                   from l)
    )
  );
end;
$$;

-- Purchases: supplier bills received in the month at RATION's locations (unit prices are
-- GST-inclusive, as sale prices are: the GST is worked out at the item's rate, IGST from a
-- supplier in another state), and supplier credit notes received in the month.
create or replace function public.books_purchase_lines(p_month date, p_store_id uuid)
returns table (receipt_id uuid, received_on date, supplier text, supplier_gstin text, bill text, po_number text, store_code text,
               item_name text, hsn_code text, gst_rate numeric, quantity integer, unit_price bigint, amount bigint,
               taxable_value bigint, cgst bigint, sgst bigint, igst bigint, tax bigint)
language sql stable security definer set search_path = public as $$
  with b as (
    select (date_trunc('month', p_month::timestamp) at time zone 'Asia/Kolkata') as v_from,
           ((date_trunc('month', p_month::timestamp) + interval '1 month') at time zone 'Asia/Kolkata') as v_to
  ), r as (
    select r.*, po.po_number, po.store_id, s.code as s_code, sup.name as sup_name, sup.gstin as sup_gstin,
           (r.received_at at time zone 'Asia/Kolkata')::date as d
      from public.purchase_receipts r
      join public.purchase_orders po on po.id = r.purchase_order_id
      join public.stores s on s.id = po.store_id
      join public.suppliers sup on sup.id = po.supplier_id, b
     where r.received_at >= b.v_from and r.received_at < b.v_to and (p_store_id is null or po.store_id = p_store_id)
  ), l as (
    select r.*, e.line, coalesce((e.line->>'received')::int, 0) as qty,
           coalesce(nullif(e.line->>'unit_price', '')::bigint, pol.unit_price, 0) as price,
           coalesce(nullif(e.line->>'product_id', '')::uuid, pol.product_id) as pid
      from r cross join lateral jsonb_array_elements(r.lines) e(line)
      left join public.purchase_order_lines pol on pol.id = nullif(e.line->>'line_id', '')::uuid
  ), v as (
    select l.*, p.name as p_name, p.hsn_code as p_hsn, coalesce(p.tax_rate, 0) as rate, (l.qty * l.price)::bigint as amt,
           round(l.qty * l.price * 100.0 / (100 + coalesce(p.tax_rate, 0)))::bigint as taxable,
           l.sup_gstin is not null and public.books_home_state(l.d) is not null and left(l.sup_gstin, 2) <> public.books_home_state(l.d) as inter
      from l left join public.products p on p.id = l.pid
     where l.qty > 0
  )
  select v.id, v.d, v.sup_name, v.sup_gstin, v.bill_reference, v.po_number, v.s_code, v.p_name, v.p_hsn, v.rate, v.qty, v.price, v.amt,
         v.taxable,
         case when v.inter then 0 else (v.amt - v.taxable) / 2 end,
         case when v.inter then 0 else (v.amt - v.taxable) - (v.amt - v.taxable) / 2 end,
         case when v.inter then v.amt - v.taxable else 0 end,
         v.amt - v.taxable
    from v order by v.received_at, v.po_number, v.p_name;
$$;

create or replace function public.books_purchases(p_month date, p_store_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_from timestamptz := (date_trunc('month', p_month::timestamp) at time zone 'Asia/Kolkata');
  v_to timestamptz := ((date_trunc('month', p_month::timestamp) + interval '1 month') at time zone 'Asia/Kolkata');
begin
  perform public.books_check();
  return (
    with l as (select * from public.books_purchase_lines(p_month, p_store_id))
    select jsonb_build_object(
      'month', to_char(p_month, 'YYYY-MM'),
      'bills', coalesce((select jsonb_agg(x order by x->>'date', x->>'po_number') from (
          select jsonb_build_object('date', min(received_on), 'supplier', min(supplier), 'supplier_gstin', min(supplier_gstin), 'bill', min(bill),
                                    'po_number', min(po_number), 'store', min(store_code), 'lines', count(*), 'amount', sum(amount),
                                    'taxable_value', sum(taxable_value), 'cgst', sum(cgst), 'sgst', sum(sgst), 'igst', sum(igst), 'tax', sum(tax)) as x
            from l group by receipt_id) b), '[]'::jsonb),
      'lines', coalesce((select jsonb_agg(jsonb_build_object(
          'date', received_on, 'supplier', supplier, 'supplier_gstin', supplier_gstin, 'bill', bill, 'po_number', po_number, 'store', store_code,
          'item', item_name, 'hsn', hsn_code, 'gst_rate', gst_rate, 'quantity', quantity, 'unit_price', unit_price, 'amount', amount,
          'taxable_value', taxable_value, 'cgst', cgst, 'sgst', sgst, 'igst', igst, 'tax', tax)) from l), '[]'::jsonb),
      'credit_notes', coalesce((select jsonb_agg(jsonb_build_object(
          'date', (c.closed_at at time zone 'Asia/Kolkata')::date, 'supplier', sup.name, 'supplier_gstin', sup.gstin, 'reference', c.reference,
          'reason', c.reason, 'store', s.code, 'amount', coalesce(c.credited_amount, c.amount)) order by c.closed_at)
        from public.supplier_claims c join public.suppliers sup on sup.id = c.supplier_id left join public.stores s on s.id = c.store_id
       where c.status = 'credited' and c.closed_at >= v_from and c.closed_at < v_to and (p_store_id is null or c.store_id = p_store_id)), '[]'::jsonb),
      'totals', (select jsonb_build_object('bills', count(distinct receipt_id), 'amount', coalesce(sum(amount), 0), 'taxable_value', coalesce(sum(taxable_value), 0),
                                           'cgst', coalesce(sum(cgst), 0), 'sgst', coalesce(sum(sgst), 0), 'igst', coalesce(sum(igst), 0), 'tax', coalesce(sum(tax), 0))
                   from l)
    )
  );
end;
$$;

-- GST summary: RATION's own sales by rate, by HSN, B2B by the buyer's GSTIN (each order), B2C by
-- rate and place of supply (GSTR-1); the 3B figures (outward supplies, and the input tax on the
-- month's purchases); and what B2B shops sold through RATION (their own GSTINs; for the e-commerce
-- operator's TCS return).
create or replace function public.books_gst_summary(p_month date, p_store_id uuid default null, p_exclude uuid[] default null, p_only uuid[] default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.books_check();
  return (
    with l as (select * from public.books_sale_lines(p_month, p_store_id, p_exclude, p_only)),
    own as (select * from l where seller = 'RATION'),
    pur as (select * from public.books_purchase_lines(p_month, p_store_id))
    select jsonb_build_object(
      'month', to_char(p_month, 'YYYY-MM'),
      'gstin', public.books_home_gstin((date_trunc('month', p_month::timestamp) + interval '1 month' - interval '1 day')::date),
      'by_rate', coalesce((select jsonb_agg(jsonb_build_object('gst_rate', gst_rate, 'lines', n, 'taxable_value', t, 'cgst', c, 'sgst', s, 'igst', i, 'tax', tx, 'value', v) order by gst_rate)
        from (select gst_rate, count(*) n, sum(taxable_value) t, sum(cgst) c, sum(sgst) s, sum(igst) i, sum(tax) tx, sum(line_total) v from own group by gst_rate) r), '[]'::jsonb),
      'by_hsn', coalesce((select jsonb_agg(jsonb_build_object('hsn', coalesce(hsn_code, '(none)'), 'gst_rate', gst_rate, 'quantity', q, 'taxable_value', t, 'cgst', c, 'sgst', s, 'igst', i, 'tax', tx, 'value', v)
                                           order by hsn_code nulls first, gst_rate)
        from (select hsn_code, gst_rate, sum(quantity) q, sum(taxable_value) t, sum(cgst) c, sum(sgst) s, sum(igst) i, sum(tax) tx, sum(line_total) v from own group by hsn_code, gst_rate) h), '[]'::jsonb),
      'b2b', coalesce((select jsonb_agg(jsonb_build_object('buyer_gstin', buyer_gstin, 'buyer_name', buyer_name, 'order_number', order_number, 'date', delivered_on,
                                                           'place_of_supply', place_of_supply, 'gst_rate', gst_rate, 'taxable_value', t, 'cgst', c, 'sgst', s, 'igst', i, 'tax', tx, 'value', v)
                                        order by buyer_gstin, delivered_on, order_number, gst_rate)
        from (select buyer_gstin, min(buyer_name) buyer_name, order_number, min(delivered_on) delivered_on, min(place_of_supply) place_of_supply, gst_rate,
                     sum(taxable_value) t, sum(cgst) c, sum(sgst) s, sum(igst) i, sum(tax) tx, sum(line_total) v
                from own where b2b group by buyer_gstin, order_number, gst_rate) x), '[]'::jsonb),
      'b2c', coalesce((select jsonb_agg(jsonb_build_object('place_of_supply', place_of_supply, 'gst_rate', gst_rate, 'orders', o, 'taxable_value', t, 'cgst', c, 'sgst', s, 'igst', i, 'tax', tx, 'value', v)
                                        order by place_of_supply, gst_rate)
        from (select place_of_supply, gst_rate, count(distinct order_id) o, sum(taxable_value) t, sum(cgst) c, sum(sgst) s, sum(igst) i, sum(tax) tx, sum(line_total) v
                from own where not b2b group by place_of_supply, gst_rate) x), '[]'::jsonb),
      'gstr3b', jsonb_build_object(
        'outward_taxable_value', (select coalesce(sum(taxable_value), 0) from own where gst_rate > 0),
        'outward_igst', (select coalesce(sum(igst), 0) from own), 'outward_cgst', (select coalesce(sum(cgst), 0) from own),
        'outward_sgst', (select coalesce(sum(sgst), 0) from own),
        'nil_rated_value', (select coalesce(sum(line_total), 0) from own where gst_rate = 0),
        'input_igst', (select coalesce(sum(igst), 0) from pur), 'input_cgst', (select coalesce(sum(cgst), 0) from pur),
        'input_sgst', (select coalesce(sum(sgst), 0) from pur)),
      'shops', coalesce((select jsonb_agg(jsonb_build_object('seller', seller, 'seller_gstin', seller_gstin, 'orders', o, 'taxable_value', t, 'tax', tx, 'value', v) order by seller)
        from (select seller, seller_gstin, count(distinct order_id) o, sum(taxable_value) t, sum(tax) tx, sum(line_total) v from l where seller <> 'RATION' group by seller, seller_gstin) x), '[]'::jsonb)
    )
  );
end;
$$;

-- Payments and settlements: online payments by gateway account (the merchant account in force when
-- the payment was made, from core.payment_accounts) and method, each payment with the gateway's
-- payment id (to match the gateway's settlement report); pay on delivery collected (cash or UPI);
-- RATION wallet payments; refunds sent (to the original payment, and to the wallet); wallet credits.
create or replace function public.books_payments(p_month date, p_store_id uuid default null, p_exclude uuid[] default null, p_only uuid[] default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_from timestamptz := (date_trunc('month', p_month::timestamp) at time zone 'Asia/Kolkata');
  v_to timestamptz := ((date_trunc('month', p_month::timestamp) + interval '1 month') at time zone 'Asia/Kolkata');
begin
  perform public.books_check();
  return (
    with pay as (
      select p.*, o.order_number, o.store_id,
             acct.merchant_ref, acct.mode as account_mode, acct.label as account_label
        from public.payments p join public.orders o on o.id = p.order_id
        left join lateral (
          select a.merchant_ref, a.mode, a.label from core.payment_accounts a
           where (a.id = p.payment_account_id)
              or (p.payment_account_id is null and a.provider = p.provider and a.legal_entity_id = p.legal_entity_id
                  and a.valid_from <= p.created_at and (a.valid_to is null or a.valid_to > p.created_at))
           order by (a.id = p.payment_account_id) desc, (a.mode = 'live') desc, a.valid_from desc limit 1) acct on true
       where (p_store_id is null or o.store_id = p_store_id) and public.report_order_passes(p.order_id, p_exclude, p_only)
    ), online as (
      select * from pay where public.is_gateway(provider) and provider_payment_id is not null
         and status::text in ('captured', 'refunded', 'partially_refunded') and created_at >= v_from and created_at < v_to
    ), cod as (
      select * from pay where method::text = 'cod' and collected_at >= v_from and collected_at < v_to
    ), wal as (
      select * from pay where method::text = 'ration_wallet' and status::text in ('captured', 'refunded', 'partially_refunded') and created_at >= v_from and created_at < v_to
    ), ref as (
      select r.*, pay.provider, pay.order_number, pay.merchant_ref, pay.account_mode
        from public.refunds r join pay on pay.id = r.payment_id
       where r.status = 'processed' and coalesce(r.processed_at, r.updated_at) >= v_from and coalesce(r.processed_at, r.updated_at) < v_to
    ), wt as (
      select w.*, o.order_number from public.wallet_transactions w left join public.orders o on o.id = w.order_id
       where w.created_at >= v_from and w.created_at < v_to
         and (p_store_id is null or o.store_id = p_store_id)
         and (w.order_id is null and p_only is null or w.order_id is not null and public.report_order_passes(w.order_id, p_exclude, p_only))
    )
    select jsonb_build_object(
      'month', to_char(p_month, 'YYYY-MM'),
      'by_account', coalesce((select jsonb_agg(jsonb_build_object('provider', provider, 'merchant_id', merchant_ref, 'mode', account_mode, 'method', method,
                                                                  'payments', n, 'amount', amt) order by provider, merchant_ref, method)
        from (select provider, merchant_ref, account_mode, method::text as method, count(*) n, sum(amount) amt from online group by 1, 2, 3, 4) x), '[]'::jsonb),
      'online', coalesce((select jsonb_agg(jsonb_build_object('date', (created_at at time zone 'Asia/Kolkata')::date, 'order_number', order_number,
                                                              'provider', provider, 'merchant_id', merchant_ref, 'method', method::text, 'payment_id', provider_payment_id,
                                                              'amount', amount, 'status', status::text) order by created_at) from online), '[]'::jsonb),
      'cash', coalesce((select jsonb_agg(jsonb_build_object('collected_via', collected_via, 'payments', n, 'amount', amt) order by collected_via)
        from (select coalesce(collected_via, 'cash') as collected_via, count(*) n, sum(amount) amt from cod group by 1) x), '[]'::jsonb),
      'wallet_payments', jsonb_build_object('payments', (select count(*) from wal), 'amount', (select coalesce(sum(amount), 0) from wal)),
      'refunds', coalesce((select jsonb_agg(jsonb_build_object('date', (coalesce(processed_at, updated_at) at time zone 'Asia/Kolkata')::date, 'order_number', order_number,
                                                               'provider', provider, 'merchant_id', merchant_ref, 'refund_id', provider_refund_id, 'amount', amount)
                                            order by coalesce(processed_at, updated_at)) from ref), '[]'::jsonb),
      'wallet', coalesce((select jsonb_agg(jsonb_build_object('kind', kind, 'direction', case when credit then 'credit' else 'debit' end, 'entries', n, 'amount', amt)
                                           order by kind, credit)
        from (select wt.kind, (wt.amount > 0) as credit, count(*) n, sum(abs(wt.amount)) amt from wt group by wt.kind, (wt.amount > 0)) x), '[]'::jsonb),
      'totals', jsonb_build_object(
        'online', (select coalesce(sum(amount), 0) from online), 'cash', (select coalesce(sum(amount), 0) from cod where coalesce(collected_via, 'cash') = 'cash'),
        'upi_at_door', (select coalesce(sum(amount), 0) from cod where collected_via = 'upi'), 'wallet_payments', (select coalesce(sum(amount), 0) from wal),
        'refunds', (select coalesce(sum(amount), 0) from ref),
        'refunds_to_wallet', (select coalesce(sum(amount), 0) from wt where kind = 'refund' and amount > 0),
        'wallet_credits', (select coalesce(sum(amount), 0) from wt where amount > 0))
    )
  );
end;
$$;

-- Stock value: each RATION location's stock at the start and the end of the month (quantities as
-- the net register counts them, with Console 2's lists: p_exclude hides the lines of those orders,
-- p_adjust takes the stock added back for them off the deliveries), valued at the item's latest
-- cost before that moment (the last delivery with a cost, else its current cost).
create or replace function public.books_stock_value(p_month date, p_store_id uuid default null, p_exclude uuid[] default null, p_adjust jsonb default null)
returns jsonb language plpgsql stable security definer set search_path = public set "TimeZone" to 'Asia/Kolkata' as $$
declare
  v_first date := date_trunc('month', p_month::timestamp)::date;
  v_last date := (date_trunc('month', p_month::timestamp) + interval '1 month' - interval '1 day')::date;
begin
  perform public.books_check();
  return (
    with n as (
      select n.* from public.report_stock_net_core(v_first, v_last, p_store_id, null, p_exclude, p_adjust) n
        join public.stores s on s.id = n.store_id
       where s.kind <> 'retailer'
    ), c as (
      select n.*,
             coalesce((select m.unit_cost from public.stock_movements m where m.store_id = n.store_id and m.product_id = n.product_id and m.unit_cost is not null
                         and m.created_at < v_first::timestamptz order by m.created_at desc limit 1),
                      (select ic.last_unit_cost from public.inventory_costs ic where ic.store_id = n.store_id and ic.product_id = n.product_id)) as open_cost,
             coalesce((select m.unit_cost from public.stock_movements m where m.store_id = n.store_id and m.product_id = n.product_id and m.unit_cost is not null
                         and m.created_at < (v_last + 1)::timestamptz order by m.created_at desc limit 1),
                      (select ic.last_unit_cost from public.inventory_costs ic where ic.store_id = n.store_id and ic.product_id = n.product_id)) as close_cost
        from n
    )
    select jsonb_build_object(
      'month', to_char(p_month, 'YYYY-MM'),
      'stores', coalesce((select jsonb_agg(jsonb_build_object('store', store_code, 'name', store_name, 'items', k, 'opening_value', ov, 'closing_value', cv,
                                                              'uncosted_items', u) order by store_name)
        from (select store_code, store_name, count(*) k, sum(greatest(opening, 0) * coalesce(open_cost, 0)) ov, sum(greatest(closing, 0) * coalesce(close_cost, 0)) cv,
                     count(*) filter (where close_cost is null and closing > 0) u
                from c group by store_code, store_name) x), '[]'::jsonb),
      'items', coalesce((select jsonb_agg(jsonb_build_object('store', store_code, 'item_code', item_code, 'item', product_name, 'unit', unit_label,
                                                             'opening', opening, 'opening_cost', open_cost, 'opening_value', greatest(opening, 0) * coalesce(open_cost, 0),
                                                             'inward', inward, 'outward', outward, 'closing', closing, 'closing_cost', close_cost,
                                                             'closing_value', greatest(closing, 0) * coalesce(close_cost, 0)) order by store_name, product_name)
        from c), '[]'::jsonb),
      'totals', jsonb_build_object('opening_value', (select coalesce(sum(greatest(opening, 0) * coalesce(open_cost, 0)), 0) from c),
                                   'closing_value', (select coalesce(sum(greatest(closing, 0) * coalesce(close_cost, 0)), 0) from c))
    )
  );
end;
$$;

-- Rider pay: what each RATION rider earned in the month (deliveries made, pay and tips) and what
-- the company paid them, with bonuses and deductions (not cancelled ones). Riders are named: their
-- pay is the company's cost.
create or replace function public.books_rider_pay(p_month date, p_store_id uuid default null, p_exclude uuid[] default null, p_only uuid[] default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_from timestamptz := (date_trunc('month', p_month::timestamp) at time zone 'Asia/Kolkata');
  v_to timestamptz := ((date_trunc('month', p_month::timestamp) + interval '1 month') at time zone 'Asia/Kolkata');
  v_first date := date_trunc('month', p_month::timestamp)::date;
  v_next date := (date_trunc('month', p_month::timestamp) + interval '1 month')::date;
begin
  perform public.books_check();
  return (
    with l as (
      select * from public.rider_tab_lines t
       where t.status = 'earned' and t.earned_at >= v_from and t.earned_at < v_to
         and (p_store_id is null or t.store_id = p_store_id) and public.report_order_passes(t.order_id, p_exclude, p_only)
    ), e as (
      select * from public.rider_tab_entries x
       where x.cancelled_at is null and x.paid_on >= v_first and x.paid_on < v_next and p_store_id is null
    ), riders as (
      select rider_id from l union select rider_id from e
    )
    select jsonb_build_object(
      'month', to_char(p_month, 'YYYY-MM'),
      'riders', coalesce((select jsonb_agg(jsonb_build_object(
          'rider', coalesce(p.full_name, 'Rider'), 'deliveries', coalesce(le.n, 0), 'km', coalesce(le.km, 0), 'pay', coalesce(le.pay, 0), 'tips', coalesce(le.tip, 0),
          'earned', coalesce(le.amount, 0), 'bonuses', coalesce(ee.bonus, 0), 'deductions', coalesce(ee.deduction, 0),
          'paid_cash', coalesce(ee.cash, 0), 'paid_upi', coalesce(ee.upi, 0), 'paid_bank', coalesce(ee.bank, 0), 'paid', coalesce(ee.paid, 0))
          order by p.full_name nulls last)
        from riders r
        left join public.profiles p on p.id = r.rider_id
        left join (select rider_id, count(*) n, sum(km) km, sum(pay) pay, sum(tip) tip, sum(amount) amount from l group by rider_id) le on le.rider_id = r.rider_id
        left join (select rider_id, sum(amount) filter (where kind = 'bonus') bonus, sum(amount) filter (where kind = 'deduction') deduction,
                          sum(amount) filter (where kind = 'payment' and method = 'cash') cash, sum(amount) filter (where kind = 'payment' and method = 'upi') upi,
                          sum(amount) filter (where kind = 'payment' and method = 'bank') bank, sum(amount) filter (where kind = 'payment') paid
                     from e group by rider_id) ee on ee.rider_id = r.rider_id), '[]'::jsonb),
      'payments', coalesce((select jsonb_agg(jsonb_build_object('date', e.paid_on, 'rider', coalesce(p.full_name, 'Rider'), 'kind', e.kind, 'method', e.method,
                                                                'amount', e.amount, 'note', e.note) order by e.paid_on, e.created_at)
        from e left join public.profiles p on p.id = e.rider_id), '[]'::jsonb),
      'totals', jsonb_build_object('deliveries', (select count(*) from l), 'pay', (select coalesce(sum(pay), 0) from l), 'tips', (select coalesce(sum(tip), 0) from l),
                                   'earned', (select coalesce(sum(amount), 0) from l),
                                   'bonuses', (select coalesce(sum(amount), 0) from e where kind = 'bonus'),
                                   'deductions', (select coalesce(sum(amount), 0) from e where kind = 'deduction'),
                                   'paid', (select coalesce(sum(amount), 0) from e where kind = 'payment'))
    )
  );
end;
$$;

-- The Company page's data, for the Books (Company and payment accounts).
create or replace function public.books_company()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.books_check();
  return core.company_snapshot('RATION') - 'log';
end;
$$;

-- No app role runs the Books, their helpers or the guards: only Console 2's service (the database
-- owner), as the person it serves.
do $$
declare
  f text;
begin
  foreach f in array array[
    'public.books_check()', 'public.books_filed_month_of(timestamptz)', 'public.books_file_month(date, text)', 'public.books_reopen_month(date, text)',
    'public.books_months(integer)', 'public.books_orders_guard()', 'public.books_order_items_guard()', 'public.books_home_state(date)',
    'public.books_home_gstin(date)', 'public.books_sale_lines(date, uuid, uuid[], uuid[])', 'public.books_sales_register(date, uuid, uuid[], uuid[])',
    'public.books_purchase_lines(date, uuid)', 'public.books_purchases(date, uuid)', 'public.books_gst_summary(date, uuid, uuid[], uuid[])',
    'public.books_payments(date, uuid, uuid[], uuid[])', 'public.books_stock_value(date, uuid, uuid[], jsonb)',
    'public.books_rider_pay(date, uuid, uuid[], uuid[])', 'public.books_company()'] loop
    execute format('revoke execute on function %s from public, anon, authenticated, service_role', f);
    if exists (select 1 from pg_roles where rolname = 'ai_service') then
      execute format('revoke execute on function %s from ai_service', f);
    end if;
  end loop;
  foreach f in array array['core.company_snapshot(text)', 'core.company_note(text, uuid, jsonb, jsonb)', 'core.registration_problem(text, text)', 'core.clean_phone(text)'] loop
    execute format('revoke execute on function %s from public', f);
  end loop;
end $$;
