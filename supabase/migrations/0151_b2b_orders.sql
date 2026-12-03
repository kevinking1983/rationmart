-- 0151: B2B ordering at the highest level (build "b2border", pause of 3 Dec 2026; docs/TODO.md "B2B: built to the
-- highest level for launch" and "B2B check of 3 Dec 2026: what B2B is missing", review point 15; mockups 11,
-- WhatChanged-B2B, approved as drawn).
--
-- 1. The business form: besides the business name and the GSTIN (checked as today), the legal name, the billing
--    address (or "same as the delivery address"), the state (it must match the GSTIN's first two digits), a
--    must-fill type of business (nine choices) and the receiving hours (days and up to three times). Saved on the
--    server through save_business_details (one login per business, as today). Orders keep a copy in
--    business_snapshot.
-- 2. The delivery time: B2B orders choose a time inside the receiving hours (b2b_delivery_times; pieces of an
--    hour, a shorter rest joins the last piece), kept on the order (deliver_from, deliver_to).
-- 3. The B2B checkout: coupons (the same coupons, with B2B as an audience: coupons.sections), the wallet
--    (spent at once at a shop that accepts at once; at a shop that confirms stock first, when it confirms),
--    paying online at once where the shop accepts at once (place-order opens the checkout), and the
--    "Order these again" fix (order_again: the section and the shop of the order).
-- 4. Standing orders: the days of the week, every week / every 2 weeks / monthly on a date, one list or a list
--    per day, the delivery time inside the receiving hours, pay at delivery or prepaid online. It comes every
--    time unless skipped, paused or stopped. Fixed rules the owner sets in Console > Settings (b2b_settings, not
--    AI): at 7 pm the evening before, one message with the day's amount at that evening's prices; changes and
--    skips until 9 pm; at 9 pm the order is made (as a B2B order through today's flow: a shop with stock in
--    RationMart accepts it at once, a shop that confirms stock first confirms it). On the delivery day, before
--    anything else, the bill is set at that day's prices (an order already paid online keeps what was paid),
--    and a prepaid order still unpaid becomes pay at the door (cash or UPI), so it still comes.
-- 5. "No business delivery here yet": b2b_delivers_here (no login: only whether any wholesale shop delivers to
--    a point) and the waitlist without a login with a Business tag (open_waitlist.for_business, the business
--    name and type, both optional); Console > Area waitlist shows the tag and queues "Business delivery is open"
--    per area the same way.
--
-- Nothing here is AI. As in 0062, nothing runs through PUBLIC; each function is granted to who needs it.
--
-- New: b2b_settings, standing_orders, standing_order_items, standing_order_days; core.b2b_settings,
-- core.b2b_slots, core.b2b_snapshot, core.b2b_take_wallet, core.b2b_create_order, core.b2b_open_from,
-- core.b2b_closes_at, core.standing_comes, core.standing_lines, core.standing_amount, core.standing_json,
-- core.standing_messages, core.standing_make, core.standing_day_start, core.run_b2b_jobs; save_business_details,
-- b2b_delivery_times, b2b_delivers_here, order_again, b2b_standing_save, b2b_standing_change_day,
-- b2b_standing_skip, b2b_standing_pause, b2b_standing_stop, b2b_standing_mine, admin_b2b_settings,
-- admin_set_b2b_settings, run_b2b_jobs, b2b_buy_again, core.buy_again_in.
-- Altered: business_profiles (business details), orders (deliver_from, deliver_to, standing_order_id,
-- b2b_use_wallet), open_waitlist (for_business, business_name, business_type; its one-per-area rule now per tag).
-- Replaced (latest definitions in brackets): b2b_place_order (0141; dropped and made again with the coupon, the
-- wallet and the delivery time), recompute_order_totals (0141; the open payment is what is still due),
-- release_confirmed_order (0015; the wallet and a standing order's later payment deadline), orders_store_open
-- (0066; a standing order is made at 9 pm whatever the shop's hours), waitlist_join_open (0139; dropped and made
-- again with the Business tag), admin_open_waitlist (0139), admin_open_waitlist_queue (0139; dropped and made
-- again with the tag), customer_buy_again (0108; household orders only: Business orders have b2b_buy_again).

-- ---------------------------------------------------------------------------------------------
-- 1. Settings (Console > Settings > Orders and delivery > Business orders)
-- ---------------------------------------------------------------------------------------------
create table public.b2b_settings (
  id boolean primary key default true check (id),
  -- The evening-before message with the day's amount.
  message_at time not null default '19:00',
  -- Changes and skips close at this time the evening before; the order is made then.
  cutoff time not null default '21:00',
  -- The first delivery time offered at checkout starts at least this long from now.
  lead_minutes integer not null default 120 check (lead_minutes between 0 and 1440),
  -- Delivery times offered at checkout: today and the next days.
  days_ahead integer not null default 3 check (days_ahead between 1 and 14),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null,
  check (message_at < cutoff)
);
insert into public.b2b_settings (id) values (true) on conflict do nothing;
alter table public.b2b_settings enable row level security;  -- no policies: the functions below
revoke all on table public.b2b_settings from public, anon, authenticated;
grant select on table public.b2b_settings to service_role;
create trigger log_setting_change after update on public.b2b_settings
  for each row execute function core.log_setting_change('b2b_orders');
comment on table public.b2b_settings is 'Business orders (0151): the evening-before message time, the cut-off, and the delivery times offered at checkout.';

create or replace function core.b2b_settings()
returns public.b2b_settings language sql stable security definer set search_path = public as $$
  select s from public.b2b_settings s where s.id;
$$;

-- ---------------------------------------------------------------------------------------------
-- 2. The business form
-- ---------------------------------------------------------------------------------------------
alter table public.business_profiles
  add column legal_name text check (legal_name is null or char_length(legal_name) between 2 and 160),
  add column business_type text check (business_type in ('kirana', 'restaurant', 'tiffin', 'bakery', 'tea_cafe', 'caterer', 'hostel_pg', 'office_pantry', 'other')),
  -- Billing address: the delivery address (true), or its own lines below.
  add column billing_same boolean not null default true,
  add column billing_line text check (billing_line is null or char_length(billing_line) between 3 and 200),
  add column billing_city text check (billing_city is null or char_length(billing_city) between 2 and 80),
  add column billing_pincode text check (billing_pincode is null or billing_pincode ~ '^[1-9][0-9]{5}$'),
  -- The GST state code (two digits; it matches the GSTIN's first two).
  add column billing_state text check (billing_state is null or billing_state ~ '^[0-9]{2}$'),
  -- Receiving hours: ISO days of the week (1 Monday ... 7 Sunday) and up to three times [{"from": "06:00", "to": "09:30"}].
  add column receiving_days smallint[] not null default '{}' check (receiving_days <@ array[1, 2, 3, 4, 5, 6, 7]::smallint[]),
  add column receiving_times jsonb not null default '[]' check (jsonb_typeof(receiving_times) = 'array' and jsonb_array_length(receiving_times) <= 3);
comment on column public.business_profiles.business_type is
  'Type of business (0151, must fill on the form): kirana, restaurant, tiffin (tiffin centre, mess or canteen), bakery, tea_cafe, caterer, hostel_pg, office_pantry, other.';

-- A time as the form sends it: "06:00" to "23:59", on the half hour or not.
create or replace function core.b2b_time_ok(p text)
returns boolean language sql immutable set search_path = pg_catalog as $$
  select coalesce(p ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$', false);
$$;

-- Saves the business form (the app and the website; one login per business). p: business_name, gstin,
-- legal_name, business_type, billing_same, billing_line, billing_city, billing_pincode, billing_state,
-- receiving_days, receiving_times. Refusals: UNAUTHENTICATED, BUSINESS_NAME_REQUIRED, GSTIN_REQUIRED and
-- GSTIN_INVALID (business_profiles_gstin), BUSINESS_TYPE_REQUIRED, STATE_REQUIRED, STATE_GSTIN_MISMATCH:<the
-- GSTIN's state code>, BILLING_ADDRESS_REQUIRED, RECEIVING_HOURS_REQUIRED, BAD_TIMES. Answers the saved row.
create or replace function public.save_business_details(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_name text := regexp_replace(btrim(coalesce(p->>'business_name', '')), '\s+', ' ', 'g');
  v_gstin text := nullif(upper(regexp_replace(coalesce(p->>'gstin', ''), '\s', '', 'g')), '');
  v_legal text := nullif(regexp_replace(btrim(coalesce(p->>'legal_name', '')), '\s+', ' ', 'g'), '');
  v_type text := nullif(btrim(coalesce(p->>'business_type', '')), '');
  v_same boolean := coalesce((p->>'billing_same')::boolean, true);
  v_line text := nullif(regexp_replace(btrim(coalesce(p->>'billing_line', '')), '\s+', ' ', 'g'), '');
  v_city text := nullif(btrim(coalesce(p->>'billing_city', '')), '');
  v_pin text := nullif(regexp_replace(coalesce(p->>'billing_pincode', ''), '\D', '', 'g'), '');
  v_state text := nullif(btrim(coalesce(p->>'billing_state', '')), '');
  v_days smallint[];
  v_times jsonb := coalesce(p->'receiving_times', '[]'::jsonb);
  t jsonb;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  if char_length(v_name) < 2 or char_length(v_name) > 120 then
    raise exception 'BUSINESS_NAME_REQUIRED' using errcode = 'P0001';
  end if;
  if v_type is null or v_type not in ('kirana', 'restaurant', 'tiffin', 'bakery', 'tea_cafe', 'caterer', 'hostel_pg', 'office_pantry', 'other') then
    raise exception 'BUSINESS_TYPE_REQUIRED' using errcode = 'P0001';
  end if;
  if v_state is null or v_state !~ '^[0-9]{2}$' then
    raise exception 'STATE_REQUIRED' using errcode = 'P0001';
  end if;
  if v_gstin is not null and left(v_gstin, 2) <> v_state then
    raise exception 'STATE_GSTIN_MISMATCH:%', left(v_gstin, 2) using errcode = 'P0001';
  end if;
  if not v_same and (v_line is null or char_length(v_line) < 3 or v_city is null or v_pin is null or v_pin !~ '^[1-9][0-9]{5}$') then
    raise exception 'BILLING_ADDRESS_REQUIRED' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p->'receiving_days') = 'array' then
    select coalesce(array_agg(distinct (d #>> '{}')::smallint order by (d #>> '{}')::smallint), '{}') into v_days
      from jsonb_array_elements(p->'receiving_days') d where (d #>> '{}') ~ '^[1-7]$';
  end if;
  if coalesce(cardinality(v_days), 0) = 0 or jsonb_typeof(v_times) <> 'array' or jsonb_array_length(v_times) = 0 then
    raise exception 'RECEIVING_HOURS_REQUIRED' using errcode = 'P0001';
  end if;
  if jsonb_array_length(v_times) > 3 then
    raise exception 'BAD_TIMES' using errcode = 'P0001';
  end if;
  for t in select x from jsonb_array_elements(v_times) x loop
    if not core.b2b_time_ok(t->>'from') or not core.b2b_time_ok(t->>'to') or (t->>'from')::time >= (t->>'to')::time then
      raise exception 'BAD_TIMES' using errcode = 'P0001';
    end if;
  end loop;
  select jsonb_agg(jsonb_build_object('from', x->>'from', 'to', x->>'to') order by x->>'from') into v_times from jsonb_array_elements(v_times) x;

  insert into public.business_profiles (user_id, business_name, gstin, legal_name, business_type, billing_same, billing_line, billing_city,
                                        billing_pincode, billing_state, receiving_days, receiving_times)
  values (v_uid, v_name, v_gstin, v_legal, v_type, v_same, case when v_same then null else v_line end, case when v_same then null else v_city end,
          case when v_same then null else v_pin end, v_state, v_days, v_times)
  on conflict (user_id) do update
     set business_name = excluded.business_name, gstin = excluded.gstin, legal_name = excluded.legal_name, business_type = excluded.business_type,
         billing_same = excluded.billing_same, billing_line = excluded.billing_line, billing_city = excluded.billing_city,
         billing_pincode = excluded.billing_pincode, billing_state = excluded.billing_state, receiving_days = excluded.receiving_days,
         receiving_times = excluded.receiving_times;
  return (select to_jsonb(b) - 'user_id' from public.business_profiles b where b.user_id = v_uid);
end;
$$;

-- What an order keeps of the business (business_snapshot): the name and GSTIN as before, the legal name, the
-- type, the billing address (the delivery address when "same"), the state and the receiving hours.
create or replace function core.b2b_snapshot(p_user_id uuid, p_address public.addresses)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'business_name', b.business_name, 'gstin', b.gstin, 'legal_name', coalesce(b.legal_name, b.business_name),
    'business_type', b.business_type,
    'billing', case when b.billing_same
                    then jsonb_build_object('line', concat_ws(', ', p_address.line1, nullif(p_address.line2, '')), 'city', p_address.city, 'pincode', p_address.pincode)
                    else jsonb_build_object('line', b.billing_line, 'city', b.billing_city, 'pincode', b.billing_pincode) end,
    'state_code', coalesce(b.billing_state, left(b.gstin, 2)),
    'receiving_days', to_jsonb(b.receiving_days), 'receiving_times', b.receiving_times)
    from public.business_profiles b where b.user_id = p_user_id;
$$;

-- ---------------------------------------------------------------------------------------------
-- 3. Delivery times inside the receiving hours
-- ---------------------------------------------------------------------------------------------
-- The business's delivery times from p_from to p_to: each receiving time on each receiving day (India time) in
-- pieces of an hour; a rest shorter than an hour joins the last piece (6:00 to 9:30 gives 6-7, 7-8, 8-9:30).
create or replace function core.b2b_slots(p_user_id uuid, p_from timestamptz, p_to timestamptz)
returns table (slot_start timestamptz, slot_end timestamptz)
language sql stable security definer set search_path = public as $$
  with b as (
    select receiving_days, receiving_times from public.business_profiles where user_id = p_user_id
  ), d as (
    select g::date as day
      from generate_series((p_from at time zone 'Asia/Kolkata')::date, (p_to at time zone 'Asia/Kolkata')::date, interval '1 day') g
  ), w as (
    select d.day, (t->>'from')::time as f, (t->>'to')::time as e
      from b cross join d cross join lateral jsonb_array_elements(b.receiving_times) t
     where extract(isodow from d.day)::smallint = any (b.receiving_days)
       and core.b2b_time_ok(t->>'from') and core.b2b_time_ok(t->>'to') and (t->>'from')::time < (t->>'to')::time
  ), p as (
    select w.day, w.f, w.e, k, greatest(1, floor(extract(epoch from (w.e - w.f)) / 3600))::int as n
      from w cross join generate_series(0, 23) k
  )
  select (p.day + p.f + make_interval(hours => p.k)) at time zone 'Asia/Kolkata',
         (p.day + case when p.k = p.n - 1 then p.e else p.f + make_interval(hours => p.k + 1) end) at time zone 'Asia/Kolkata'
    from p
   where p.k < p.n
     and (p.day + p.f + make_interval(hours => p.k)) at time zone 'Asia/Kolkata' >= p_from
     and (p.day + p.f + make_interval(hours => p.k)) at time zone 'Asia/Kolkata' <= p_to
   order by 1;
$$;

-- Checkout: the delivery times offered for the caller's business at a shop (none without receiving hours).
create or replace function public.b2b_delivery_times(p_store_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  s public.b2b_settings := core.b2b_settings();
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.stores where id = p_store_id and kind = 'retailer') or not public.b2b_access() then
    return '[]'::jsonb;
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('start', x.slot_start, 'end', x.slot_end) order by x.slot_start)
                     from core.b2b_slots(auth.uid(), now() + make_interval(mins => s.lead_minutes), now() + make_interval(days => s.days_ahead)) x), '[]'::jsonb);
end;
$$;

-- "No business delivery here yet" (before the login and GSTIN gate): only whether any wholesale shop delivers
-- to a point, open now or not. Nothing about the shops themselves (they stay behind the gate, 0099).
create or replace function public.b2b_delivers_here(p_lat double precision, p_lng double precision)
returns boolean language sql stable security definer set search_path = public as $$
  select p_lat is not null and p_lng is not null
     and exists (select 1 from public.stores s where s.kind = 'retailer' and not coalesce(s.is_demo, false) and public.location_serves(s, p_lat, p_lng));
$$;

-- ---------------------------------------------------------------------------------------------
-- 4. Standing orders
-- ---------------------------------------------------------------------------------------------
create table public.standing_orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  store_id uuid not null references public.stores (id),
  address_id uuid references public.addresses (id) on delete set null,
  frequency text not null check (frequency in ('weekly', 'fortnightly', 'monthly')),
  -- ISO days of the week (weekly, fortnightly); the date of the month (monthly, 1 to 28).
  days smallint[] not null default '{}' check (days <@ array[1, 2, 3, 4, 5, 6, 7]::smallint[]),
  month_day smallint check (month_day between 1 and 28),
  -- One list for every day (standing_order_items.day 0), or a list per day of the week.
  same_list boolean not null default true,
  window_from time not null,
  window_to time not null,
  -- Pay at delivery (cash or UPI at the door), or prepaid online from the evening message (unpaid by the
  -- delivery day: pay at the door). Never credit.
  payment text not null check (payment in ('cod', 'prepaid')),
  starts_on date not null,
  -- Paused: nothing comes before this date; it starts again by itself.
  paused_until date,
  status text not null default 'active' check (status in ('active', 'stopped')),
  stopped_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (window_from < window_to),
  check ((frequency = 'monthly') = (month_day is not null)),
  check (frequency = 'monthly' or cardinality(days) between 1 and 7)
);
create index standing_orders_user_idx on public.standing_orders (user_id, created_at desc);
create index standing_orders_active_idx on public.standing_orders (status) where status = 'active';

create table public.standing_order_items (
  standing_order_id uuid not null references public.standing_orders (id) on delete cascade,
  -- 0: the list for every day; 1 to 7: that day of the week's own list.
  day smallint not null check (day between 0 and 7),
  product_id uuid not null references public.products (id),
  quantity integer not null check (quantity between 1 and 500),
  primary key (standing_order_id, day, product_id)
);

-- One row per date that needs one: a skip, a change for that date only, the evening message, the order made.
create table public.standing_order_days (
  id uuid primary key default gen_random_uuid(),
  standing_order_id uuid not null references public.standing_orders (id) on delete cascade,
  on_date date not null,
  skipped boolean not null default false,
  -- This date's own list (changed this week only): [{"product_id", "quantity"}].
  items jsonb check (items is null or jsonb_typeof(items) = 'array'),
  -- The evening-before message: the amount at that evening's prices.
  quoted_amount bigint,
  message_sent_at timestamptz,
  order_id uuid references public.orders (id) on delete set null,
  made_at timestamptz,
  -- Why the order could not be made (the refusal's code), shown on the standing order page.
  problem text,
  -- The delivery day's prices and the pay-at-the-door step done.
  day_start_at timestamptz,
  unique (standing_order_id, on_date)
);
create index standing_order_days_date_idx on public.standing_order_days (on_date);

alter table public.orders
  add column deliver_from timestamptz,
  add column deliver_to timestamptz,
  add column standing_order_id uuid references public.standing_orders (id) on delete set null,
  -- B2B at a shop that confirms stock first: the wallet is spent when it confirms.
  add column b2b_use_wallet boolean,
  add constraint orders_deliver_window check ((deliver_from is null) = (deliver_to is null) and (deliver_from is null or deliver_from < deliver_to));
create index orders_standing_idx on public.orders (standing_order_id) where standing_order_id is not null;
comment on column public.orders.deliver_from is 'B2B (0151): the chosen delivery time inside the receiving hours (start); deliver_to its end.';
comment on column public.orders.standing_order_id is 'B2B (0151): made from this standing order (the Console''s "Standing" tag).';

-- The business reads its own; admins read all; a shop's own people read their shop's (the order pages).
alter table public.standing_orders enable row level security;
alter table public.standing_order_items enable row level security;
alter table public.standing_order_days enable row level security;
create policy "standing_orders read" on public.standing_orders for select
  using (user_id = auth.uid() or public.is_admin() or public.can_work_store(store_id));
create policy "standing_order_items read" on public.standing_order_items for select
  using (exists (select 1 from public.standing_orders s where s.id = standing_order_id and (s.user_id = auth.uid() or public.is_admin() or public.can_work_store(s.store_id))));
create policy "standing_order_days read" on public.standing_order_days for select
  using (exists (select 1 from public.standing_orders s where s.id = standing_order_id and (s.user_id = auth.uid() or public.is_admin() or public.can_work_store(s.store_id))));
revoke all on table public.standing_orders, public.standing_order_items, public.standing_order_days from public, anon, authenticated;
grant select on table public.standing_orders, public.standing_order_items, public.standing_order_days to authenticated, service_role;
comment on table public.standing_orders is 'B2B standing orders (0151): the same order on chosen days unless skipped (customer data: never pushed from the test system).';
comment on table public.standing_order_items is 'B2B standing orders (0151): the list, for every day or per day of the week (customer data).';
comment on table public.standing_order_days is 'B2B standing orders (0151): skips, changes for one date, the evening message and the order made (customer data).';

-- The first date still open to changes at p_now (India time): tomorrow until the cut-off, then the day after.
create or replace function core.b2b_open_from(p_now timestamptz default now())
returns date language sql stable security definer set search_path = public as $$
  select (p_now at time zone 'Asia/Kolkata')::date
         + case when (p_now at time zone 'Asia/Kolkata')::time < (core.b2b_settings()).cutoff then 1 else 2 end;
$$;

-- When changes for a date close: the cut-off the evening before.
create or replace function core.b2b_closes_at(p_day date)
returns timestamptz language sql stable security definer set search_path = public as $$
  select ((p_day - 1)::timestamp + (core.b2b_settings()).cutoff) at time zone 'Asia/Kolkata';
$$;

-- Whether a standing order comes on a date by its pattern (stopped, paused and skipped dates aside).
create or replace function core.standing_comes(s public.standing_orders, p_day date)
returns boolean language sql stable set search_path = public as $$
  select s.status = 'active' and p_day >= s.starts_on and (s.paused_until is null or p_day >= s.paused_until)
     and case s.frequency
           when 'monthly' then extract(day from p_day)::int = s.month_day
           when 'weekly' then extract(isodow from p_day)::smallint = any (s.days)
           else extract(isodow from p_day)::smallint = any (s.days)
                and ((p_day - date_trunc('week', s.starts_on)::date) / 7) % 2 = 0
         end;
$$;

-- A date's list: its own (changed this week only), else that day's or the every-day list.
create or replace function core.standing_lines(s public.standing_orders, p_day date)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(
    (select d.items from public.standing_order_days d where d.standing_order_id = s.id and d.on_date = p_day and d.items is not null),
    (select jsonb_agg(jsonb_build_object('product_id', i.product_id, 'quantity', i.quantity) order by i.product_id)
       from public.standing_order_items i
      where i.standing_order_id = s.id and i.day = case when s.same_list or s.frequency = 'monthly' then 0 else extract(isodow from p_day)::smallint end),
    '[]'::jsonb);
$$;

-- A list's amount at a shop at today's prices (the evening message, the week ahead).
create or replace function core.standing_amount(p_store_id uuid, p_lines jsonb)
returns bigint language sql stable security definer set search_path = public as $$
  select coalesce(sum(coalesce(i.price_override, p.price) * (l->>'quantity')::int), 0)::bigint
    from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) l
    join public.products p on p.id = (l->>'product_id')::uuid and p.is_active
    left join public.inventory i on i.store_id = p_store_id and i.product_id = p.id
   where coalesce(i.listed, false);
$$;

-- A list as the business sends it, checked: [{"product_id", "quantity"}], 1 to 500 each, listed at the shop.
create or replace function core.standing_clean_list(p_store_id uuid, p_items jsonb)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v jsonb;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'EMPTY_LIST' using errcode = 'P0001';
  end if;
  if exists (select 1 from jsonb_array_elements(p_items) e
              where (e->>'product_id') !~ '^[0-9a-f-]{36}$' or (e->>'quantity') !~ '^[0-9]+$' or (e->>'quantity')::int not between 1 and 500) then
    raise exception 'INVALID_QUANTITY' using errcode = 'P0001';
  end if;
  select jsonb_agg(jsonb_build_object('product_id', x.product_id, 'quantity', x.quantity) order by x.product_id) into v
    from (select (e->>'product_id')::uuid as product_id, sum((e->>'quantity')::int)::int as quantity from jsonb_array_elements(p_items) e group by 1) x;
  if exists (select 1 from jsonb_array_elements(v) e
              where not exists (select 1 from public.inventory i join public.products p on p.id = i.product_id and p.is_active
                                 where i.store_id = p_store_id and i.product_id = (e->>'product_id')::uuid and i.listed)) then
    raise exception 'PRODUCT_UNAVAILABLE' using errcode = 'P0001';
  end if;
  if exists (select 1 from jsonb_array_elements(v) e where (e->>'quantity')::int > 500) then
    raise exception 'INVALID_QUANTITY' using errcode = 'P0001';
  end if;
  return v;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 5. Placing a B2B order (the checkout, and a standing order at the cut-off)
-- ---------------------------------------------------------------------------------------------
-- The wallet pays what it can of what is still due (the balance now; only while the Wallet switch is On); the
-- rest stays the open payment. Covering everything makes it a wallet order. Answers what the wallet paid.
create or replace function core.b2b_take_wallet(p_order_id uuid)
returns bigint language plpgsql security definer set search_path = public as $$
declare
  o public.orders%rowtype;
  v_due bigint;
  v_balance bigint;
  v_take bigint;
begin
  select * into o from public.orders where id = p_order_id for update;
  update public.orders set b2b_use_wallet = false where id = p_order_id and b2b_use_wallet;
  if not core.wallet_on() then
    return 0;
  end if;
  v_due := greatest(o.total - core.order_prepaid(o.id), 0);
  select wallet_balance into v_balance from public.profiles where id = o.user_id for update;
  v_take := least(greatest(coalesce(v_balance, 0), 0), v_due);
  if v_take <= 0 then
    return 0;
  end if;
  update public.profiles set wallet_balance = wallet_balance - v_take where id = o.user_id and wallet_balance >= v_take;
  if not found then
    raise exception 'INSUFFICIENT_WALLET' using errcode = 'P0001';
  end if;
  insert into public.wallet_transactions (user_id, amount, kind, order_id, note)
  values (o.user_id, -v_take, 'order_debit', o.id, case when v_take >= v_due then 'Order payment' else 'Order payment (part)' end);
  insert into public.payments (order_id, provider, method, amount, status) values (o.id, 'wallet', 'ration_wallet', v_take, 'captured');
  if v_take >= v_due then
    delete from public.payments where order_id = o.id and status = 'created';
    update public.orders set payment_method = 'ration_wallet' where id = o.id;
  else
    update public.payments set amount = v_due - v_take where order_id = o.id and status = 'created';
  end if;
  return v_take;
end;
$$;

-- One B2B order (b2b_place_order and the standing orders' cut-off): the shop, the section, the business, the
-- address, the lines (a shop with stock in RationMart holds them), the coupon (B2B as an audience), the
-- minimum, the payment (online at once at a shop that accepts at once; after it confirms otherwise), the wallet
-- and the delivery time. Answers the order's id.
create or replace function core.b2b_create_order(p_user_id uuid, p_store_id uuid, p_address_id uuid, p_items jsonb, p_method public.payment_method,
                                                 p_note text, p_coupon_code text, p_use_wallet boolean, p_deliver_from timestamptz,
                                                 p_deliver_to timestamptz, p_standing_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_store public.stores%rowtype;
  v_address public.addresses%rowtype;
  v_coupon public.coupons%rowtype;
  v_order_id uuid;
  v_auto boolean;
  v_status public.order_status;
  v_min bigint;
  v_subtotal bigint;
  v_rules jsonb;
  v_base_delivery bigint;
  v_discount bigint := 0;
  v_redeemed integer;
  v_wallet bigint := 0;
begin
  perform public.ordering_check(p_user_id);
  select * into v_store from public.stores where id = p_store_id for share;
  if not found or v_store.kind <> 'retailer' or not v_store.is_open then
    raise exception 'STORE_CLOSED' using errcode = 'P0001';
  end if;
  if not public.section_access(p_user_id, 'b2b') then
    raise exception '%', case when (select is_enabled from public.sections where channel = 'b2b') then 'INVITE_ONLY' else 'SECTION_CLOSED' end using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.business_profiles where user_id = p_user_id) then
    raise exception 'BUSINESS_PROFILE_REQUIRED' using errcode = 'P0001';
  end if;
  select * into v_address from public.addresses where id = p_address_id and user_id = p_user_id;
  if not found then
    raise exception 'ADDRESS_NOT_FOUND' using errcode = 'P0001';
  end if;
  if not public.location_serves(v_store, v_address.lat, v_address.lng) then
    raise exception 'ADDRESS_NOT_SERVICEABLE' using errcode = 'P0001';
  end if;
  if p_method = 'ration_wallet' then
    raise exception 'PAYMENT_METHOD_NOT_ALLOWED' using errcode = 'P0001';
  end if;
  -- The coupon, as place_order checks it (before this order exists, so a first-order coupon sees the others only).
  if nullif(trim(coalesce(p_coupon_code, '')), '') is not null then
    select * into v_coupon from public.coupons where upper(code) = upper(trim(p_coupon_code)) and is_active
      and (starts_at is null or starts_at <= now()) and (ends_at is null or ends_at >= now()) for update;
    if not found then
      raise exception 'COUPON_INVALID' using errcode = 'P0001';
    end if;
    if v_coupon.total_limit is not null and v_coupon.used_count >= v_coupon.total_limit then
      raise exception 'COUPON_EXHAUSTED' using errcode = 'P0001';
    end if;
    select count(*) into v_redeemed from public.coupon_redemptions where coupon_id = v_coupon.id and user_id = p_user_id;
    if v_redeemed >= v_coupon.per_user_limit then
      raise exception 'COUPON_ALREADY_USED' using errcode = 'P0001';
    end if;
    if v_coupon.first_order_only and exists (select 1 from public.orders where user_id = p_user_id and status not in ('cancelled', 'pending_payment')) then
      raise exception 'COUPON_FIRST_ORDER_ONLY' using errcode = 'P0001';
    end if;
  end if;

  v_auto := v_store.order_mode = 'auto';
  v_status := case when not v_auto then 'awaiting_confirmation' when p_method = 'cod' then 'placed' else 'pending_payment' end;
  insert into public.orders (user_id, store_id, address_snapshot, status, payment_method, subtotal, total, customer_note, business_snapshot, respond_by,
                             carry_bags, deliver_from, deliver_to, standing_order_id, b2b_use_wallet)
  values (p_user_id, p_store_id, to_jsonb(v_address) - 'location', v_status, p_method, 0, 0, p_note, core.b2b_snapshot(p_user_id, v_address),
          case v_status
            -- A standing order made the evening before: the shop has until an hour before the delivery time.
            when 'awaiting_confirmation' then greatest(now() + make_interval(mins => v_store.confirm_minutes),
                                                       coalesce(case when p_standing_id is not null then p_deliver_from - interval '1 hour' end, now()))
            -- A prepaid standing order: paid by the delivery day, else at the door (core.standing_day_start).
            when 'pending_payment' then case when p_standing_id is not null and p_deliver_from is not null then greatest(p_deliver_from, now() + interval '2 hours')
                                             else now() + interval '2 hours' end end,
          false, p_deliver_from, p_deliver_to, p_standing_id, case when coalesce(p_use_wallet, false) and not v_auto then true end)
  returning id into v_order_id;
  perform public.add_order_lines(v_order_id, p_items);
  perform public.recompute_order_totals(v_order_id);
  select subtotal into v_subtotal from public.orders where id = v_order_id;
  v_rules := core.fee_rules(p_store_id);
  v_min := (v_rules->>'min_order')::bigint;
  -- A standing order's list was checked against the minimum when it was saved; its day is made all the same.
  if p_standing_id is null and v_subtotal < coalesce(v_min, 0) then
    raise exception 'BELOW_MINIMUM:%', v_min using errcode = 'P0001';
  end if;
  if v_coupon.id is not null then
    if v_subtotal < v_coupon.min_order_amount then
      raise exception 'COUPON_MIN_ORDER:%', v_coupon.min_order_amount using errcode = 'P0001';
    end if;
    v_base_delivery := case when v_subtotal >= (v_rules->>'free_delivery_from')::bigint then 0 else (v_rules->>'delivery_fee')::bigint end;
    v_discount := case v_coupon.discount_type
                    when 'free_delivery' then v_base_delivery
                    when 'flat' then least(v_coupon.discount_value, v_subtotal)
                    else least(floor(v_subtotal * v_coupon.discount_value / 100.0)::bigint, coalesce(v_coupon.max_discount, v_subtotal), v_subtotal) end;
    update public.orders set discount = v_discount, coupon_code = v_coupon.code where id = v_order_id;
    perform public.recompute_order_totals(v_order_id);
    -- The redemption's own rule refuses a coupon meant for other sections, stores or areas (COUPON_NOT_HERE).
    insert into public.coupon_redemptions (coupon_id, user_id, order_id) values (v_coupon.id, p_user_id, v_order_id);
    update public.coupons set used_count = used_count + 1 where id = v_coupon.id;
  end if;
  perform public.open_payment(v_order_id, p_method);
  -- The wallet: at once where the shop accepts at once (on a prepaid standing order too); at a shop that
  -- confirms stock first, when it confirms (release_confirmed_order).
  if coalesce(p_use_wallet, false) and v_auto then
    v_wallet := core.b2b_take_wallet(v_order_id);
    if v_status = 'pending_payment' and (select payment_method from public.orders where id = v_order_id) = 'ration_wallet' then
      v_status := 'placed';
      update public.orders set status = 'placed', respond_by = null where id = v_order_id;
    end if;
  end if;
  perform public.append_order_event(v_order_id, v_status,
    concat_ws(' ', case when p_standing_id is not null then 'Standing order.' end,
              case when v_auto then 'Accepted: the shop has these items in stock' else 'Sent to the retailer to confirm stock' end
              || case when v_wallet > 0 then format(' (₹%s from the RationMart wallet)', public.rupees_text(v_wallet)) else '' end), p_user_id);
  return v_order_id;
end;
$$;

-- The checkout (place-order, with the service key). As 0141, with the coupon, the wallet and the delivery time
-- (one of b2b_delivery_times; old apps send none). Answers as before, plus the payment method, what the wallet
-- paid, what is left to pay and the delivery time.
drop function public.b2b_place_order(uuid, uuid, uuid, jsonb, public.payment_method, text, bigint);
create function public.b2b_place_order(p_user_id uuid, p_store_id uuid, p_address_id uuid, p_items jsonb, p_payment_method public.payment_method,
                                       p_customer_note text default null, p_expected_total bigint default null, p_coupon_code text default null,
                                       p_use_wallet boolean default false, p_deliver_from timestamptz default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  s public.b2b_settings := core.b2b_settings();
  v_to timestamptz;
  v_order_id uuid;
  v_total bigint;
  o public.orders%rowtype;
begin
  if p_deliver_from is not null then
    select x.slot_end into v_to
      from core.b2b_slots(p_user_id, now() + make_interval(mins => s.lead_minutes), now() + make_interval(days => s.days_ahead)) x
     where x.slot_start = p_deliver_from;
    if v_to is null then
      raise exception 'DELIVERY_TIME_UNAVAILABLE' using errcode = 'P0001';
    end if;
  end if;
  v_order_id := core.b2b_create_order(p_user_id, p_store_id, p_address_id, p_items, p_payment_method, p_customer_note, p_coupon_code,
                                      p_use_wallet, p_deliver_from, v_to, null);
  select total into v_total from public.orders where id = v_order_id;
  if p_expected_total is not null and p_expected_total <> v_total then
    raise exception 'PRICE_CHANGED:%', v_total using errcode = 'P0001';
  end if;
  delete from public.cart_items where cart_id = (select id from public.carts where user_id = p_user_id);
  select * into o from public.orders where id = v_order_id;
  return jsonb_build_object('order_id', o.id, 'order_number', o.order_number, 'status', o.status, 'total', o.total, 'subtotal', o.subtotal,
                            'discount', o.discount, 'delivery_fee', o.delivery_fee, 'handling_fee', 0, 'tip', 0, 'respond_by', o.respond_by,
                            'payment_method', o.payment_method, 'wallet_paid', core.order_wallet_left(o.id),
                            'to_pay', greatest(o.total - core.order_prepaid(o.id), 0), 'deliver_from', o.deliver_from, 'deliver_to', o.deliver_to);
end;
$$;

-- As 0141, except that the open payment is what is still due (the total less what the wallet or a payment
-- already paid), not the whole total, so a wallet part is never asked for twice.
create or replace function public.recompute_order_totals(p_order_id uuid)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
  v_rules jsonb;
  v_subtotal bigint;
  v_delivery bigint;
  v_small bigint := 0;
  v_bags bigint := 0;
  v_legacy bigint := 0;
  v_total bigint;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  v_rules := core.fee_rules(v_order.store_id);
  if v_order.bill_photo_path is not null and not exists (select 1 from public.order_items where order_id = p_order_id) then
    v_subtotal := v_order.subtotal;
  else
    select coalesce(sum(line_total), 0) into v_subtotal from public.order_items where order_id = p_order_id;
  end if;
  v_delivery := case when v_subtotal >= (v_rules->>'free_delivery_from')::bigint then 0 else (v_rules->>'delivery_fee')::bigint end;
  if v_order.channel <> 'b2b' then
    v_small := case when v_subtotal > 0 and v_subtotal < (v_rules->>'small_cart_below')::bigint then (v_rules->>'small_cart_fee')::bigint else 0 end;
    if v_order.carry_bags is null then
      v_legacy := 500;
    elsif v_order.carry_bags then
      v_bags := (v_rules->>'bag_fee')::bigint;
    end if;
  end if;
  v_total := greatest(0, v_subtotal - v_order.discount) + v_delivery + v_small + v_bags + v_legacy + v_order.tip;
  update public.orders set subtotal = v_subtotal, delivery_fee = v_delivery, handling_fee = v_small + v_bags + v_legacy,
                           small_order_fee = v_small, bag_fee = v_bags, total = v_total
   where id = p_order_id;
  update public.payments set amount = greatest(v_total - core.order_prepaid(p_order_id), 0) where order_id = p_order_id and status = 'created';
  return v_total;
end;
$$;
revoke execute on function public.recompute_order_totals(uuid) from public, anon, authenticated;

-- As 0015, with: the wallet a business chose at a shop that confirms stock first is spent now; and a prepaid
-- standing order has until its delivery time to be paid (then it is paid at the door, core.standing_day_start).
create or replace function public.release_confirmed_order(p_order_id uuid, p_note text, p_actor uuid)
returns public.order_status
language plpgsql
security definer
set search_path = public
as $$
declare
  o public.orders%rowtype;
  v_status public.order_status;
  v_wallet bigint := 0;
begin
  select * into o from public.orders where id = p_order_id for update;
  if o.b2b_use_wallet then
    v_wallet := core.b2b_take_wallet(p_order_id);
    select * into o from public.orders where id = p_order_id;
  end if;
  v_status := case when o.payment_method in ('cod', 'ration_wallet') then 'placed' else 'pending_payment' end;
  update public.orders
     set status = v_status,
         respond_by = case when v_status = 'pending_payment' then
                             case when o.standing_order_id is not null and o.deliver_from is not null then greatest(o.deliver_from, now() + interval '2 hours')
                                  else now() + interval '2 hours' end end
   where id = p_order_id;
  perform public.append_order_event(p_order_id, v_status,
    p_note || case when v_wallet > 0 then format(' (₹%s from the RationMart wallet)', public.rupees_text(v_wallet)) else '' end, p_actor);
  return v_status;
end;
$$;
revoke execute on function public.release_confirmed_order(uuid, text, uuid) from public, anon, authenticated;

-- As 0066, except that a standing order is made at the cut-off whatever the shop's hours (it is delivered in
-- the business's hours, not now).
create or replace function public.orders_store_open()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.photo_request_id is null and new.standing_order_id is null then
    perform public.require_store_open(new.store_id);
  end if;
  return new;
end;
$$;
revoke execute on function public.orders_store_open() from public, anon;

-- "Order these again" (fixed): the section and the shop the order came from, with what was actually delivered
-- (lines the shop removed left out), so a B2B order fills the Business cart at that shop.
create or replace function public.order_again(p_order_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'section', case when o.channel = 'morning' then 'ten_min' else o.channel end,
    'store_id', o.store_id,
    'store_kind', (select kind from public.stores where id = o.store_id),
    'store_name', (select name from public.stores where id = o.store_id),
    'lines', coalesce((select jsonb_agg(jsonb_build_object('product_id', i.product_id, 'quantity', i.quantity) order by i.name)
                         from public.order_items i
                        where i.order_id = o.id and i.product_id is not null and i.quantity > 0 and i.change is distinct from 'removed'), '[]'::jsonb))
    from public.orders o
   where o.id = p_order_id and o.user_id = auth.uid();
$$;

-- Buy again: the business's own (Business orders only, "Kitchen basics, a tap away.") and the household's
-- (everything else), never mixed. As customer_buy_again (0108), split by the order's section.
create or replace function core.buy_again_in(p_business boolean, p_limit integer)
returns table (product_id uuid, name text, unit_label text, image_url text, times_ordered integer, last_ordered_at timestamptz, last_quantity integer)
language sql stable security definer set search_path = public as $$
  with lines as (
    select i.product_id, o.id as order_id, o.created_at, i.quantity, i.name, i.unit_label, i.image_url
      from public.orders o
      join public.order_items i on i.order_id = o.id
      join public.products p on p.id = i.product_id and core.has_photo(p.images)
     where o.user_id = auth.uid()
       and o.status not in ('pending_payment', 'cancelled')
       and i.quantity > 0
       and (o.channel = 'b2b') = p_business
  ), latest as (
    select distinct on (l.product_id) l.product_id, l.created_at, l.quantity, l.name, l.unit_label, l.image_url
      from lines l
     order by l.product_id, l.created_at desc
  )
  select l.product_id, l.name, l.unit_label, l.image_url, count(distinct x.order_id)::integer, l.created_at, l.quantity
    from latest l
    join lines x on x.product_id = l.product_id
   group by l.product_id, l.name, l.unit_label, l.image_url, l.created_at, l.quantity
   order by l.created_at desc, count(distinct x.order_id) desc
   limit greatest(1, least(coalesce(p_limit, 200), 500));
$$;

create or replace function public.customer_buy_again(p_limit integer default 200)
returns table (product_id uuid, name text, unit_label text, image_url text, times_ordered integer, last_ordered_at timestamptz, last_quantity integer)
language sql stable security definer set search_path = public as $$
  select * from core.buy_again_in(false, p_limit);
$$;

create or replace function public.b2b_buy_again(p_limit integer default 200)
returns table (product_id uuid, name text, unit_label text, image_url text, times_ordered integer, last_ordered_at timestamptz, last_quantity integer)
language sql stable security definer set search_path = public as $$
  select * from core.buy_again_in(true, p_limit);
$$;


-- ---------------------------------------------------------------------------------------------
-- 6. Standing orders: the business's side
-- ---------------------------------------------------------------------------------------------
-- Whether a delivery time sits inside one of the business's receiving times.
create or replace function core.b2b_window_ok(p_user_id uuid, p_from time, p_to time)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(p_from < p_to and exists (
    select 1 from public.business_profiles b cross join lateral jsonb_array_elements(b.receiving_times) t
     where b.user_id = p_user_id and core.b2b_time_ok(t->>'from') and core.b2b_time_ok(t->>'to')
       and p_from >= (t->>'from')::time and p_to <= (t->>'to')::time), false);
$$;

create or replace function core.standing_own(p_id uuid)
returns public.standing_orders language plpgsql security definer set search_path = public as $$
declare
  s public.standing_orders;
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  select * into s from public.standing_orders where id = p_id and user_id = auth.uid() for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  return s;
end;
$$;

-- The standing order as the page shows it: the pattern, the lists with today's prices, the coming dates (the
-- next 8 weeks: comes, skipped, changed, sent to the shop) with their amounts, and the delivered orders.
create or replace function core.standing_json(s public.standing_orders)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', s.id, 'store_id', s.store_id, 'store_name', st.name, 'address_id', s.address_id,
    'address_line', (select concat_ws(', ', a.line1, a.line2) from public.addresses a where a.id = s.address_id),
    'frequency', s.frequency, 'days', to_jsonb(s.days), 'month_day', s.month_day, 'same_list', s.same_list,
    'window_from', to_char(s.window_from, 'HH24:MI'), 'window_to', to_char(s.window_to, 'HH24:MI'), 'payment', s.payment,
    'starts_on', s.starts_on, 'paused_until', s.paused_until, 'status', s.status, 'created_at', s.created_at,
    'open_from', core.b2b_open_from(now()),
    'lists', coalesce((select jsonb_agg(jsonb_build_object('day', i.day, 'product_id', i.product_id, 'quantity', i.quantity, 'name', p.name,
                                                         'unit_label', p.unit_label, 'image_url', p.images[1],
                                                         'price', coalesce(inv.price_override, p.price), 'listed', coalesce(inv.listed, false) and p.is_active)
                                      order by i.day, p.name)
                         from public.standing_order_items i join public.products p on p.id = i.product_id
                         left join public.inventory inv on inv.store_id = s.store_id and inv.product_id = i.product_id
                        where i.standing_order_id = s.id), '[]'::jsonb),
    'dates', coalesce((
      select jsonb_agg(jsonb_build_object(
               'date', g.day, 'closes_at', core.b2b_closes_at(g.day),
               'state', case when d.order_id is not null then 'sent' when d.problem is not null then 'problem' when d.skipped then 'skipped'
                             when d.items is not null then 'changed' else 'comes' end,
               'items', jsonb_array_length(core.standing_lines(s, g.day)),
               'amount', coalesce(d.quoted_amount, core.standing_amount(s.store_id, core.standing_lines(s, g.day))),
               'own_list', case when d.items is not null then d.items end,
               'order_id', d.order_id, 'problem', d.problem) order by g.day)
        from generate_series((now() at time zone 'Asia/Kolkata')::date, (now() at time zone 'Asia/Kolkata')::date + 56, interval '1 day') x
        cross join lateral (select x::date as day) g
        left join public.standing_order_days d on d.standing_order_id = s.id and d.on_date = g.day
       where core.standing_comes(s, g.day) or d.order_id is not null), '[]'::jsonb),
    'delivered', coalesce((
      select jsonb_agg(jsonb_build_object('order_id', o.id, 'order_number', o.order_number, 'delivered_at', o.delivered_at, 'total', o.total,
                                          'payment_method', o.payment_method) order by o.delivered_at desc)
        from (select * from public.orders where standing_order_id = s.id and status = 'delivered' order by delivered_at desc limit 10) o), '[]'::jsonb))
    from public.stores st where st.id = s.store_id;
$$;

-- Set up a standing order (p_id null) or edit it for good. p: store_id, address_id, frequency ('weekly',
-- 'fortnightly', 'monthly'), days, month_day, same_list, lists ({"0": [...]} or {"1": [...], "4": [...]}),
-- window_from, window_to ("06:30"), payment ('cod' or 'prepaid'), starts_on. Refusals: UNAUTHENTICATED,
-- BUSINESS_PROFILE_REQUIRED, RECEIVING_HOURS_REQUIRED, STORE_CLOSED, ADDRESS_NOT_FOUND, ADDRESS_NOT_SERVICEABLE,
-- BAD_PATTERN, OUTSIDE_RECEIVING_HOURS, BAD_PAYMENT, EMPTY_LIST, INVALID_QUANTITY, PRODUCT_UNAVAILABLE,
-- BELOW_MINIMUM:<paise>, START_TOO_SOON:<first open date>, NOT_FOUND.
create or replace function public.b2b_standing_save(p_id uuid, p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  s public.standing_orders;
  v_store public.stores%rowtype;
  v_address public.addresses%rowtype;
  v_freq text := coalesce(p->>'frequency', 'weekly');
  v_days smallint[];
  v_month smallint := nullif(p->>'month_day', '')::smallint;
  v_same boolean := coalesce((p->>'same_list')::boolean, true);
  v_from time;
  v_to time;
  v_pay text := coalesce(p->>'payment', 'cod');
  v_starts date := coalesce(nullif(p->>'starts_on', '')::date, core.b2b_open_from(now()));
  v_lists jsonb := coalesce(p->'lists', '{}'::jsonb);
  v_need smallint[];
  v_list jsonb;
  v_min bigint;
  d smallint;
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.business_profiles b where b.user_id = v_uid and public.gstin_valid(b.gstin)) then
    raise exception 'BUSINESS_PROFILE_REQUIRED' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.business_profiles b where b.user_id = v_uid and cardinality(b.receiving_days) > 0 and jsonb_array_length(b.receiving_times) > 0) then
    raise exception 'RECEIVING_HOURS_REQUIRED' using errcode = 'P0001';
  end if;
  if p_id is not null then
    s := core.standing_own(p_id);
    if s.status = 'stopped' then
      raise exception 'NOT_FOUND' using errcode = 'P0001';
    end if;
  end if;
  select * into v_store from public.stores where id = coalesce(s.store_id, nullif(p->>'store_id', '')::uuid) and kind = 'retailer';
  if not found then
    raise exception 'STORE_CLOSED' using errcode = 'P0001';
  end if;
  select * into v_address from public.addresses where id = coalesce(nullif(p->>'address_id', '')::uuid, s.address_id) and user_id = v_uid;
  if not found then
    raise exception 'ADDRESS_NOT_FOUND' using errcode = 'P0001';
  end if;
  if not public.location_serves(v_store, v_address.lat, v_address.lng) then
    raise exception 'ADDRESS_NOT_SERVICEABLE' using errcode = 'P0001';
  end if;
  if v_freq not in ('weekly', 'fortnightly', 'monthly') then
    raise exception 'BAD_PATTERN' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p->'days') = 'array' then
    select coalesce(array_agg(distinct (x #>> '{}')::smallint order by (x #>> '{}')::smallint), '{}') into v_days
      from jsonb_array_elements(p->'days') x where (x #>> '{}') ~ '^[1-7]$';
  end if;
  v_days := coalesce(v_days, '{}');
  if v_freq = 'monthly' then
    if v_month is null or v_month not between 1 and 28 then
      raise exception 'BAD_PATTERN' using errcode = 'P0001';
    end if;
    v_days := '{}';
    v_same := true;
  else
    v_month := null;
    if cardinality(v_days) = 0 then
      raise exception 'BAD_PATTERN' using errcode = 'P0001';
    end if;
    -- Delivered only on the days it receives.
    if not v_days <@ (select receiving_days from public.business_profiles where user_id = v_uid) then
      raise exception 'OUTSIDE_RECEIVING_HOURS' using errcode = 'P0001';
    end if;
  end if;
  if not core.b2b_time_ok(p->>'window_from') or not core.b2b_time_ok(p->>'window_to') then
    raise exception 'OUTSIDE_RECEIVING_HOURS' using errcode = 'P0001';
  end if;
  v_from := (p->>'window_from')::time;
  v_to := (p->>'window_to')::time;
  if not core.b2b_window_ok(v_uid, v_from, v_to) then
    raise exception 'OUTSIDE_RECEIVING_HOURS' using errcode = 'P0001';
  end if;
  if v_pay not in ('cod', 'prepaid') then
    raise exception 'BAD_PAYMENT' using errcode = 'P0001';
  end if;
  -- A new standing order starts on a date still open to changes (an edit keeps its start).
  if p_id is null and v_starts < core.b2b_open_from(now()) then
    raise exception 'START_TOO_SOON:%', core.b2b_open_from(now()) using errcode = 'P0001';
  end if;
  -- The lists: one for every day, or one per chosen day; each at least the shop's minimum at today's prices.
  v_need := case when v_same then array[0]::smallint[] else v_days end;
  v_min := coalesce((core.fee_rules(v_store.id)->>'min_order')::bigint, 0);
  foreach d in array v_need loop
    v_list := core.standing_clean_list(v_store.id, v_lists->(d::text));
    if core.standing_amount(v_store.id, v_list) < v_min then
      raise exception 'BELOW_MINIMUM:%', v_min using errcode = 'P0001';
    end if;
  end loop;

  if p_id is null then
    insert into public.standing_orders (user_id, store_id, address_id, frequency, days, month_day, same_list, window_from, window_to, payment, starts_on)
    values (v_uid, v_store.id, v_address.id, v_freq, v_days, v_month, v_same, v_from, v_to, v_pay, v_starts)
    returning * into s;
  else
    update public.standing_orders
       set address_id = v_address.id, frequency = v_freq, days = v_days, month_day = v_month, same_list = v_same, window_from = v_from,
           window_to = v_to, payment = v_pay, updated_at = now()
     where id = s.id
    returning * into s;
    delete from public.standing_order_items where standing_order_id = s.id;
  end if;
  foreach d in array v_need loop
    insert into public.standing_order_items (standing_order_id, day, product_id, quantity)
    select s.id, d, (e->>'product_id')::uuid, (e->>'quantity')::int from jsonb_array_elements(core.standing_clean_list(v_store.id, v_lists->(d::text))) e;
  end loop;
  return core.standing_json(s);
end;
$$;

-- Change one date: this date only (p_for_good false: its own list), or that day's list for good ("Every
-- Monday"; the every-day list when it has one list). Until the cut-off the evening before (CHANGES_CLOSED).
create or replace function public.b2b_standing_change_day(p_id uuid, p_date date, p_items jsonb, p_for_good boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  s public.standing_orders := core.standing_own(p_id);
  v_list jsonb;
  v_day smallint;
begin
  if s.status = 'stopped' or p_date is null or not core.standing_comes(s, p_date) then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if now() >= core.b2b_closes_at(p_date) or exists (select 1 from public.standing_order_days where standing_order_id = s.id and on_date = p_date and order_id is not null) then
    raise exception 'CHANGES_CLOSED' using errcode = 'P0001';
  end if;
  v_list := core.standing_clean_list(s.store_id, p_items);
  if coalesce(p_for_good, false) then
    v_day := case when s.same_list or s.frequency = 'monthly' then 0 else extract(isodow from p_date)::smallint end;
    delete from public.standing_order_items where standing_order_id = s.id and day = v_day;
    insert into public.standing_order_items (standing_order_id, day, product_id, quantity)
    select s.id, v_day, (e->>'product_id')::uuid, (e->>'quantity')::int from jsonb_array_elements(v_list) e;
    update public.standing_order_days set items = null where standing_order_id = s.id and on_date = p_date;
    update public.standing_orders set updated_at = now() where id = s.id;
  else
    insert into public.standing_order_days (standing_order_id, on_date, items) values (s.id, p_date, v_list)
    on conflict (standing_order_id, on_date) do update set items = excluded.items;
  end if;
  return core.standing_json((select x from public.standing_orders x where x.id = s.id));
end;
$$;

-- Skip one date (p_skip true) or undo the skip, until the cut-off the evening before.
create or replace function public.b2b_standing_skip(p_id uuid, p_date date, p_skip boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  s public.standing_orders := core.standing_own(p_id);
begin
  if s.status = 'stopped' or p_date is null or not core.standing_comes(s, p_date) then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if now() >= core.b2b_closes_at(p_date) or exists (select 1 from public.standing_order_days where standing_order_id = s.id and on_date = p_date and order_id is not null) then
    raise exception 'CHANGES_CLOSED' using errcode = 'P0001';
  end if;
  insert into public.standing_order_days (standing_order_id, on_date, skipped) values (s.id, p_date, coalesce(p_skip, true))
  on conflict (standing_order_id, on_date) do update set skipped = excluded.skipped;
  delete from public.standing_order_days where standing_order_id = s.id and on_date = p_date and not skipped and items is null and message_sent_at is null and order_id is null and problem is null;
  return core.standing_json((select x from public.standing_orders x where x.id = s.id));
end;
$$;

-- Pause until a date (nothing comes before it; it starts again by itself), or p_until null to start again now.
create or replace function public.b2b_standing_pause(p_id uuid, p_until date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  s public.standing_orders := core.standing_own(p_id);
begin
  if s.status = 'stopped' then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if p_until is not null and (p_until <= core.b2b_open_from(now()) or p_until > core.b2b_open_from(now()) + 366) then
    raise exception 'BAD_DATE' using errcode = 'P0001';
  end if;
  update public.standing_orders set paused_until = p_until, updated_at = now() where id = s.id returning * into s;
  return core.standing_json(s);
end;
$$;

-- Stop: no more orders come. An order already sent to the shop still comes.
create or replace function public.b2b_standing_stop(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  s public.standing_orders := core.standing_own(p_id);
begin
  update public.standing_orders set status = 'stopped', stopped_at = coalesce(stopped_at, now()), updated_at = now() where id = s.id returning * into s;
  return core.standing_json(s);
end;
$$;

-- The caller's standing orders (stopped ones left out), newest first.
create or replace function public.b2b_standing_mine()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'cutoff', to_char((core.b2b_settings()).cutoff, 'HH24:MI'),
    'message_at', to_char((core.b2b_settings()).message_at, 'HH24:MI'),
    'open_from', core.b2b_open_from(now()),
    'standing', coalesce((select jsonb_agg(core.standing_json(s) order by s.created_at desc)
                            from public.standing_orders s where s.user_id = auth.uid() and s.status = 'active'), '[]'::jsonb));
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 7. Standing orders: the evening message, the cut-off and the delivery day (every 5 minutes)
-- ---------------------------------------------------------------------------------------------
-- From the message time until the cut-off: one message per standing order coming tomorrow (not skipped), with
-- the day's amount at this evening's prices. A message the business waits for (its own order): always sent.
create or replace function core.standing_messages(p_now timestamptz)
returns integer language plpgsql security definer set search_path = public as $$
declare
  st public.b2b_settings := core.b2b_settings();
  v_time time := (p_now at time zone 'Asia/Kolkata')::time;
  v_day date := (p_now at time zone 'Asia/Kolkata')::date + 1;
  s public.standing_orders;
  v_lines jsonb;
  v_amount bigint;
  v_n integer := 0;
begin
  if v_time < st.message_at or v_time >= st.cutoff then
    return 0;
  end if;
  for s in
    select x.* from public.standing_orders x
     where x.status = 'active' and core.standing_comes(x, v_day)
       and not exists (select 1 from public.standing_order_days d where d.standing_order_id = x.id and d.on_date = v_day
                         and (d.skipped or d.message_sent_at is not null or d.order_id is not null))
  loop
    v_lines := core.standing_lines(s, v_day);
    v_amount := core.standing_amount(s.store_id, v_lines);
    insert into public.standing_order_days (standing_order_id, on_date, quoted_amount, message_sent_at) values (s.id, v_day, v_amount, p_now)
    on conflict (standing_order_id, on_date) do update set quoted_amount = excluded.quoted_amount, message_sent_at = excluded.message_sent_at;
    perform core.notify_post(jsonb_build_object('type', 'STANDING', 'kind', 'evening', 'record', jsonb_build_object(
      'standing_order_id', s.id, 'user_id', s.user_id, 'day_name', trim(to_char(v_day, 'Day')), 'amount', v_amount,
      'store_name', (select name from public.stores where id = s.store_id), 'items', jsonb_array_length(v_lines),
      'window_from', to_char(s.window_from, 'HH24:MI'), 'window_to', to_char(s.window_to, 'HH24:MI'),
      'cutoff', to_char(st.cutoff, 'HH24:MI'), 'payment', s.payment)));
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

-- At the cut-off: tomorrow's orders from the standing orders (and today's, before their delivery time, should a
-- run have been missed), as B2B orders through today's flow. A shop with stock in RationMart sends what it has
-- (a line it is out of is left out, a short one is cut to its stock); a shop that confirms stock first gets the
-- whole list to confirm. Pay at delivery, or prepaid (online, from now until the delivery day). A day that
-- cannot be made keeps its reason (the standing order page shows it). Answers how many orders were made.
create or replace function core.standing_make(p_now timestamptz)
returns integer language plpgsql security definer set search_path = public as $$
declare
  st public.b2b_settings := core.b2b_settings();
  v_today date := (p_now at time zone 'Asia/Kolkata')::date;
  v_time time := (p_now at time zone 'Asia/Kolkata')::time;
  r record;
  s public.standing_orders;
  v_lines jsonb;
  v_from timestamptz;
  v_to timestamptz;
  v_order uuid;
  v_err text;
  v_n integer := 0;
begin
  for r in
    select x.id, g.day
      from public.standing_orders x
     cross join lateral (select v_today + 1 as day where v_time >= st.cutoff
                         union all select v_today where (v_today::timestamp + x.window_from) at time zone 'Asia/Kolkata' > p_now) g
     where x.status = 'active' and core.standing_comes(x, g.day)
       and not exists (select 1 from public.standing_order_days d where d.standing_order_id = x.id and d.on_date = g.day
                         and (d.skipped or d.order_id is not null or d.made_at is not null))
     order by g.day, x.created_at
  loop
    select * into s from public.standing_orders where id = r.id;
    v_from := (r.day::timestamp + s.window_from) at time zone 'Asia/Kolkata';
    v_to := (r.day::timestamp + s.window_to) at time zone 'Asia/Kolkata';
    v_lines := core.standing_lines(s, r.day);
    -- A shop with stock in RationMart: what it has.
    if (select order_mode from public.stores where id = s.store_id) = 'auto' then
      select coalesce(jsonb_agg(jsonb_build_object('product_id', l->>'product_id', 'quantity', least((l->>'quantity')::int, greatest(i.quantity - i.reserved, 0)))), '[]'::jsonb)
        into v_lines
        from jsonb_array_elements(v_lines) l
        join public.inventory i on i.store_id = s.store_id and i.product_id = (l->>'product_id')::uuid and i.listed
       where i.quantity - i.reserved > 0;
    end if;
    v_order := null;
    v_err := null;
    begin
      if jsonb_array_length(v_lines) = 0 then
        raise exception 'OUT_OF_STOCK' using errcode = 'P0001';
      end if;
      v_order := core.b2b_create_order(s.user_id, s.store_id, s.address_id, v_lines,
                                       (case when s.payment = 'prepaid' then 'upi' else 'cod' end)::public.payment_method,
                                       null, null, false, v_from, v_to, s.id);
    exception when others then
      get stacked diagnostics v_err = message_text;
    end;
    insert into public.standing_order_days (standing_order_id, on_date, order_id, made_at, problem)
    values (s.id, r.day, v_order, p_now, case when v_order is null then left(coalesce(v_err, 'FAILED'), 200) end)
    on conflict (standing_order_id, on_date) do update set order_id = excluded.order_id, made_at = excluded.made_at, problem = excluded.problem;
    if v_order is not null then
      v_n := v_n + 1;
    end if;
  end loop;
  return v_n;
end;
$$;

-- The delivery day (once, before the delivery time): the bill at this day's prices (an order paid online keeps
-- what was paid), and a prepaid order still unpaid becomes pay at the door (cash or UPI), so it still comes.
create or replace function core.standing_day_start(p_now timestamptz)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_today date := (p_now at time zone 'Asia/Kolkata')::date;
  r record;
  v_due bigint;
  v_n integer := 0;
begin
  for r in
    select d.id as day_id, o.id, o.status, o.payment_method
      from public.standing_order_days d join public.orders o on o.id = d.order_id
     where d.on_date = v_today and d.day_start_at is null and o.deliver_to > p_now
       and (d.made_at at time zone 'Asia/Kolkata')::date < v_today
       and o.status in ('placed', 'awaiting_confirmation', 'awaiting_customer', 'pending_payment')
     for update of o
  loop
    -- Nothing paid online yet: the lines at today's prices (lines the shop changed keep the shop's).
    if not exists (select 1 from public.payments p where p.order_id = r.id and public.is_gateway(p.provider) and p.status in ('authorized', 'captured', 'partially_refunded')) then
      update public.order_items oi
         set unit_price = coalesce(i.price_override, p.price), line_total = coalesce(i.price_override, p.price) * oi.quantity
        from public.products p, public.inventory i
       where oi.order_id = r.id and p.id = oi.product_id and i.store_id = (select store_id from public.orders where id = r.id) and i.product_id = oi.product_id
         and oi.change is null and oi.unit_price is distinct from coalesce(i.price_override, p.price);
      perform public.recompute_order_totals(r.id);
    end if;
    -- Prepaid and still unpaid: paid at the door instead.
    if r.status = 'pending_payment' then
      update public.payments set status = 'failed' where order_id = r.id and public.is_gateway(provider) and status = 'created';
      v_due := public.order_amount_due(r.id);
      update public.orders set payment_method = 'cod', status = 'placed', respond_by = null where id = r.id;
      if v_due > 0 then
        insert into public.payments (order_id, provider, method, amount, status) values (r.id, 'cod', 'cod', v_due, 'created');
      end if;
      perform public.append_order_event(r.id, 'placed', 'Not paid online by the delivery day: pay at the door (cash or UPI)', null);
    end if;
    update public.standing_order_days set day_start_at = p_now where id = r.day_id;
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

create or replace function core.run_b2b_jobs(p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_msgs integer;
  v_made integer;
  v_days integer;
begin
  v_days := core.standing_day_start(p_now);
  v_msgs := core.standing_messages(p_now);
  -- A standing order is made whatever the shop's opening hours (it is delivered in the business's hours).
  perform set_config('ration.any_hours', 'on', true);
  v_made := core.standing_make(p_now);
  perform set_config('ration.any_hours', 'off', true);
  return jsonb_build_object('messages', v_msgs, 'made', v_made, 'day_start', v_days);
end;
$$;

create or replace function public.run_b2b_jobs()
returns jsonb language sql security definer set search_path = public as $$
  select core.run_b2b_jobs(now());
$$;

do $$
begin
  if to_regnamespace('cron') is not null then
    perform cron.schedule('ration-b2b-jobs', '*/5 * * * *', 'select public.run_b2b_jobs()');
  end if;
end $$;

-- ---------------------------------------------------------------------------------------------
-- 8. The Console: the settings (Console 1, so Console 2 has them too)
-- ---------------------------------------------------------------------------------------------
create or replace function public.admin_b2b_settings()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return (select jsonb_build_object('message_at', to_char(s.message_at, 'HH24:MI'), 'cutoff', to_char(s.cutoff, 'HH24:MI'),
                                    'lead_minutes', s.lead_minutes, 'days_ahead', s.days_ahead, 'updated_at', s.updated_at,
                                    'updated_by_name', (select p.full_name from public.profiles p where p.id = s.updated_by),
                                    'active', (select count(*) from public.standing_orders where status = 'active'))
            from public.b2b_settings s where s.id);
end;
$$;

-- p: message_at, cutoff ("19:00", "21:00"), lead_minutes, days_ahead. BAD_REQUEST unless the message comes
-- before the cut-off.
create or replace function public.admin_set_b2b_settings(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  s public.b2b_settings := core.b2b_settings();
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if (p ? 'message_at' and not core.b2b_time_ok(p->>'message_at')) or (p ? 'cutoff' and not core.b2b_time_ok(p->>'cutoff'))
     or (p ? 'lead_minutes' and coalesce((p->>'lead_minutes') !~ '^[0-9]+$', true))
     or (p ? 'days_ahead' and coalesce((p->>'days_ahead') !~ '^[0-9]+$', true)) then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  s.message_at := coalesce((p->>'message_at')::time, s.message_at);
  s.cutoff := coalesce((p->>'cutoff')::time, s.cutoff);
  s.lead_minutes := coalesce((p->>'lead_minutes')::int, s.lead_minutes);
  s.days_ahead := coalesce((p->>'days_ahead')::int, s.days_ahead);
  if s.message_at >= s.cutoff or s.lead_minutes not between 0 and 1440 or s.days_ahead not between 1 and 14 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  update public.b2b_settings b
     set message_at = s.message_at, cutoff = s.cutoff, lead_minutes = s.lead_minutes, days_ahead = s.days_ahead, updated_at = now(), updated_by = auth.uid()
   where b.id and (b.message_at, b.cutoff, b.lead_minutes, b.days_ahead) is distinct from (s.message_at, s.cutoff, s.lead_minutes, s.days_ahead);
  return public.admin_b2b_settings();
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 9. "No business delivery here yet": the waitlist without a login with a Business tag
-- ---------------------------------------------------------------------------------------------
alter table public.open_waitlist
  add column for_business boolean not null default false,
  add column business_name text check (business_name is null or char_length(business_name) between 2 and 120),
  add column business_type text check (business_type in ('kirana', 'restaurant', 'tiffin', 'bakery', 'tea_cafe', 'caterer', 'hostel_pg', 'office_pantry', 'other')),
  add constraint open_waitlist_business_only check (for_business or (business_name is null and business_type is null));
-- Each number once per area, and once more on the business list of that area.
alter table public.open_waitlist drop constraint open_waitlist_once_per_area;
alter table public.open_waitlist add constraint open_waitlist_once_per_area unique (phone, area_key, for_business);

-- As 0139, with p_business (the Business section's "Tell me when"): the business name and type (optional), and
-- a place already served means a wholesale shop delivers there (ALREADY_SERVED).
drop function public.waitlist_join_open(text, text, text, double precision, double precision, text, text, text, text, boolean);
create function public.waitlist_join_open(p_name text, p_phone text, p_area text, p_lat double precision, p_lng double precision,
                                          p_pincode text, p_source text, p_device text, p_network text, p_consent boolean,
                                          p_business boolean default false, p_business_name text default null, p_business_type text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_name text := left(regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g'), 80);
  v_digits text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_area text := regexp_replace(btrim(coalesce(p_area, '')), '\s+', ' ', 'g');
  v_pin text := nullif(regexp_replace(coalesce(p_pincode, ''), '\D', '', 'g'), '');
  v_device text := nullif(btrim(coalesce(p_device, '')), '');
  v_network text := nullif(btrim(coalesce(p_network, '')), '');
  v_business boolean := coalesce(p_business, false);
  v_bname text := case when coalesce(p_business, false) then nullif(left(regexp_replace(btrim(coalesce(p_business_name, '')), '\s+', ' ', 'g'), 120), '') end;
  v_btype text := case when coalesce(p_business, false) then nullif(btrim(coalesce(p_business_type, '')), '') end;
  v_phone text;
  v_hash text;
  v_settings public.waitlist_settings;
  v_since timestamptz := (date_trunc('day', now() at time zone 'Asia/Kolkata')) at time zone 'Asia/Kolkata';
  v_lat double precision := p_lat;
  v_lng double precision := p_lng;
begin
  if p_source is null or p_source not in ('web', 'app') or v_device is null or char_length(v_device) not between 8 and 128
     or (v_network is not null and char_length(v_network) not between 8 and 128) then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if not coalesce(p_consent, false) then
    raise exception 'CONSENT_REQUIRED' using errcode = 'P0001';
  end if;
  if v_name = '' then
    raise exception 'NAME_REQUIRED' using errcode = 'P0001';
  end if;
  -- 10 digits, or with 91 or 0 in front; the first of the 10 from 6 to 9 (real Indian mobiles).
  if length(v_digits) = 12 and left(v_digits, 2) = '91' then
    v_digits := substr(v_digits, 3);
  elsif length(v_digits) = 11 and left(v_digits, 1) = '0' then
    v_digits := substr(v_digits, 2);
  end if;
  if v_digits !~ '^[6-9][0-9]{9}$' then
    raise exception 'INVALID_PHONE' using errcode = 'P0001';
  end if;
  v_phone := '91' || v_digits;
  if v_area = '' or char_length(v_area) > 60 then
    raise exception 'AREA_REQUIRED' using errcode = 'P0001';
  end if;
  if v_bname is not null and char_length(v_bname) < 2 then
    v_bname := null;
  end if;
  if v_btype is not null and v_btype not in ('kirana', 'restaurant', 'tiffin', 'bakery', 'tea_cafe', 'caterer', 'hostel_pg', 'office_pantry', 'other') then
    v_btype := null;
  end if;
  if v_lat is null or v_lng is null or v_lat not between -90 and 90 or v_lng not between -180 and 180 then
    v_lat := null;
    v_lng := null;
  end if;
  if v_pin is not null and v_pin !~ '^[1-9][0-9]{5}$' then
    v_pin := null;
  end if;
  -- A chosen place already served needs no list: by a store (the household list, never while Opening soon is
  -- on), or by a wholesale shop (the business list).
  if v_lat is not null and not v_business and ((public.find_serving_location('dark_store', v_lat, v_lng)).id is not null
                                               or (public.find_serving_location('godown', v_lat, v_lng)).id is not null) then
    raise exception 'ALREADY_SERVED' using errcode = 'P0001';
  end if;
  if v_lat is not null and v_business and public.b2b_delivers_here(v_lat, v_lng) then
    raise exception 'ALREADY_SERVED' using errcode = 'P0001';
  end if;

  -- One at a time per phone or computer and per address, so two quick tries cannot both slip under.
  perform pg_advisory_xact_lock(hashtextextended('open_waitlist:device:' || v_device, 0));
  if v_network is not null then
    perform pg_advisory_xact_lock(hashtextextended('open_waitlist:network:' || v_network, 0));
  end if;
  select * into v_settings from public.waitlist_settings where id;
  v_hash := core.phone_one_way(v_phone);
  -- A number tried before today from here does not count twice.
  if (select count(distinct t.phone_hash) from public.open_waitlist_tries t
       where t.device = v_device and t.at >= v_since and t.outcome <> 'limited' and t.phone_hash <> v_hash) >= coalesce(v_settings.per_device_day, 4)
     or (v_network is not null and (select count(distinct t.phone_hash) from public.open_waitlist_tries t
       where t.network = v_network and t.at >= v_since and t.outcome <> 'limited' and t.phone_hash <> v_hash) >= coalesce(v_settings.per_network_day, 20)) then
    insert into public.open_waitlist_tries (device, network, phone_hash, outcome) values (v_device, v_network, v_hash, 'limited');
    -- Raised after the insert would undo it; the refusal is answered instead (the function says DAILY_LIMIT).
    return jsonb_build_object('status', 'limited');
  end if;

  if exists (select 1 from public.open_waitlist w where w.phone = v_phone and w.area_key = core.open_waitlist_area_key(v_area) and w.for_business = v_business) then
    insert into public.open_waitlist_tries (device, network, phone_hash, outcome) values (v_device, v_network, v_hash, 'already');
    return jsonb_build_object('status', 'already');
  end if;
  insert into public.open_waitlist (name, phone, area, lat, lng, pincode, source, for_business, business_name, business_type)
  values (v_name, v_phone, v_area, v_lat, v_lng, v_pin, p_source, v_business, v_bname, v_btype);
  insert into public.open_waitlist_tries (device, network, phone_hash, outcome) values (v_device, v_network, v_hash, 'joined');
  return jsonb_build_object('status', 'joined');
end;
$$;
revoke execute on function public.waitlist_join_open(text, text, text, double precision, double precision, text, text, text, text, boolean, boolean, text, text) from public, anon, authenticated;
grant execute on function public.waitlist_join_open(text, text, text, double precision, double precision, text, text, text, text, boolean, boolean, text, text) to service_role;

-- As 0139, with the Business tag: each area once per list (household, business), and every sign-up with its tag,
-- business name and type (the download's two new columns).
create or replace function public.admin_open_waitlist()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_since timestamptz := (date_trunc('day', now() at time zone 'Asia/Kolkata')) at time zone 'Asia/Kolkata';
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'per_device_day', (select per_device_day from public.waitlist_settings where id),
    'per_network_day', (select per_network_day from public.waitlist_settings where id),
    'months', (select area_waitlist_months from public.catalog_settings),
    'areas', coalesce((
      select jsonb_agg(jsonb_build_object('area', a.area, 'business', a.business, 'total', a.total, 'waiting', a.waiting, 'queued', a.queued, 'sent', a.sent,
                                          'planned', a.planned, 'last_at', a.last_at) order by a.total desc, lower(a.area), a.business)
        from (
          select coalesce(min(w.area), min(p.area)) as area,
                 coalesce(w.for_business, false) as business,
                 count(w.id) as total,
                 count(w.id) filter (where w.open_message is null) as waiting,
                 count(w.id) filter (where w.open_message = 'queued') as queued,
                 count(w.id) filter (where w.open_message = 'sent') as sent,
                 bool_or(p.area is not null) as planned,
                 max(w.created_at) as last_at
            from public.open_waitlist w
            full join (select distinct on (core.open_waitlist_area_key(x)) x as area, core.open_waitlist_area_key(x) as area_key
                         from public.opening_soon_settings s, unnest(s.planned_areas) x where s.id) p on p.area_key = w.area_key and not w.for_business
           group by coalesce(w.area_key, p.area_key), coalesce(w.for_business, false)) a), '[]'::jsonb),
    'signups', coalesce((
      select jsonb_agg(jsonb_build_object('id', w.id, 'name', w.name, 'phone', w.phone, 'area', w.area, 'pincode', w.pincode, 'lat', w.lat, 'lng', w.lng,
                                          'source', w.source, 'created_at', w.created_at, 'open_message', w.open_message,
                                          'open_queued_at', w.open_queued_at, 'open_sent_at', w.open_sent_at,
                                          'business', w.for_business, 'business_name', w.business_name, 'business_type', w.business_type) order by w.created_at desc)
        from public.open_waitlist w), '[]'::jsonb),
    'today', jsonb_build_object(
      'joined', (select count(*) from public.open_waitlist_tries t where t.at >= v_since and t.outcome = 'joined'),
      'already', (select count(*) from public.open_waitlist_tries t where t.at >= v_since and t.outcome = 'already'),
      'limited', (select count(*) from public.open_waitlist_tries t where t.at >= v_since and t.outcome = 'limited')),
    'log', coalesce((
      select jsonb_agg(jsonb_build_object('at', l.at, 'action', l.action, 'area', l.area, 'phone_end', l.phone_end, 'count', l.count,
                                          'admin_name', (select p.full_name from public.profiles p where p.id = l.admin_id)) order by l.at desc)
        from (select * from public.open_waitlist_log order by at desc limit 20) l), '[]'::jsonb));
end;
$$;

-- As 0139, for one list of the area: the household list ("We're now open") or, with p_business, the business
-- list ("Business delivery is open"). Never automatic: an admin presses it. Answers how many were queued.
drop function public.admin_open_waitlist_queue(text);
create function public.admin_open_waitlist_queue(p_area text, p_business boolean default false)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_key text := core.open_waitlist_area_key(p_area);
  n integer;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if v_key = '' then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  update public.open_waitlist set open_message = 'queued', open_queued_at = now(), open_queued_by = auth.uid()
   where area_key = v_key and open_message is null and for_business = coalesce(p_business, false);
  get diagnostics n = row_count;
  if n > 0 then
    insert into public.open_waitlist_log (admin_id, action, area, count)
    values (auth.uid(), 'queued', (select min(area) from public.open_waitlist where area_key = v_key) || case when coalesce(p_business, false) then ' (Business)' else '' end, n);
  end if;
  return n;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 10. Who may call what
-- ---------------------------------------------------------------------------------------------
do $$
declare
  f record;
begin
  -- core: only through the functions above.
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'core' and (p.proname like 'b2b%' or p.proname like 'standing%' or p.proname = 'run_b2b_jobs') loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
  end loop;
end $$;
revoke execute on function public.b2b_place_order(uuid, uuid, uuid, jsonb, public.payment_method, text, bigint, text, boolean, timestamptz) from public, anon, authenticated;
grant execute on function public.b2b_place_order(uuid, uuid, uuid, jsonb, public.payment_method, text, bigint, text, boolean, timestamptz) to service_role;
-- Logged-in callers (each function checks who is calling).
revoke execute on function public.save_business_details(jsonb), public.b2b_delivery_times(uuid), public.order_again(uuid),
  public.b2b_standing_save(uuid, jsonb), public.b2b_standing_change_day(uuid, date, jsonb, boolean), public.b2b_standing_skip(uuid, date, boolean),
  public.b2b_standing_pause(uuid, date), public.b2b_standing_stop(uuid), public.b2b_standing_mine(),
  public.admin_b2b_settings(), public.admin_set_b2b_settings(jsonb), public.admin_open_waitlist_queue(text, boolean) from public, anon;
grant execute on function public.save_business_details(jsonb), public.b2b_delivery_times(uuid), public.order_again(uuid),
  public.b2b_standing_save(uuid, jsonb), public.b2b_standing_change_day(uuid, date, jsonb, boolean), public.b2b_standing_skip(uuid, date, boolean),
  public.b2b_standing_pause(uuid, date), public.b2b_standing_stop(uuid), public.b2b_standing_mine(),
  public.admin_b2b_settings(), public.admin_set_b2b_settings(jsonb), public.admin_open_waitlist_queue(text, boolean) to authenticated;
grant execute on function public.admin_open_waitlist_queue(text, boolean) to service_role;
-- "No business delivery here yet" before the login (no-login.sql lists it): only yes or no for a point.
revoke execute on function public.b2b_delivers_here(double precision, double precision) from public;
grant execute on function public.b2b_delivers_here(double precision, double precision) to anon, authenticated, service_role;
-- Buy again per section (customer_buy_again keeps its grants from 0083).
revoke execute on function public.b2b_buy_again(integer) from public, anon;
grant execute on function public.b2b_buy_again(integer) to authenticated, service_role;
revoke execute on function core.buy_again_in(boolean, integer) from public, anon, authenticated;
-- The timed job: the service key only.
revoke execute on function public.run_b2b_jobs() from public, anon, authenticated;
grant execute on function public.run_b2b_jobs() to service_role;
