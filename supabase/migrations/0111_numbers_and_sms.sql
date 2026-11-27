-- 0111: RATION's numbers in letters and digits only, and the SMS messages ready for DLT (decided
-- 26 Nov 2026; the reviewers' list, point 6, and "SMS messages ready for DLT").
--
-- 1. No hyphens in any RATION number. TRAI's rule of Nov 2025 rejects hyphens in SMS variables, so
--    every number RATION makes is letters and digits only:
--      orders              RT26482910365571   (was RT26-482910365571; brand prefix, financial year, 12 digits)
--      help requests       RTT260000012       (was RTT26-0000012)
--      bills (invoices)    RTI260000012       (was RTI26-0000012)
--      credit notes        RTC260000012       (was RTC26-0000012)
--      purchase orders     PO261100001        (was PO2611-00001)
--      stock arrivals      INRC0126110012     (was IN-RC01-2611-0012; Influx ID: IN, location code, YYMM, number)
--    A delivery a push fits after another (Console 2 and the test system only) was IN-RC01-2611-0012.001;
--    it is now INRC0126110012D001 (D and three digits: the "decimal").
--    Not launched, so there are no old numbers to keep: nothing is renumbered and nothing reads the
--    old forms (the test system regenerates its sets in the new form).
--    Typed or said with spaces or hyphens, a number is still found: core.plain_number takes them out
--    (and a leading #) wherever a person types one (the Console's order search, logging a ticket for
--    a caller, the admin assistant's lookups), and ai_redact writes every spoken or typed form as
--    RATION writes it ("rt 26 4829 1036 5571" is RT26482910365571, "rtt 26 12" is RTT260000012).
-- 2. SMS messages ready for DLT (Console > Settings > SMS messages): each message RATION sends by SMS
--    (login code, order placed, out for delivery, delivered, refund done) with its exact text in DLT's
--    format: the brand "RationMart" in every text, at most 2 variables written {#var#}, none last, plain
--    text (Service Implicit templates), and an empty "DLT template ID" box beside it, plus the sender
--    ID (the DLT header). The owner registers the same texts on the DLT portal, then pastes the
--    template IDs. The system sends exactly that text with the values filled in (send-sms for the
--    login code, notify-order for the others); a message without a template ID is not sent. A
--    changed text needs a new DLT approval, so changing it clears its template ID. Every change is
--    in the settings log (0101).
--    Refunds: a refund finished (an online refund processed, or money back to the RATION wallet for
--    an order) asks notify-order to send "refund done" (type 'SMS').
--
-- Replaced here (latest definitions in brackets): core.next_document_number (0017),
-- core.order_display_number (0090), core.order_number_decode (0090), core.set_number_key (0090),
-- public.orders_count_record (0090), core.next_influx_id (0052), core.fitted_influx_id (0090),
-- public.ai_redact (0090), public.console_order_search (0086), public.support_log_ticket (0017),
-- public.ai_admin_rider_options (0085), public.ai_admin_po_context (0055), public.ai_admin_ticket_id
-- (0055). Altered: the default of purchase_orders.po_number (0037).
-- New: core.plain_number, core.sms_text_problem, core.sms_rupees, tables sms_settings and
-- sms_messages (with log_setting_change triggers), admin_sms_messages, admin_update_sms_message,
-- admin_update_sms_sender, triggers refunds_sms (refunds) and wallet_refund_sms (wallet_transactions).
-- As in 0062, nothing here runs through PUBLIC; each function is granted to who needs it.

-- ---------------------------------------------------------------------------------------------
-- 1. Numbers in letters and digits only
-- ---------------------------------------------------------------------------------------------
-- A number as a person typed it, as RATION writes it: capitals, no spaces, hyphens or leading #.
create or replace function core.plain_number(p_text text)
returns text language sql immutable set search_path = pg_catalog as $$
  select upper(regexp_replace(ltrim(btrim(coalesce(p_text, '')), '#'), '[[:space:]-]', '', 'g'));
$$;
revoke execute on function core.plain_number(text) from public, anon, authenticated, service_role;

-- Tickets, invoices and credit notes: RTT260000012 (prefix, type letter, financial year, 7 digits).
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
  update core.document_series set next_value = next_value + 1
   where brand_id = p_brand_id and doc_type = p_doc_type and financial_year = v_fy
  returning next_value - 1 into v_n;
  return v_prefix
    || case p_doc_type when 'invoice' then 'I' when 'credit_note' then 'C' when 'ticket' then 'T' else '' end
    || lpad((v_fy % 100)::text, 2, '0') || lpad(v_n::text, 7, '0');
end;
$$;
revoke all on function core.next_document_number(uuid, text, timestamptz) from public, anon, authenticated;

-- The number every screen shows for a count and decimal: RT26482910365571.
create or replace function core.order_display_number(p_brand_id uuid, p_count bigint, p_decimal integer, p_at timestamptz default now())
returns text language plpgsql stable security definer set search_path = core, public as $$
declare
  v_prefix text := (select order_prefix from core.brands where id = p_brand_id);
begin
  if v_prefix is null then
    raise exception 'BRAND_NOT_FOUND' using errcode = 'P0001';
  end if;
  if p_count is null or p_count < 0 or p_count >= 1000000000 or p_decimal is null or p_decimal < 0 or p_decimal > 999 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  return v_prefix || lpad((core.financial_year(p_at) % 100)::text, 2, '0')
    || lpad(core.number_permute(p_count * 1000 + p_decimal)::text, 12, '0');
end;
$$;

-- An order number back to its count and decimal (Console 2 and the test console only): the brand's
-- letters, two digits of the year, then the 12 digits. No row for a number in another shape.
create or replace function core.order_number_decode(p_number text)
returns table (order_count bigint, order_decimal integer) language plpgsql stable security definer set search_path = core, public as $$
declare
  m text[] := regexp_match(coalesce(p_number, ''), '^[A-Za-z]{1,6}[0-9]{2}([0-9]{12})$');
  v bigint;
begin
  if m is null then
    return;
  end if;
  v := core.number_permute(m[1]::bigint, true);
  order_count := v / 1000;
  order_decimal := (v % 1000)::integer;
  return next;
end;
$$;

-- As 0090; orders numbered with a key are found in the new shape (and, for safety, the old one).
create or replace function core.set_number_key(p_key text)
returns text language plpgsql security definer set search_path = core, public as $$
declare
  v_key bytea;
  v_hash text;
  v_old text;
begin
  if p_key is null or p_key !~ '^[0-9a-fA-F]{64}$' then
    raise exception 'NUMBER_KEY_INVALID' using errcode = 'P0001';
  end if;
  v_key := decode(lower(p_key), 'hex');
  v_hash := encode(sha256(v_key), 'hex');
  select key_hash into v_old from core.number_keys where kind = 'order';
  if v_old = v_hash then
    return 'same';
  end if;
  if v_old is not null and exists (select 1 from public.orders where order_number ~ '^[A-Za-z]{1,6}[0-9]{2}-?[0-9]{12}$') then
    raise exception 'NUMBER_KEY_CHANGED' using errcode = 'P0001',
      hint = 'Orders were numbered with another key: put that key back in the settings file.';
  end if;
  insert into core.number_keys (kind, key, key_hash) values ('order', v_key, v_hash)
  on conflict (kind) do update set key = excluded.key, key_hash = excluded.key_hash, set_at = now();
  return 'set';
end;
$$;

revoke execute on function core.order_display_number(uuid, bigint, integer, timestamptz), core.order_number_decode(text),
  core.set_number_key(text)
  from public, anon, authenticated, service_role;

-- The count goes with the order, read back from its number (a restored order gets its count again).
create or replace function public.orders_count_record()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.order_number ~ '^[A-Za-z]{1,6}[0-9]{14}$' and exists (select 1 from core.number_keys) then
    insert into core.order_counts (order_id, order_count, order_decimal)
    select new.id, d.order_count, d.order_decimal from core.order_number_decode(new.order_number) d
    on conflict do nothing;
  end if;
  return new;
end;
$$;
revoke execute on function public.orders_count_record() from public, anon, authenticated, service_role;

-- Purchase orders: PO261100001 (PO, YYMM, 5 digits).
alter table public.purchase_orders alter column po_number
  set default ('PO' || to_char(now(), 'YYMM') || lpad(nextval('public.purchase_order_seq')::text, 5, '0'));

-- The next Influx ID at a store for a line made at p_at: INRC0126110012 (IN, the location code,
-- YYMM, 4 digits or more). An ID already taken (a line brought in with its own) is skipped.
create or replace function core.next_influx_id(p_store_id uuid, p_at timestamptz default now())
returns text language plpgsql security definer set search_path = core, public as $$
declare
  v_code text := (select code from public.stores where id = p_store_id);
  v_period text := to_char(p_at at time zone 'Asia/Kolkata', 'YYMM');
  v_n integer;
  v_id text;
begin
  if v_code is null then
    raise exception 'STORE_NOT_FOUND' using errcode = 'P0001';
  end if;
  insert into core.influx_series (store_id, period) values (p_store_id, v_period) on conflict do nothing;
  loop
    update core.influx_series set next_value = next_value + 1
     where store_id = p_store_id and period = v_period
    returning next_value - 1 into v_n;
    v_id := 'IN' || v_code || v_period || case when v_n < 10000 then lpad(v_n::text, 4, '0') else v_n::text end;
    exit when not exists (select 1 from public.stock_movements where influx_id = v_id);
  end loop;
  return v_id;
end;
$$;
revoke execute on function core.next_influx_id(uuid, timestamptz) from public, anon, authenticated, service_role;

-- The next decimal Influx ID after the latest real delivery at a store at or before p_at
-- (INRC0126110012D001, D002, ...); with none before, IN<code><YYMM>0000D001.
create or replace function core.fitted_influx_id(p_store_id uuid, p_at timestamptz)
returns text language plpgsql security definer set search_path = core, public as $$
declare
  v_code text := (select code from public.stores where id = p_store_id);
  v_base text;
  v_n integer;
begin
  if v_code is null then
    raise exception 'STORE_NOT_FOUND' using errcode = 'P0001';
  end if;
  select influx_id into v_base from public.stock_movements
   where store_id = p_store_id and influx_id is not null and influx_id !~ 'D[0-9]{3}$' and created_at <= p_at
   order by created_at desc, id desc limit 1;
  v_base := coalesce(v_base, 'IN' || v_code || to_char(p_at at time zone 'Asia/Kolkata', 'YYMM') || '0000');
  select coalesce(max(substr(influx_id, length(v_base) + 2)::integer), 0) + 1 into v_n
    from public.stock_movements where influx_id like v_base || 'D___' and substr(influx_id, length(v_base) + 2) ~ '^[0-9]{3}$';
  if v_n > 999 then
    raise exception 'INFLUX_DECIMALS_FULL' using errcode = 'P0001';
  end if;
  return v_base || 'D' || lpad(v_n::text, 3, '0');
end;
$$;
revoke execute on function core.fitted_influx_id(uuid, timestamptz) from public, anon, authenticated, service_role;

-- ai_redact (0090): RATION's numbers in the new form. Each kind is found however it was typed or
-- said (any case, spaces or hyphens between the parts) and written as RATION writes it. The same
-- patterns, in the same order, as DOCUMENT_NUMBERS in supabase/functions/ai-assist/util.ts.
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
  for i in 1 .. coalesce(cardinality(v_kept), 0) loop
    v := replace(v, chr(57343 + i), v_kept[i]);
  end loop;
  return v;
end;
$$;

-- The Console's order search (0086): an order number typed with spaces or hyphens is found too
-- ("RT26 4829 1036 5571", "rt26-482910365571").
create or replace function public.console_order_search(p_filters jsonb default '{}'::jsonb, p_limit integer default 50, p_offset integer default 0)
returns table (id uuid, order_number text, created_at timestamptz, status text, channel text, payment_method text,
               store_id uuid, store_name text, store_code text, customer_id uuid, customer_name text, customer_phone text,
               items integer, units integer, subtotal bigint, discount bigint, delivery_fee bigint, handling_fee bigint, tip bigint,
               total bigint, coupon_code text, rider_name text, delivered_at timestamptz, cancelled_at timestamptz,
               cancel_reason text, failed boolean, total_count bigint)
language plpgsql stable security definer set search_path = public as $$
declare
  v_f jsonb := coalesce(p_filters, '{}'::jsonb);
  v_all boolean := public.is_admin() or public.is_support();
  v_q text;
  v_like text;
  v_number text;
  v_digits text;
  v_statuses text[];
  v_channel text;
  v_store uuid;
  v_payment text;
  v_from date;
  v_to date;
  v_customer uuid;
  v_failed boolean;
begin
  if auth.uid() is null
     or not (v_all or exists (select 1 from public.store_members m where m.user_id = auth.uid() and m.role in ('owner', 'staff'))) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  begin
    v_q := nullif(trim(both from ltrim(trim(coalesce(v_f->>'q', '')), '#')), '');
    v_statuses := case when jsonb_typeof(v_f->'statuses') = 'array' and jsonb_array_length(v_f->'statuses') > 0
                       then array(select jsonb_array_elements_text(v_f->'statuses')) end;
    v_channel := nullif(v_f->>'channel', '');
    v_store := nullif(v_f->>'store_id', '')::uuid;
    v_payment := nullif(v_f->>'payment_method', '');
    v_from := nullif(v_f->>'from', '')::date;
    v_to := nullif(v_f->>'to', '')::date;
    v_customer := nullif(v_f->>'customer_id', '')::uuid;
    v_failed := nullif(v_f->>'failed', '')::boolean;
  exception when invalid_text_representation or datetime_field_overflow or invalid_datetime_format then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end;
  if v_q is not null then
    v_like := '%' || replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
    -- An order number (or part of one) typed with spaces or hyphens: letters and digits only, then matched.
    v_number := case when v_q ~ '[0-9]' and v_q ~ '^[A-Za-z0-9 -]+$' then '%' || core.plain_number(v_q) || '%' end;
    v_digits := regexp_replace(v_q, '\D', '', 'g');
    -- A phone is searched by its last digits: "98765 43210", "+91 9876543210" and "43210" all match.
    v_digits := case when length(v_digits) >= 4 then '%' || right(v_digits, 10) || '%' end;
  end if;

  return query
    with hits as (
      select o.id, o.created_at, count(*) over () as n
        from public.orders o
        left join public.profiles p on p.id = o.user_id
       where (v_all or public.is_store_member(o.store_id))
         and (v_statuses is null or o.status::text = any (v_statuses))
         and (v_channel is null or o.channel = v_channel)
         and (v_store is null or o.store_id = v_store)
         and (v_payment is null or o.payment_method::text = v_payment)
         and (v_from is null or o.created_at >= (v_from::timestamp at time zone 'Asia/Kolkata'))
         and (v_to is null or o.created_at < ((v_to + 1)::timestamp at time zone 'Asia/Kolkata'))
         and (v_customer is null or o.user_id = v_customer)
         and (v_failed is null or exists (select 1 from public.failed_deliveries f where f.order_id = o.id) = v_failed)
         and (v_q is null
              or o.order_number ilike v_like
              or (v_number is not null and o.order_number ilike v_number)
              or p.full_name ilike v_like
              or o.address_snapshot->>'recipient_name' ilike v_like
              or (v_digits is not null and (p.phone like v_digits or o.address_snapshot->>'recipient_phone' like v_digits)))
       order by o.created_at desc, o.id
       limit least(greatest(coalesce(p_limit, 50), 1), 1000) offset greatest(coalesce(p_offset, 0), 0)
    )
    select o.id, o.order_number, o.created_at, o.status::text, o.channel, o.payment_method::text,
           o.store_id, s.name, s.code, o.user_id, p.full_name, p.phone,
           (select count(*)::integer from public.order_items i where i.order_id = o.id),
           (select coalesce(sum(i.quantity), 0)::integer from public.order_items i where i.order_id = o.id),
           o.subtotal, o.discount, o.delivery_fee, o.handling_fee, o.tip, o.total, o.coupon_code, r.full_name,
           o.delivered_at, o.cancelled_at, o.cancel_reason,
           exists (select 1 from public.failed_deliveries f where f.order_id = o.id), h.n
      from hits h
      join public.orders o on o.id = h.id
      join public.stores s on s.id = o.store_id
      left join public.profiles p on p.id = o.user_id
      left join public.profiles r on r.id = o.rider_id
     order by h.created_at desc, h.id;
end;
$$;

-- Log a ticket for someone who phoned (0017): the order number may be typed with spaces or hyphens.
create or replace function public.support_log_ticket(p_phone text, p_order_number text, p_category text, p_body text, p_source text, p_refund_preference text default 'wallet')
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_digits text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_user uuid;
  v_order uuid;
begin
  perform public.require_support();
  if length(v_digits) = 10 then
    v_digits := '91' || v_digits;
  end if;
  select id into v_user from public.profiles where phone = v_digits;
  if v_user is null then
    raise exception 'USER_NOT_FOUND' using errcode = 'P0001';
  end if;
  if nullif(trim(p_order_number), '') is not null then
    select id into v_order from public.orders where order_number = core.plain_number(p_order_number) and user_id = v_user;
    if v_order is null then
      raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
    end if;
  end if;
  return public.open_ticket(v_user, v_order, p_category, trim(p_body), '[]', '{}', p_refund_preference, p_source, auth.uid());
end;
$$;

-- The admin assistant's riders for an order (0085), its number however it was typed.
create or replace function public.ai_admin_rider_options(p_order_number text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  o public.orders%rowtype;
  s public.stores%rowtype;
begin
  select * into o from public.orders where order_number = core.plain_number(p_order_number);
  if not found then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
  end if;
  if not public.is_location_staff(o.store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into s from public.stores where id = o.store_id;
  return jsonb_build_object(
    'order', jsonb_build_object('order_id', o.id, 'order_number', o.order_number, 'status', o.status, 'store_id', s.id, 'store_code', s.code,
                                'has_rider', o.rider_id is not null, 'auto_assign', s.auto_assign_riders),
    'riders', coalesce((
      select jsonb_agg(x order by (x->>'active_orders')::int, (x->>'distance_m')::numeric, (x->>'delivered_today')::int)
        from (select jsonb_build_object(
                       'rider_id', rl.rider_id, 'name', coalesce(nullif(trim(p.full_name), ''), 'Rider ' || right(rl.rider_id::text, 4)),
                       'distance_m', round(extensions.st_distance(rl.location, s.location)),
                       'active_orders', (select count(*) from public.orders x where x.rider_id = rl.rider_id and x.status = any (public.rider_busy_statuses())),
                       'delivered_today', (select count(*) from public.orders x where x.rider_id = rl.rider_id and x.delivered_at >= core.ist_day_start()),
                       'failed_30d', (select count(*) from public.failed_deliveries f where f.rider_id = rl.rider_id and f.failed_at >= now() - interval '30 days'),
                       'declined', exists (select 1 from public.order_rider_declines d where d.order_id = o.id and d.rider_id = rl.rider_id)) as x
                from public.rider_locations rl
                join public.profiles p on p.id = rl.rider_id
                 and (p.role = 'rider' or (p.role = 'admin' and exists (select 1 from public.admin_auto_work w where w.user_id = p.id and w.deliveries)))
               where rl.is_online and rl.updated_at > now() - interval '10 minutes'
                 and extensions.st_dwithin(rl.location, s.location, greatest(s.assign_radius_m, s.service_radius_m))
                 and public.rider_serves_store(rl.rider_id, s.id)
               limit 20) y), '[]'::jsonb));
end;
$$;

-- A purchase order by its number (0055), however it was typed.
create or replace function public.ai_admin_po_context(p_po_number text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_id uuid;
begin
  perform public.ai_admin_require_admin();
  select id into v_id from public.purchase_orders where po_number = core.plain_number(p_po_number);
  if v_id is null then
    return null;
  end if;
  return public.ai_po_context(v_id) || jsonb_build_object('purchase_order_id', v_id);
end;
$$;

-- A ticket's id by its number (0055), however it was typed.
create or replace function public.ai_admin_ticket_id(p_ticket_number text)
returns uuid language plpgsql stable security definer set search_path = public as $$
begin
  perform public.ai_admin_require_support();
  return (select id from public.support_tickets where ticket_number = core.plain_number(p_ticket_number));
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 2. SMS messages ready for DLT
-- ---------------------------------------------------------------------------------------------
-- What is wrong with an SMS text for DLT, or null: the brand in it, exactly the message's number of
-- variables ({#var#}, at most 2) and no other tags, no variable last, plain text on one line (no ₹ or
-- emoji, which would make it a Unicode SMS), at most 500 characters.
create or replace function core.sms_text_problem(p_body text, p_variables integer)
returns text language sql immutable set search_path = pg_catalog as $$
  select case
    when nullif(btrim(coalesce(p_body, '')), '') is null then 'SMS_EMPTY'
    when char_length(p_body) > 500 then 'SMS_TOO_LONG'
    when p_body !~ '^[ -~]+$' then 'SMS_NOT_PLAIN'
    when position('RationMart' in p_body) = 0 then 'SMS_NO_BRAND'
    when (char_length(p_body) - char_length(replace(p_body, '{#var#}', ''))) / 7 <> coalesce(p_variables, -1)
         or coalesce(p_variables, -1) not between 0 and 2
         or replace(p_body, '{#var#}', '') ~ '\{#|#\}' then 'SMS_VARIABLES'
    when p_body ~ '\{#var#\}[^A-Za-z0-9]*$' then 'SMS_VARIABLE_LAST'
  end;
$$;
revoke execute on function core.sms_text_problem(text, integer) from public, anon, authenticated, service_role;

-- The sender ID (DLT header), one row.
create table public.sms_settings (
  id boolean primary key default true check (id),
  sender_id text check (sender_id is null or sender_id ~ '^[A-Z]{6}$'),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.sms_settings (id) values (true) on conflict do nothing;
alter table public.sms_settings enable row level security;
create policy "sms_settings admin read" on public.sms_settings for select using (public.is_admin());
revoke all on table public.sms_settings from public, anon, authenticated;
grant select on table public.sms_settings to service_role;

-- Each message RATION sends by SMS. variables: what each {#var#} is, in order (the sender fills them in).
create table public.sms_messages (
  kind text primary key check (kind in ('login_otp', 'order_placed', 'out_for_delivery', 'delivered', 'refund_done')),
  position smallint not null,
  name text not null,
  body text not null,
  variables text[] not null,
  dlt_template_id text check (dlt_template_id is null or dlt_template_id ~ '^[0-9]{12,25}$'),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint sms_messages_body_check check (core.sms_text_problem(body, cardinality(variables)) is null)
);
insert into public.sms_messages (kind, position, name, body, variables) values
  ('login_otp', 1, 'Login code',
   '{#var#} is your RationMart login code. It is valid for 10 minutes. Do not share it with anyone.',
   array['The login code (6 digits)']),
  ('order_placed', 2, 'Order placed',
   'Your RationMart order {#var#} is confirmed. We will update you as it moves.',
   array['The order number']),
  ('out_for_delivery', 3, 'Out for delivery',
   'Your RationMart order {#var#} is out for delivery. Please keep your phone handy.',
   array['The order number']),
  ('delivered', 4, 'Delivered',
   'Your RationMart order {#var#} has been delivered. Thank you for shopping with RationMart.',
   array['The order number']),
  ('refund_done', 5, 'Refund done',
   'RationMart: the refund of Rs {#var#} for your order {#var#} is done. Wallet refunds are there now; UPI and card refunds take 5 to 7 working days.',
   array['The amount in rupees', 'The order number'])
on conflict (kind) do nothing;
alter table public.sms_messages enable row level security;
create policy "sms_messages admin read" on public.sms_messages for select using (public.is_admin());
revoke all on table public.sms_messages from public, anon, authenticated;
grant select on table public.sms_messages to service_role;

-- Every change in the settings log (0101), like every other setting.
create trigger log_setting_change after update on public.sms_settings
  for each row execute function core.log_setting_change('sms_sender');
create trigger log_setting_change after update on public.sms_messages
  for each row execute function core.log_setting_change('sms_messages', 'kind');

-- Admins: the sender ID and every message, in order.
create or replace function public.admin_sms_messages()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'sender_id', (select sender_id from public.sms_settings where id),
    'messages', coalesce((
      select jsonb_agg(jsonb_build_object('kind', m.kind, 'name', m.name, 'body', m.body, 'variables', to_jsonb(m.variables),
                                          'dlt_template_id', m.dlt_template_id, 'updated_at', m.updated_at,
                                          'updated_by_name', (select p.full_name from public.profiles p where p.id = m.updated_by))
                       order by m.position)
        from public.sms_messages m), '[]'::jsonb));
end;
$$;

-- An admin saves a message's text and its DLT template ID (digits; spaces taken out; empty clears it).
-- A changed text needs a new DLT approval: its old template ID is cleared unless a new one comes with it.
create or replace function public.admin_update_sms_message(p_kind text, p_body text, p_dlt_template_id text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  m public.sms_messages%rowtype;
  v_body text := btrim(coalesce(p_body, ''));
  v_id text := nullif(regexp_replace(coalesce(p_dlt_template_id, ''), '[[:space:]]', '', 'g'), '');
  v_problem text;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into m from public.sms_messages where kind = p_kind for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  v_problem := core.sms_text_problem(v_body, cardinality(m.variables));
  if v_problem is not null then
    raise exception '%', v_problem using errcode = 'P0001';
  end if;
  if v_id is not null and v_id !~ '^[0-9]{12,25}$' then
    raise exception 'BAD_TEMPLATE_ID' using errcode = 'P0001';
  end if;
  if v_body <> m.body and v_id is not distinct from m.dlt_template_id then
    v_id := null;
  end if;
  if v_body is distinct from m.body or v_id is distinct from m.dlt_template_id then
    update public.sms_messages set body = v_body, dlt_template_id = v_id, updated_by = auth.uid(), updated_at = now() where kind = p_kind;
  end if;
  return public.admin_sms_messages();
end;
$$;

-- The sender ID (DLT header): 6 capital letters; empty clears it.
create or replace function public.admin_update_sms_sender(p_sender_id text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v text := nullif(upper(btrim(coalesce(p_sender_id, ''))), '');
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if v is not null and v !~ '^[A-Z]{6}$' then
    raise exception 'BAD_SENDER_ID' using errcode = 'P0001';
  end if;
  update public.sms_settings set sender_id = v, updated_by = auth.uid(), updated_at = now()
   where id and sender_id is distinct from v;
  return public.admin_sms_messages();
end;
$$;

-- Rupees as the SMS writes them: 120, or 120.50.
create or replace function core.sms_rupees(p_paise bigint)
returns text language sql immutable set search_path = pg_catalog as $$
  select case when p_paise % 100 = 0 then (p_paise / 100)::text else to_char(p_paise / 100.0, 'FM999999999990.00') end;
$$;
revoke execute on function core.sms_rupees(bigint) from public, anon, authenticated, service_role;

-- "Refund done": an online refund processed for an order's payment ...
create or replace function public.refunds_sms()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  o record;
begin
  if new.status = 'processed' and old.status is distinct from 'processed' then
    select x.id, x.user_id, x.order_number into o from public.payments p join public.orders x on x.id = p.order_id where p.id = new.payment_id;
    if found then
      perform core.notify_post(jsonb_build_object('type', 'SMS', 'kind', 'refund_done', 'user_id', o.user_id, 'order_id', o.id,
                                                  'values', jsonb_build_array(core.sms_rupees(new.amount), o.order_number)));
    end if;
  end if;
  return null;
end;
$$;
revoke execute on function public.refunds_sms() from public, anon, authenticated, service_role;
create trigger refunds_sms after update of status on public.refunds
  for each row execute function public.refunds_sms();

-- ... or money back to the RATION wallet for an order.
create or replace function public.wallet_refund_sms()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_number text;
begin
  if new.kind = 'refund' and new.amount > 0 and new.order_id is not null then
    select order_number into v_number from public.orders where id = new.order_id;
    if v_number is not null then
      perform core.notify_post(jsonb_build_object('type', 'SMS', 'kind', 'refund_done', 'user_id', new.user_id, 'order_id', new.order_id,
                                                  'values', jsonb_build_array(core.sms_rupees(new.amount), v_number)));
    end if;
  end if;
  return null;
end;
$$;
revoke execute on function public.wallet_refund_sms() from public, anon, authenticated, service_role;
create trigger wallet_refund_sms after insert on public.wallet_transactions
  for each row execute function public.wallet_refund_sms();

revoke execute on function public.admin_sms_messages(), public.admin_update_sms_message(text, text, text), public.admin_update_sms_sender(text)
  from public, anon;
grant execute on function public.admin_sms_messages(), public.admin_update_sms_message(text, text, text), public.admin_update_sms_sender(text)
  to authenticated;
