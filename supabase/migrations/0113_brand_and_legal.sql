-- 0113 (brandlegal build, 27 Nov 2026): one brand, RationMart, and the legal pages' needs.
--
-- 1. The brand is RationMart (decided 26 Nov 2026), on rationmart.in, with support@rationmart.in and
--    grievance@rationmart.in (the addresses exist since 26 Nov 2026). The brand's code stays RATION:
--    it is a key (company_details('RATION'), default_brand_id(), the RT order prefix), not a name.
-- 2. The trademark's state (none / applied / registered), so screens show RationMart™ while the
--    application is pending and RationMart® only once it is granted; and "FSSAI applied for" while
--    the company's licence number is not issued yet. Both on Console > Company, logged as before.
-- 3. The privacy notice at first login (DPDP Act): who agreed to which version, and when.

-- ---------------------------------------------------------------------------------------------
-- 1. The brand
-- ---------------------------------------------------------------------------------------------
alter table core.brands add column trademark text not null default 'none' check (trademark in ('none', 'applied', 'registered'));
alter table core.legal_entities add column fssai_applied boolean not null default false;

-- The owner's lawyer applied to register RationMart on 26 Nov 2026 (fee paid); the FSSAI licence is
-- applied for, number not issued yet. The grievance officer's name and phone are the owner's to fill.
update core.brands
   set name = 'RationMart', website = 'https://rationmart.in', support_email = 'support@rationmart.in',
       grievance_officer_email = coalesce(grievance_officer_email, 'grievance@rationmart.in'), trademark = 'applied'
 where code = 'RATION';
update core.legal_entities set fssai_applied = true where code = 'ZRP';

-- ---------------------------------------------------------------------------------------------
-- 2. The Company page and the public details
-- ---------------------------------------------------------------------------------------------
-- core.company_snapshot: latest was 0075_books_and_company.sql (adds the trademark and fssai_applied).
create or replace function core.company_snapshot(p_brand text default 'RATION')
returns jsonb language sql stable security definer set search_path = core, public as $$
  select jsonb_build_object(
    'entity', jsonb_build_object('id', e.id, 'code', e.code, 'legal_name', e.legal_name, 'entity_type', e.entity_type,
                                 'registered_address', e.registered_address, 'state_code', e.state_code, 'email', e.email,
                                 'phone', e.phone, 'website', e.website, 'fssai_applied', e.fssai_applied),
    'brand', jsonb_build_object('id', b.id, 'code', b.code, 'name', b.name, 'website', b.website, 'support_email', b.support_email,
                                'support_phone', b.support_phone, 'support_whatsapp', b.support_whatsapp,
                                'grievance_officer_name', b.grievance_officer_name, 'grievance_officer_email', b.grievance_officer_email,
                                'grievance_officer_phone', b.grievance_officer_phone, 'trademark', b.trademark),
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

-- For the website and apps' legal, about and contact pages and the footer.
-- public.company_details: latest was 0102_india_days_rest.sql. Adds the trademark, fssai_applied,
-- and the grievance officer as soon as either the name or the address is set (grievance@rationmart.in
-- exists before the owner names the officer).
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
    'cin', (select number from core.registrations r where r.legal_entity_id = e.id and r.kind = 'cin' and r.valid_from <= core.ist_today() and (r.valid_to is null or r.valid_to >= core.ist_today()) order by r.valid_from desc limit 1),
    'gstin', (select number from core.registrations r where r.legal_entity_id = e.id and r.kind = 'gstin' and r.valid_from <= core.ist_today() and (r.valid_to is null or r.valid_to >= core.ist_today()) order by (r.state_code = e.state_code) desc nulls last, r.valid_from desc limit 1),
    'fssai', (select number from core.registrations r where r.legal_entity_id = e.id and r.kind = 'fssai' and r.valid_from <= core.ist_today() and (r.valid_to is null or r.valid_to >= core.ist_today()) order by r.valid_from desc limit 1),
    'fssai_applied', e.fssai_applied,
    'trademark', b.trademark,
    'grievance_officer', case when b.grievance_officer_name is not null or b.grievance_officer_email is not null
                              then jsonb_build_object('name', b.grievance_officer_name, 'email', b.grievance_officer_email, 'phone', b.grievance_officer_phone) end
  )
  from core.brands b join core.legal_entities e on e.id = b.legal_entity_id
  where b.code = upper(p_brand) and b.is_active;
$$;
grant execute on function public.company_details(text) to anon, authenticated;

-- public.admin_company_save: latest was 0075_books_and_company.sql. Also takes trademark ('none',
-- 'applied' or 'registered') and fssai_applied (true or false). Everything else as before.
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
                 'support_whatsapp', 'grievance_officer_name', 'grievance_officer_email', 'grievance_officer_phone',
                 'trademark', 'fssai_applied') then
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
  if p ? 'trademark' then
    if coalesce(p->>'trademark', '') not in ('none', 'applied', 'registered') then
      raise exception 'BAD_TRADEMARK' using errcode = 'P0001';
    end if;
    v_brand.trademark := p->>'trademark';
  end if;
  if p ? 'fssai_applied' then
    if jsonb_typeof(p->'fssai_applied') <> 'boolean' then
      raise exception 'BAD_REQUEST' using errcode = 'P0001';
    end if;
    v_entity.fssai_applied := (p->>'fssai_applied')::boolean;
  end if;
  if (v_entity.email is not null and v_entity.email !~ v_email) or (v_brand.support_email is not null and v_brand.support_email !~ v_email)
     or (v_brand.grievance_officer_email is not null and v_brand.grievance_officer_email !~ v_email) then
    raise exception 'BAD_EMAIL' using errcode = 'P0001';
  end if;
  if v_entity.website is not null and v_entity.website !~ '^https?://' then
    raise exception 'BAD_WEBSITE' using errcode = 'P0001';
  end if;

  update core.legal_entities
     set legal_name = v_entity.legal_name, registered_address = v_entity.registered_address, state_code = v_entity.state_code,
         email = v_entity.email, phone = v_entity.phone, website = v_entity.website, fssai_applied = v_entity.fssai_applied
   where id = v_entity.id;
  update core.brands
     set support_email = v_brand.support_email, support_phone = v_brand.support_phone, support_whatsapp = v_brand.support_whatsapp,
         grievance_officer_name = v_brand.grievance_officer_name, grievance_officer_email = v_brand.grievance_officer_email,
         grievance_officer_phone = v_brand.grievance_officer_phone, trademark = v_brand.trademark
   where id = v_brand.id;
  perform core.company_note('details', v_entity.id, jsonb_build_object('entity', v_before->'entity', 'brand', v_before->'brand'),
                            jsonb_build_object('entity', core.company_snapshot(p_brand)->'entity', 'brand', core.company_snapshot(p_brand)->'brand'));
  return core.company_snapshot(p_brand);
end;
$$;
revoke execute on function public.admin_company_save(jsonb, text) from public, anon, service_role;
grant execute on function public.admin_company_save(jsonb, text) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 3. The privacy notice at first login (DPDP Act, section 5)
-- ---------------------------------------------------------------------------------------------
-- The notice's text is in the code (packages/shared/src/legal.ts, reviewed by the lawyer with the
-- legal pages); its version is saved here with the time the person pressed "I agree". A new version
-- of the notice asks everyone again. The first agreement to a version is the one kept.
create table public.privacy_notice_acks (
  user_id uuid not null references public.profiles (id) on delete cascade,
  version text not null check (version ~ '^[0-9A-Za-z._-]{1,40}$'),
  agreed_at timestamptz not null default now(),
  via text not null check (via in ('web', 'app', 'delivery_app')),
  primary key (user_id, version)
);
alter table public.privacy_notice_acks enable row level security;  -- read and written through the functions below
revoke all on table public.privacy_notice_acks from public, anon, authenticated, service_role;

-- "I agree": saves the time (once per version) and answers what is saved.
create or replace function public.privacy_notice_agree(p_version text, p_via text default 'app')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r public.privacy_notice_acks%rowtype;
begin
  if auth.uid() is null then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_version is null or p_version !~ '^[0-9A-Za-z._-]{1,40}$' or coalesce(p_via, '') not in ('web', 'app', 'delivery_app') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  insert into public.privacy_notice_acks (user_id, version, via) values (auth.uid(), p_version, p_via) on conflict do nothing;
  select * into r from public.privacy_notice_acks where user_id = auth.uid() and version = p_version;
  return jsonb_build_object('version', r.version, 'agreed_at', r.agreed_at, 'via', r.via);
end;
$$;

-- The person's own latest agreement (null: never agreed), so the apps know whether to show the notice.
create or replace function public.my_privacy_notice()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('version', a.version, 'agreed_at', a.agreed_at, 'via', a.via)
    from public.privacy_notice_acks a
   where a.user_id = auth.uid()
   order by a.agreed_at desc
   limit 1;
$$;

-- Admins and support: when a customer agreed to which notice (proof of consent).
create or replace function public.admin_privacy_notice_acks(p_user_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.is_admin() or public.current_role() = 'support') then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('version', a.version, 'agreed_at', a.agreed_at, 'via', a.via) order by a.agreed_at desc)
                     from public.privacy_notice_acks a where a.user_id = p_user_id), '[]'::jsonb);
end;
$$;

-- Nothing here runs without a login (0062).
revoke execute on function public.privacy_notice_agree(text, text), public.my_privacy_notice(), public.admin_privacy_notice_acks(uuid)
  from public, anon, service_role;
grant execute on function public.privacy_notice_agree(text, text), public.my_privacy_notice(), public.admin_privacy_notice_acks(uuid)
  to authenticated;
