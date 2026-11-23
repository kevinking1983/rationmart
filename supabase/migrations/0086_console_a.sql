-- 0086: Console, part A.
--
-- 1. Orders: search and filters over every order (not the latest 200), page by page, and the same
--    search for the CSV export (console_order_search). Staff see only their locations' orders,
--    support agents and admins every order, as the orders' read rules already say.
-- 2. Categories: RATION's tree is three levels deep (department › category › sub category). The
--    Categories page now makes and moves categories on any level, so the database checks the depth
--    there too (trigger categories_depth; a shop's own categories keep their own rule). The icon
--    (an emoji shown when there is no picture) and the description stay optional; both get a length
--    limit for new and changed rows.
-- 3. The customer page: People is searched in the database (admin_people_search) instead of loading
--    the latest 300 people, and each person opens a page with their profile, addresses, wallet,
--    orders and tickets (admin_customer). Admins only, as People is.
-- 4. Private notes on an order (order_notes): staff of the location, support agents and admins write
--    and read them, each with who and when; never shown to the customer. A note marked "show to
--    rider" is shown to the rider the order is assigned to (rider_order_notes), without its author.
-- 5. An order nobody accepts (fixed rules in Settings, not AI): a 10-minute order still "placed",
--    or a B2B order still waiting for the shop to confirm, after a set time (2 and 15 minutes to
--    start) alerts the store's manager; a few minutes later the admins, the order shows red in the
--    control room and the customer is told the store is taking longer; after a longer limit the
--    customer may cancel it with a full refund, through the usual cancel (cancel_order, replaced
--    from 0065 with that one exception). A job every minute (run_order_wait_checks) sends each
--    alert once; what the customer sees is worked out from the times, so it never waits for the job.
--
-- New: tables order_notes, order_wait_rules, order_wait_alerts; trigger categories_depth; functions
-- console_order_search, admin_people_search, admin_customer, order_notes_list, order_note_add,
-- rider_order_notes, core.order_waiting_since, core.order_wait_stage, my_order_wait,
-- admin_waiting_orders, admin_order_wait_rules, admin_set_order_wait_rules, run_order_wait_checks,
-- schedule_order_wait_job. Replaced: cancel_order (latest 0065).
-- As in 0050/0062, nothing here runs through PUBLIC; each function is granted to who needs it.

-- ---------------------------------------------------------------------------------------------
-- 1. Orders: search, filters and export
-- ---------------------------------------------------------------------------------------------
-- p_filters (all optional): q (order number, customer name or phone), statuses (array), channel,
-- store_id, payment_method, from and to (days, India time, both included), customer_id, failed
-- (true: only failed deliveries). Newest first; total_count is the number of matching orders.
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

-- ---------------------------------------------------------------------------------------------
-- 2. Categories: three levels, icon and description
-- ---------------------------------------------------------------------------------------------
-- RATION's tree: a category's level plus the levels under it never pass three, a category is never
-- under itself, and RATION's categories never hang under a shop's own.
create or replace function public.categories_depth_check()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_depth integer := 1;
  v_up uuid := new.parent_id;
  v_height integer := 1;
begin
  if new.owner_store_id is not null then
    return new;
  end if;
  if new.parent_id is not null and exists (select 1 from public.categories c where c.id = new.parent_id and c.owner_store_id is not null) then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  while v_up is not null loop
    if v_up = new.id then
      raise exception 'CATEGORY_LOOP' using errcode = 'P0001';
    end if;
    v_depth := v_depth + 1;
    if v_depth > 3 then
      raise exception 'TOO_DEEP' using errcode = 'P0001';
    end if;
    v_up := (select c.parent_id from public.categories c where c.id = v_up);
  end loop;
  if tg_op = 'UPDATE' then
    with recursive below as (
      select c.id, 1 as h from public.categories c where c.parent_id = new.id
      union all
      select c.id, b.h + 1 from public.categories c join below b on c.parent_id = b.id where b.h < 4
    )
    select 1 + coalesce(max(h), 0) into v_height from below;
  end if;
  if v_depth + v_height - 1 > 3 then
    raise exception 'TOO_DEEP' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger categories_depth before insert or update of parent_id on public.categories
  for each row execute function public.categories_depth_check();
revoke execute on function public.categories_depth_check() from public, anon, authenticated;

-- Both optional; limits for what the Categories page saves from now on.
alter table public.categories
  add constraint categories_icon_length check (icon is null or char_length(icon) <= 16) not valid,
  add constraint categories_description_length check (description is null or char_length(description) <= 500) not valid;

-- ---------------------------------------------------------------------------------------------
-- 3. The customer page
-- ---------------------------------------------------------------------------------------------
-- People, searched by name, phone (any part of it) or email, optionally one role; newest first.
create or replace function public.admin_people_search(p_query text default null, p_role text default null, p_limit integer default 50, p_offset integer default 0)
returns table (id uuid, phone text, full_name text, email text, role text, wallet_balance bigint, created_at timestamptz,
               orders bigint, last_order_at timestamptz, total_count bigint)
language plpgsql stable security definer set search_path = public as $$
declare
  v_q text := nullif(trim(coalesce(p_query, '')), '');
  v_like text;
  v_digits text;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if v_q is not null then
    v_like := '%' || replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
    v_digits := regexp_replace(v_q, '\D', '', 'g');
    v_digits := case when length(v_digits) >= 3 then '%' || right(v_digits, 10) || '%' end;
  end if;
  return query
    with hits as (
      select p.id, p.created_at, count(*) over () as n
        from public.profiles p
       where (nullif(p_role, '') is null or p.role::text = p_role)
         and (v_q is null or p.full_name ilike v_like or p.email ilike v_like or (v_digits is not null and p.phone like v_digits))
       order by p.created_at desc, p.id
       limit least(greatest(coalesce(p_limit, 50), 1), 500) offset greatest(coalesce(p_offset, 0), 0)
    )
    select p.id, p.phone, p.full_name, p.email, p.role::text, p.wallet_balance, p.created_at,
           (select count(*) from public.orders o where o.user_id = p.id),
           (select max(o.created_at) from public.orders o where o.user_id = p.id),
           h.n
      from hits h join public.profiles p on p.id = h.id
     order by h.created_at desc, h.id;
end;
$$;

-- One person: profile, saved addresses, wallet (the latest 20 lines), order figures and every ticket.
-- Their orders come page by page from console_order_search (customer_id).
create or replace function public.admin_customer(p_user_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v public.profiles%rowtype;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into v from public.profiles where id = p_user_id;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'profile', jsonb_build_object('id', v.id, 'phone', v.phone, 'full_name', v.full_name, 'email', v.email, 'role', v.role,
                                  'wallet_balance', v.wallet_balance, 'referral_code', v.referral_code, 'created_at', v.created_at,
                                  'referred_by', (select coalesce(r.full_name, r.phone) from public.profiles r where r.id = v.referred_by)),
    'stats', (select jsonb_build_object(
                'orders', count(*),
                'delivered', count(*) filter (where o.status = 'delivered'),
                'cancelled', count(*) filter (where o.status = 'cancelled'),
                'spent', coalesce(sum(o.total) filter (where o.status = 'delivered'), 0),
                'first_at', min(o.created_at), 'last_at', max(o.created_at))
                from public.orders o where o.user_id = v.id),
    'addresses', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'label', a.label, 'recipient_name', a.recipient_name,
                                                               'recipient_phone', a.recipient_phone, 'line1', a.line1, 'line2', a.line2,
                                                               'landmark', a.landmark, 'city', a.city, 'pincode', a.pincode, 'is_default', a.is_default)
                                            order by a.is_default desc, a.created_at)
                             from public.addresses a where a.user_id = v.id), '[]'::jsonb),
    'wallet', coalesce((select jsonb_agg(jsonb_build_object('amount', w.amount, 'kind', w.kind, 'note', w.note, 'created_at', w.created_at,
                                                            'order_id', w.order_id, 'order_number', (select o.order_number from public.orders o where o.id = w.order_id))
                                         order by w.created_at desc)
                          from (select * from public.wallet_transactions x where x.user_id = v.id order by x.created_at desc limit 20) w), '[]'::jsonb),
    'tickets', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'ticket_number', t.ticket_number, 'category', t.category,
                                                             'status', t.status, 'priority', t.priority, 'created_at', t.created_at,
                                                             'resolved_at', t.resolved_at, 'order_id', t.order_id,
                                                             'order_number', (select o.order_number from public.orders o where o.id = t.order_id))
                                          order by t.created_at desc)
                           from public.support_tickets t where t.user_id = v.id and t.kind = 'customer'), '[]'::jsonb)
  );
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 4. Private notes on an order
-- ---------------------------------------------------------------------------------------------
create table public.order_notes (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  author_id uuid references public.profiles (id) on delete set null,
  body text not null check (char_length(trim(body)) between 1 and 1000),
  show_to_rider boolean not null default false,
  created_at timestamptz not null default now()
);
create index order_notes_order_idx on public.order_notes (order_id, created_at);
-- Read and written only through the functions below (who may see which note is theirs to decide).
alter table public.order_notes enable row level security;
revoke all on table public.order_notes from public, anon, authenticated;

-- RATION's people for this order: its location's store staff, support agents and admins.
create or replace function public.order_notes_list(p_order_id uuid)
returns table (id uuid, body text, show_to_rider boolean, created_at timestamptz, author_id uuid, author_name text, author_role text)
language plpgsql stable security definer set search_path = public as $$
declare
  v_store uuid := (select o.store_id from public.orders o where o.id = p_order_id);
begin
  if v_store is null then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
  end if;
  if not (public.is_support() or public.is_location_staff(v_store)) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return query
    select n.id, n.body, n.show_to_rider, n.created_at, n.author_id, coalesce(p.full_name, p.phone), p.role::text
      from public.order_notes n left join public.profiles p on p.id = n.author_id
     where n.order_id = p_order_id
     order by n.created_at, n.id;
end;
$$;

create or replace function public.order_note_add(p_order_id uuid, p_body text, p_show_to_rider boolean default false)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_store uuid := (select o.store_id from public.orders o where o.id = p_order_id);
  v_body text := nullif(trim(coalesce(p_body, '')), '');
  v_id uuid;
begin
  if v_store is null then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
  end if;
  if not (public.is_support() or public.is_location_staff(v_store)) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if v_body is null or char_length(v_body) > 1000 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  insert into public.order_notes (order_id, author_id, body, show_to_rider)
  values (p_order_id, auth.uid(), v_body, coalesce(p_show_to_rider, false))
  returning id into v_id;
  return v_id;
end;
$$;

-- The rider the order is assigned to: the notes marked for them (not who wrote them).
create or replace function public.rider_order_notes(p_order_id uuid)
returns table (body text, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if public.current_role() <> 'rider' then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return query
    select n.body, n.created_at
      from public.order_notes n join public.orders o on o.id = n.order_id
     where n.order_id = p_order_id and n.show_to_rider and o.rider_id = auth.uid()
     order by n.created_at, n.id;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 5. An order nobody accepts
-- ---------------------------------------------------------------------------------------------
create table public.order_wait_rules (
  id boolean primary key default true check (id),
  ten_min_store_min integer not null default 2 check (ten_min_store_min between 1 and 60),    -- 10-minute: the store's manager is alerted
  b2b_store_min integer not null default 15 check (b2b_store_min between 1 and 1440),          -- B2B: the shop's owner is alerted
  admins_after_min integer not null default 3 check (admins_after_min between 1 and 240),     -- then the admins, and the customer is told
  ten_min_cancel_min integer not null default 10 check (ten_min_cancel_min between 2 and 240),  -- the customer may cancel, full refund
  b2b_cancel_min integer not null default 60 check (b2b_cancel_min between 2 and 2880),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null,
  check (ten_min_cancel_min > ten_min_store_min + admins_after_min),
  check (b2b_cancel_min > b2b_store_min + admins_after_min)
);
insert into public.order_wait_rules (id) values (true);
alter table public.order_wait_rules enable row level security;  -- read through the functions below
revoke all on table public.order_wait_rules from public, anon, authenticated, service_role;

-- Which alerts went out for an order (each once).
create table public.order_wait_alerts (
  order_id uuid primary key references public.orders (id) on delete cascade,
  waiting_since timestamptz not null,
  store_alerted_at timestamptz,
  store_people integer not null default 0,
  admins_alerted_at timestamptz,
  admin_people integer not null default 0,
  cancel_offered_at timestamptz
);
alter table public.order_wait_alerts enable row level security;
revoke all on table public.order_wait_alerts from public, anon, authenticated, service_role;

-- Since when the order has waited to be accepted: since it became placed (an online order only once
-- paid) or since the B2B order arrived. Null when it is not waiting for that.
create or replace function core.order_waiting_since(o public.orders)
returns timestamptz language sql stable security definer set search_path = public as $$
  select case when (o.channel = 'ten_min' and o.status = 'placed') or (o.channel = 'b2b' and o.status = 'awaiting_confirmation')
              then coalesce((select max(e.created_at) from public.order_events e where e.order_id = o.id and e.status = o.status), o.created_at) end;
$$;

-- How far along: null (not waiting, or not long), 'store', 'admins' (the customer is told too) or 'cancel'.
create or replace function core.order_wait_stage(o public.orders)
returns text language plpgsql stable security definer set search_path = public as $$
declare
  r public.order_wait_rules%rowtype;
  v_since timestamptz := core.order_waiting_since(o);
  v_min numeric;
  v_store integer;
  v_cancel integer;
begin
  if v_since is null then
    return null;
  end if;
  select * into r from public.order_wait_rules where id;
  v_min := extract(epoch from now() - v_since) / 60;
  v_store := case when o.channel = 'b2b' then r.b2b_store_min else r.ten_min_store_min end;
  v_cancel := case when o.channel = 'b2b' then r.b2b_cancel_min else r.ten_min_cancel_min end;
  if v_min >= v_cancel then
    return 'cancel';
  elsif v_min >= v_store + r.admins_after_min then
    return 'admins';
  elsif v_min >= v_store then
    return 'store';
  end if;
  return null;
end;
$$;
revoke execute on function core.order_waiting_since(public.orders), core.order_wait_stage(public.orders) from public, anon, authenticated, service_role;

-- The customer's own order: 'slow' ("the store is taking longer to confirm, we're on it") or
-- 'cancel' (they may cancel it with a full refund), with the time cancelling opens.
create or replace function public.my_order_wait(p_order_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  o public.orders%rowtype;
  r public.order_wait_rules%rowtype;
  v_stage text;
  v_since timestamptz;
begin
  select * into o from public.orders where id = p_order_id and user_id = auth.uid();
  if not found then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
  end if;
  select * into r from public.order_wait_rules where id;
  v_stage := core.order_wait_stage(o);
  v_since := core.order_waiting_since(o);
  return jsonb_build_object(
    'stage', case v_stage when 'admins' then 'slow' when 'cancel' then 'cancel' end,
    'since', v_since,
    'cancel_from', v_since + make_interval(mins => case when o.channel = 'b2b' then r.b2b_cancel_min else r.ten_min_cancel_min end));
end;
$$;

-- The control room: every order waiting past the store's time, longest first, with what went out.
create or replace function public.admin_waiting_orders()
returns table (id uuid, order_number text, channel text, status text, store_name text, store_code text, waiting_since timestamptz,
               minutes integer, stage text, store_alerted_at timestamptz, store_people integer, admins_alerted_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return query
    select o.id, o.order_number, o.channel, o.status::text, s.name, s.code, x.since,
           floor(extract(epoch from now() - x.since) / 60)::integer, x.stage, a.store_alerted_at, coalesce(a.store_people, 0), a.admins_alerted_at
      from public.orders o
      join public.stores s on s.id = o.store_id
      cross join lateral (select core.order_waiting_since(o) as since, core.order_wait_stage(o) as stage) x
      left join public.order_wait_alerts a on a.order_id = o.id
     where ((o.channel = 'ten_min' and o.status = 'placed') or (o.channel = 'b2b' and o.status = 'awaiting_confirmation'))
       and x.stage is not null
     order by x.since, o.id;
end;
$$;

create or replace function public.admin_order_wait_rules()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return (select to_jsonb(r) - 'id' from public.order_wait_rules r where r.id);
end;
$$;

create or replace function public.admin_set_order_wait_rules(p_rules jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v public.order_wait_rules%rowtype;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_rules is null or jsonb_typeof(p_rules) <> 'object' then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  begin
    select * into v from jsonb_populate_record((select r from public.order_wait_rules r where r.id), p_rules);
    update public.order_wait_rules set
      ten_min_store_min = v.ten_min_store_min, b2b_store_min = v.b2b_store_min, admins_after_min = v.admins_after_min,
      ten_min_cancel_min = v.ten_min_cancel_min, b2b_cancel_min = v.b2b_cancel_min,
      updated_at = now(), updated_by = auth.uid()
     where id;
  exception when check_violation or not_null_violation or numeric_value_out_of_range or invalid_text_representation then
    raise exception 'BAD_RULES' using errcode = 'P0001';
  end;
  return public.admin_order_wait_rules();
end;
$$;

-- Every minute: each alert that is due goes out once, through notify-order (pushes).
--   store:  the location's owner (its manager), or its staff when it has no owner;
--   admins: every admin, and the customer is told the store is taking longer;
--   cancel: the customer, that they may cancel with a full refund.
create or replace function public.run_order_wait_checks()
returns integer language plpgsql security definer set search_path = public as $$
declare
  o public.orders%rowtype;
  a public.order_wait_alerts%rowtype;
  v_stage text;
  v_people uuid[];
  v_sent integer := 0;
  v_record jsonb;
begin
  -- Orders accepted, cancelled or moved on since need nothing more.
  delete from public.order_wait_alerts w
   using public.orders x
   where x.id = w.order_id and core.order_waiting_since(x) is null;
  for o in
    select * from public.orders x
     where (x.channel = 'ten_min' and x.status = 'placed') or (x.channel = 'b2b' and x.status = 'awaiting_confirmation')
     order by x.created_at
  loop
    v_stage := core.order_wait_stage(o);
    continue when v_stage is null;
    insert into public.order_wait_alerts (order_id, waiting_since) values (o.id, core.order_waiting_since(o))
      on conflict (order_id) do update set waiting_since = excluded.waiting_since;
    select * into a from public.order_wait_alerts where order_id = o.id for update;
    v_record := jsonb_build_object('id', o.id, 'order_number', o.order_number, 'user_id', o.user_id, 'store_id', o.store_id, 'channel', o.channel);
    if a.store_alerted_at is null then
      v_people := array(select m.user_id from public.store_members m where m.store_id = o.store_id and m.role = 'owner');
      if cardinality(v_people) = 0 then
        v_people := array(select m.user_id from public.store_members m where m.store_id = o.store_id and m.role = 'staff');
      end if;
      perform core.notify_post(jsonb_build_object('type', 'WAITING', 'stage', 'store', 'record', v_record, 'to', to_jsonb(v_people)));
      update public.order_wait_alerts set store_alerted_at = now(), store_people = cardinality(v_people) where order_id = o.id;
      v_sent := v_sent + 1;
    end if;
    if v_stage in ('admins', 'cancel') and a.admins_alerted_at is null then
      v_people := array(select p.id from public.profiles p where p.role = 'admin');
      perform core.notify_post(jsonb_build_object('type', 'WAITING', 'stage', 'admins', 'record', v_record, 'to', to_jsonb(v_people)));
      update public.order_wait_alerts set admins_alerted_at = now(), admin_people = cardinality(v_people) where order_id = o.id;
      v_sent := v_sent + 1;
    end if;
    if v_stage = 'cancel' and a.cancel_offered_at is null then
      perform core.notify_post(jsonb_build_object('type', 'WAITING', 'stage', 'cancel', 'record', v_record, 'to', '[]'::jsonb));
      update public.order_wait_alerts set cancel_offered_at = now() where order_id = o.id;
      v_sent := v_sent + 1;
    end if;
  end loop;
  return v_sent;
end;
$$;

-- For projects where pg_cron is enabled after the migrations ran (the runner calls it at every start).
create or replace function public.schedule_order_wait_job()
returns text language plpgsql security definer set search_path = public as $$
begin
  if to_regnamespace('cron') is null then
    return 'pg_cron is not enabled: enable it under Database, Extensions, then run this again';
  end if;
  perform cron.schedule('ration-order-wait', '* * * * *', 'select public.run_order_wait_checks()');
  return 'scheduled';
end;
$$;

do $$
begin
  if to_regnamespace('cron') is not null then
    perform cron.schedule('ration-order-wait', '* * * * *', 'select public.run_order_wait_checks()');
  end if;
end $$;

-- Cancellation (as 0065), with one exception to "once ordered is ordered": an order nobody accepted
-- within the longer limit (order_wait_rules) may be cancelled by its customer, refunded in full.
create or replace function public.cancel_order(p_order_id uuid, p_actor uuid, p_reason text, p_by_customer boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
  v_payment public.payments%rowtype;
  v_amount bigint;
  v_refund_online bigint := 0;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
  end if;
  if p_by_customer and v_order.user_id <> p_actor then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  -- Once ordered is ordered: a customer may only close an order whose online payment never
  -- completed at checkout (not a B2B order the shop already confirmed), or one nobody accepted
  -- within the longer limit (0086).
  if p_by_customer
     and coalesce(core.order_wait_stage(v_order), '') <> 'cancel'
     and (v_order.status <> 'pending_payment' or v_order.channel = 'b2b'
          or exists (select 1 from public.payments p where p.order_id = p_order_id
                       and p.status in ('authorized', 'captured', 'partially_refunded'))) then
    raise exception 'ORDER_CANNOT_BE_CANCELLED' using errcode = 'P0001';
  end if;
  if v_order.status in ('cancelled', 'refunded', 'delivered') then
    raise exception 'ORDER_NOT_CANCELLABLE' using errcode = 'P0001';
  end if;

  update public.inventory i
     set reserved = greatest(0, i.reserved - oi.quantity)
    from public.order_items oi
   where oi.order_id = p_order_id and i.store_id = v_order.store_id and i.product_id = oi.product_id;

  update public.coupons c set used_count = greatest(0, c.used_count - 1)
   where c.id = (select coupon_id from public.coupon_redemptions where order_id = p_order_id);
  delete from public.coupon_redemptions where order_id = p_order_id;

  for v_payment in select * from public.payments where order_id = p_order_id and status in ('captured', 'partially_refunded') order by created_at for update loop
    if v_payment.provider = 'wallet' then
      update public.profiles set wallet_balance = wallet_balance + v_payment.amount where id = v_order.user_id;
      insert into public.wallet_transactions (user_id, amount, kind, order_id, note) values (v_order.user_id, v_payment.amount, 'refund', p_order_id, 'Order cancelled');
      update public.payments set status = 'refunded' where id = v_payment.id;
    elsif public.is_gateway(v_payment.provider) and v_payment.provider_payment_id is not null then
      v_amount := public.refundable_amount(v_payment.id);
      if v_amount > 0 then
        perform public.queue_refund(v_payment.id, v_amount, coalesce(p_reason, 'Order cancelled'));
        v_refund_online := v_refund_online + v_amount;
      end if;
    end if;
  end loop;
  -- An unpaid online order: its open payment attempt will never complete now.
  update public.payments set status = 'failed' where order_id = p_order_id and public.is_gateway(provider) and status = 'created';

  update public.orders set status = 'cancelled', cancelled_at = now(), cancel_reason = p_reason where id = p_order_id;
  update public.photo_requests set status = 'declined' where order_id = p_order_id and status = 'billed';
  perform public.append_order_event(p_order_id, 'cancelled', p_reason, p_actor);

  return jsonb_build_object('order_id', p_order_id, 'refund_online', v_refund_online);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------------------------
revoke execute on function public.console_order_search(jsonb, integer, integer), public.admin_people_search(text, text, integer, integer),
  public.admin_customer(uuid), public.order_notes_list(uuid), public.order_note_add(uuid, text, boolean), public.rider_order_notes(uuid),
  public.my_order_wait(uuid), public.admin_waiting_orders(), public.admin_order_wait_rules(), public.admin_set_order_wait_rules(jsonb)
  from public, anon, service_role;
grant execute on function public.console_order_search(jsonb, integer, integer), public.admin_people_search(text, text, integer, integer),
  public.admin_customer(uuid), public.order_notes_list(uuid), public.order_note_add(uuid, text, boolean), public.rider_order_notes(uuid),
  public.my_order_wait(uuid), public.admin_waiting_orders(), public.admin_order_wait_rules(), public.admin_set_order_wait_rules(jsonb)
  to authenticated;
-- The database's own job; nobody calls these from an app.
revoke execute on function public.run_order_wait_checks(), public.schedule_order_wait_job() from public, anon, authenticated, service_role;
-- As in 0054 and 0065: only the cancel-order function (service key) calls cancel_order.
revoke execute on function public.cancel_order(uuid, uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.cancel_order(uuid, uuid, text, boolean) to service_role;
