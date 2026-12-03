-- 0141: Console > Pricing and margins, the delivery-fee model, carry bags by choice and true profit per
-- order (build "pricing"; the owner's review points 3 and 14, decided 2-3 Dec 2026).
--
-- 1. One store of the values that shape the margin (pricing_keys: what each value is; pricing_values:
--    its city-wide value and any per-store override), each marked "to review" until the owner's price
--    review. Starting values (owner's decision, to review):
--      10-minute  minimum order ₹99; small cart fee ₹20 below ₹149; delivery ₹30 below ₹349, free from ₹349.
--      2-day      minimum order ₹499; delivery free on every order; in a slot where a van already passes
--                 nearby (a planned stop within 1 km in that slot: a setting) the minimum is ₹299.
--      B2B        our own deliveries: minimum ₹1,500, delivery free; a shop that delivers itself keeps its
--                 own minimum and fee (the shop's settings, as today).
--      Morning    stop cost ₹20, small margin 25% of the stop cost, free from 30 deliveries, the
--                 break-even override (values only here; the morning-deliveries build uses them).
--      Shared     carry bags ₹5 and the bags' own cost (₹0 until the owner sets it); rider pay per drop,
--                 per km and the minimum, read from and written to rider_pay_rates: the very values of
--                 Riders > Delivery rules (one source, never a copy).
--    Every change is logged in the settings log (admin_settings_log, setting 'pricing_margins').
--    These replace the per-store min order, delivery fee and free-delivery limit of dark stores,
--    godowns and our own B2B deliveries, and the fixed ₹20 small-order fee and ₹5 handling fee.
-- 2. The server stays the source of truth: place_order, b2b_place_order and recompute_order_totals
--    work the fees out from these values. Old app versions keep working: the stores they are shown
--    (serving_store, serving_locations, b2b_retailers) carry the same three legacy numbers worked out
--    from the values (min_order_amount = where the small cart fee stops), and an order without the bag
--    choice (old apps) gets carry bags, so the old ₹5 handling fee and the new ₹5 bags add up the
--    same. A total that still differs is refused with PRICE_CHANGED and the new total, as before.
-- 3. Carry bags by choice: the automatic ₹5 handling fee goes; checkout offers carry bags (₹5, ticked
--    by default); orders keep the choice (carry_bags), the bag charge (bag_fee) and the small cart fee
--    (small_order_fee) beside handling_fee, which stays the sum of the fees other than delivery so every
--    total, refund and report keeps adding up (an order from before keeps its handling fee). The bill
--    (order_bill) and the CA's sales register show the small cart fee and the bags apart. The bags'
--    cost is kept per order for admins only (order_bag_costs).
-- 4. True profit per order (core.order_true_profit): sale (items, delivery fee and small cart fee) plus
--    the carry-bag charge, minus item costs, delivery cost, discounts and the bags' cost. The tip goes
--    to the rider in full and the payment fee is left out for now (decided). Delivery cost: the rider's
--    drop pay to its own order; the km pay of a shared trip (a 2-day route) split by each order's
--    share of the distance; any top-up to the rider's minimum to its own order. A 10-minute order's km
--    pay is already its own distance (its rider tab line), which is the same split. On the Console
--    order page (admin_order_profit, admins only), per order in Reports > Margin
--    (report_admin_margin_report_core 'orders', lowest profit first) and so in Console 2's real figures.
-- 5. Van nearby: pricing_fee_rules tells a customer which 2-day slots have the lower minimum for their
--    address (only the slot times, never whose order it is).
--
-- Fixed values the team sets in the Console (allowed automation, CLAUDE.md); no AI here. "Use this
-- value" from the What-if page calls admin_set_pricing_value with p_source 'what_if' after the
-- Console's confirmation box.
--
-- New: pricing_keys, pricing_values, order_bag_costs; core.pricing_value, core.pricing_value_text,
-- core.store_section, core.fee_rules, core.van_slots, core.pricing_values_log (trigger),
-- core.order_bag_cost_sync (trigger), core.order_true_profit; pricing_fee_rules, admin_pricing_margins,
-- admin_set_pricing_value, admin_clear_pricing_override, admin_mark_pricing_reviewed, admin_order_profit.
-- Altered: orders (small_order_fee, bag_fee, carry_bags).
-- Replaced (latest definitions in brackets): place_order (0116; dropped and made again with
-- p_carry_bags), b2b_place_order (0051), recompute_order_totals (0015), order_bill (0093),
-- books_sales_register (0075), report_admin_margin_report_core (0094), serving_store (0002),
-- serving_locations (0013), b2b_retailers (0099).
-- As in 0062, nothing here runs through PUBLIC; each function is granted to who needs it.

-- ---------------------------------------------------------------------------------------------
-- 1. The values
-- ---------------------------------------------------------------------------------------------
create table public.pricing_keys (
  key text primary key check (key ~ '^[a-z0-9_]+\.[a-z0-9_]+$'),
  section text not null check (section in ('ten_min', 'two_day', 'b2b', 'morning', 'shared')),
  sort integer not null,
  label text not null,
  hint text,
  unit text not null check (unit in ('paise', 'pct', 'm', 'count')),
  min_value numeric not null default 0,
  max_value numeric not null,
  default_value numeric,                -- the decided starting value (null: not set)
  nullable boolean not null default false,
  store_override boolean not null default true,
  -- Where the value lives: here, or rider_pay_rates (the column), the same values as Riders > Delivery rules.
  source text not null default 'pricing_values' check (source in ('pricing_values', 'rider_pay_rates')),
  source_column text,
  check ((source = 'rider_pay_rates') = (source_column is not null)),
  check (source = 'pricing_values' or not store_override)
);
alter table public.pricing_keys enable row level security;
create policy "pricing_keys admin read" on public.pricing_keys for select using (public.is_admin());
revoke all on table public.pricing_keys from public, anon, authenticated;
grant select on table public.pricing_keys to service_role;

insert into public.pricing_keys (key, section, sort, label, hint, unit, max_value, default_value, nullable, store_override, source, source_column) values
  ('ten_min.min_order',          'ten_min', 10, 'Minimum order', 'Orders below it cannot be placed.', 'paise', 10000000, 9900, false, true, 'pricing_values', null),
  ('ten_min.small_cart_fee',     'ten_min', 20, 'Small cart fee', null, 'paise', 100000, 2000, false, true, 'pricing_values', null),
  ('ten_min.small_cart_below',   'ten_min', 30, 'Small cart fee below', 'Carts below this pay the small cart fee.', 'paise', 10000000, 14900, false, true, 'pricing_values', null),
  ('ten_min.delivery_fee',       'ten_min', 40, 'Delivery fee', null, 'paise', 100000, 3000, false, true, 'pricing_values', null),
  ('ten_min.free_delivery_from', 'ten_min', 50, 'Free delivery from', 'Carts of this or more get free delivery (0: always free).', 'paise', 10000000, 34900, false, true, 'pricing_values', null),
  ('two_day.min_order',          'two_day', 10, 'Minimum order', 'Orders below it cannot be placed.', 'paise', 10000000, 49900, false, true, 'pricing_values', null),
  ('two_day.small_cart_fee',     'two_day', 12, 'Small cart fee', '0: none (decided: none for 2-day).', 'paise', 100000, 0, false, true, 'pricing_values', null),
  ('two_day.small_cart_below',   'two_day', 14, 'Small cart fee below', null, 'paise', 10000000, 0, false, true, 'pricing_values', null),
  ('two_day.delivery_fee',       'two_day', 20, 'Delivery fee', '0: free on every order.', 'paise', 100000, 0, false, true, 'pricing_values', null),
  ('two_day.free_delivery_from', 'two_day', 30, 'Free delivery from', '0: always free.', 'paise', 10000000, 0, false, true, 'pricing_values', null),
  ('two_day.van_min_order',      'two_day', 40, 'Minimum when a van already passes nearby', 'In a slot with a planned stop near the address.', 'paise', 10000000, 29900, false, true, 'pricing_values', null),
  ('two_day.van_nearby_m',       'two_day', 50, 'Nearby means a planned stop within', 'In metres, in the same slot.', 'm', 20000, 1000, false, true, 'pricing_values', null),
  ('b2b.min_order',              'b2b',     10, 'Minimum order (our own deliveries)', 'A shop that delivers itself keeps its own minimum and fee.', 'paise', 100000000, 150000, false, true, 'pricing_values', null),
  ('b2b.delivery_fee',           'b2b',     20, 'Delivery fee (our own deliveries)', '0: free on every order.', 'paise', 1000000, 0, false, true, 'pricing_values', null),
  ('b2b.free_delivery_from',     'b2b',     30, 'Free delivery from (our own deliveries)', '0: always free.', 'paise', 100000000, 0, false, true, 'pricing_values', null),
  ('morning.stop_cost',          'morning', 10, 'Stop cost (estimate)', 'Rider drop pay, a share of the route and the bag.', 'paise', 100000, 2000, false, true, 'pricing_values', null),
  ('morning.margin_pct',         'morning', 20, 'Small margin', 'A share of the stop cost.', 'pct', 500, 25, false, true, 'pricing_values', null),
  ('morning.free_from_deliveries', 'morning', 30, 'Free delivery from (deliveries in a booking)', null, 'count', 60, 30, false, true, 'pricing_values', null),
  ('morning.break_even_override', 'morning', 40, 'Break-even override', 'Empty: worked out from real costs.', 'paise', 1000000, null, true, true, 'pricing_values', null),
  ('shared.bag_fee',             'shared',  10, 'Carry bags (price per order)', 'Offered at checkout, ticked by default.', 'paise', 10000, 500, false, true, 'pricing_values', null),
  ('shared.bag_cost',            'shared',  20, 'Carry bags (our cost per order)', 'Used in true profit.', 'paise', 10000, 0, false, true, 'pricing_values', null),
  ('shared.rider_own_per_drop',  'shared',  30, 'Rider pay per drop (own bike)', 'The same value as Riders > Delivery rules.', 'paise', 100000, null, false, false, 'rider_pay_rates', 'own_per_drop'),
  ('shared.rider_own_per_km',    'shared',  40, 'Rider pay per km (own bike)', 'The same value as Riders > Delivery rules.', 'paise', 100000, null, false, false, 'rider_pay_rates', 'own_per_km'),
  ('shared.rider_own_minimum',   'shared',  50, 'Rider pay at least (own bike)', 'The same value as Riders > Delivery rules.', 'paise', 100000, null, false, false, 'rider_pay_rates', 'own_minimum'),
  ('shared.rider_company_per_drop', 'shared', 60, 'Rider pay per drop (our bike)', 'The same value as Riders > Delivery rules.', 'paise', 100000, null, false, false, 'rider_pay_rates', 'company_per_drop'),
  ('shared.rider_company_per_km', 'shared', 70, 'Rider pay per km (our bike)', 'The same value as Riders > Delivery rules.', 'paise', 100000, null, false, false, 'rider_pay_rates', 'company_per_km'),
  ('shared.rider_company_minimum', 'shared', 80, 'Rider pay at least (our bike)', 'The same value as Riders > Delivery rules.', 'paise', 100000, null, false, false, 'rider_pay_rates', 'company_minimum');

-- A value: city-wide (store_id null) or one store's override. A rider-pay key keeps only its "to
-- review" mark here (value null): its value is rider_pay_rates'.
create table public.pricing_values (
  id bigint generated always as identity primary key,
  key text not null references public.pricing_keys (key) on delete cascade,
  store_id uuid references public.stores (id) on delete cascade,
  value numeric,
  to_review boolean not null default true,
  -- Where the last change came from: the Console, the What-if page's "Use this value", or a migration.
  source text not null default 'console' check (source in ('migration', 'console', 'what_if')),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);
create unique index pricing_values_city_idx on public.pricing_values (key) where store_id is null;
create unique index pricing_values_store_idx on public.pricing_values (key, store_id) where store_id is not null;
alter table public.pricing_values enable row level security;
create policy "pricing_values admin read" on public.pricing_values for select using (public.is_admin());
revoke all on table public.pricing_values from public, anon, authenticated;
grant select on table public.pricing_values to service_role;

insert into public.pricing_values (key, store_id, value, to_review, source)
select k.key, null, k.default_value, true, 'migration' from public.pricing_keys k;

-- A value as words for the log and the Console: "₹30", "25%", "1000 m", "30", "not set".
create or replace function core.pricing_value_text(p_unit text, p_value numeric)
returns text language sql immutable as $$
  select case when p_value is null then 'not set'
              when p_unit = 'paise' and p_value % 100 = 0 then '₹' || to_char(p_value / 100, 'FM999999990')
              when p_unit = 'paise' then '₹' || to_char(p_value / 100.0, 'FM999999990.00')
              when p_unit = 'pct' then rtrim(to_char(p_value, 'FM99990.99'), '.') || '%'
              when p_unit = 'm' then to_char(p_value, 'FM9999990') || ' m'
              else to_char(p_value, 'FM9999990') end;
$$;

-- Every change to a value, in the settings log under the person (no login: "System"), named so the
-- Console reads it: "10-minute · Delivery fee (RC01)", value and "to review" before and after.
create or replace function core.pricing_values_log()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  r public.pricing_values;
  k public.pricing_keys%rowtype;
  v_name text;
  v_admin uuid;
  v_before jsonb;
  v_after jsonb;
begin
  if tg_op = 'DELETE' then r := old; else r := new; end if;
  if tg_op = 'UPDATE' and (old.value is not distinct from new.value) and old.to_review = new.to_review then
    return null;
  end if;
  select * into k from public.pricing_keys where key = r.key;
  v_name := (case k.section when 'ten_min' then '10-minute' when 'two_day' then '2-day' when 'b2b' then 'B2B'
                            when 'morning' then 'Morning deliveries' else 'Shared' end)
            || ' · ' || k.label || ' · '
            || coalesce((select s.name || ' (' || s.code || ')' from public.stores s where s.id = r.store_id), 'city-wide');
  if tg_op <> 'INSERT' then
    v_before := jsonb_build_object('value_name', v_name)
      || case when k.source = 'pricing_values' then jsonb_build_object('value', core.pricing_value_text(k.unit, old.value)) else '{}'::jsonb end
      || jsonb_build_object('to_review', old.to_review);
  end if;
  if tg_op <> 'DELETE' then
    v_after := jsonb_build_object('value_name', v_name)
      || case when k.source = 'pricing_values' then jsonb_build_object('value', core.pricing_value_text(k.unit, new.value)) else '{}'::jsonb end
      || jsonb_build_object('to_review', new.to_review)
      || case when new.source = 'what_if' then jsonb_build_object('from', 'What-if page') else '{}'::jsonb end;
  end if;
  select p.id into v_admin from public.profiles p where p.id = auth.uid();
  insert into public.admin_settings_log (setting, admin_id, before, after) values ('pricing_margins', v_admin, v_before, v_after);
  return null;
end;
$$;
create trigger log_setting_change after insert or update or delete on public.pricing_values
  for each row execute function core.pricing_values_log();

-- The section a store's values come from.
create or replace function core.store_section(p_kind text)
returns text language sql immutable as $$
  select case p_kind when 'dark_store' then 'ten_min' when 'godown' then 'two_day' when 'retailer' then 'b2b' end;
$$;

-- A value in force for a store (its override, else city-wide, else the decided starting value);
-- rider pay from rider_pay_rates.
create or replace function core.pricing_value(p_key text, p_store_id uuid default null)
returns numeric language plpgsql stable security definer set search_path = public as $$
declare
  k public.pricing_keys%rowtype;
  v numeric;
  found_row boolean := false;
begin
  select * into k from public.pricing_keys where key = p_key;
  if not found then
    raise exception 'UNKNOWN_VALUE:%', p_key using errcode = 'P0001';
  end if;
  if k.source = 'rider_pay_rates' then
    return (select (to_jsonb(r)->>k.source_column)::numeric from public.rider_pay_rates r where r.id);
  end if;
  if p_store_id is not null and k.store_override then
    select value, true into v, found_row from public.pricing_values where key = p_key and store_id = p_store_id;
    if found_row then
      return v;
    end if;
  end if;
  select value, true into v, found_row from public.pricing_values where key = p_key and store_id is null;
  return case when found_row then v else k.default_value end;
end;
$$;

-- The fees and minimum for a store, as checkout uses them (place_order, the apps). A shop that
-- delivers itself keeps its own minimum and fee; B2B has no small cart fee or bags.
create or replace function core.fee_rules(p_store_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  s public.stores%rowtype;
  v_sec text;
  v jsonb;
begin
  select * into s from public.stores where id = p_store_id;
  if not found then
    return null;
  end if;
  v_sec := core.store_section(s.kind);
  if s.kind = 'retailer' and s.delivery_mode = 'self' then
    v := jsonb_build_object('min_order', s.min_order_amount, 'small_cart_fee', 0, 'small_cart_below', 0,
                            'delivery_fee', s.delivery_fee, 'free_delivery_from', s.free_delivery_above, 'bag_fee', 0,
                            'van_min_order', null, 'van_nearby_m', null, 'self_delivery', true);
  elsif s.kind = 'retailer' then
    v := jsonb_build_object('min_order', core.pricing_value('b2b.min_order', s.id), 'small_cart_fee', 0, 'small_cart_below', 0,
                            'delivery_fee', core.pricing_value('b2b.delivery_fee', s.id), 'free_delivery_from', core.pricing_value('b2b.free_delivery_from', s.id),
                            'bag_fee', 0, 'van_min_order', null, 'van_nearby_m', null, 'self_delivery', false);
  elsif s.kind = 'godown' then
    v := jsonb_build_object('min_order', core.pricing_value('two_day.min_order', s.id), 'small_cart_fee', core.pricing_value('two_day.small_cart_fee', s.id),
                            'small_cart_below', core.pricing_value('two_day.small_cart_below', s.id),
                            'delivery_fee', core.pricing_value('two_day.delivery_fee', s.id), 'free_delivery_from', core.pricing_value('two_day.free_delivery_from', s.id),
                            'bag_fee', core.pricing_value('shared.bag_fee', s.id),
                            'van_min_order', core.pricing_value('two_day.van_min_order', s.id), 'van_nearby_m', core.pricing_value('two_day.van_nearby_m', s.id),
                            'self_delivery', false);
  else
    v := jsonb_build_object('min_order', core.pricing_value('ten_min.min_order', s.id), 'small_cart_fee', core.pricing_value('ten_min.small_cart_fee', s.id),
                            'small_cart_below', core.pricing_value('ten_min.small_cart_below', s.id),
                            'delivery_fee', core.pricing_value('ten_min.delivery_fee', s.id), 'free_delivery_from', core.pricing_value('ten_min.free_delivery_from', s.id),
                            'bag_fee', core.pricing_value('shared.bag_fee', s.id), 'van_min_order', null, 'van_nearby_m', null, 'self_delivery', false);
  end if;
  -- What app versions from before this read (stores' min_order_amount, delivery_fee,
  -- free_delivery_above): a B2C minimum there was where the ₹20 small-order fee stopped.
  return v || jsonb_build_object(
    'store_id', s.id, 'section', v_sec,
    'legacy_min_order_amount', case when v_sec = 'b2b' then (v->>'min_order')::bigint
                                    when (v->>'small_cart_fee')::bigint > 0 then (v->>'small_cart_below')::bigint else 0 end,
    'legacy_delivery_fee', (v->>'delivery_fee')::bigint,
    'legacy_free_delivery_above', (v->>'free_delivery_from')::bigint);
end;
$$;

-- The 2-day slots (from now) of a godown with a planned stop within the "nearby" distance of a
-- point: orders booked in that slot and still to deliver.
create or replace function core.van_slots(p_store_id uuid, p_lat double precision, p_lng double precision)
returns timestamptz[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(distinct o.slot_start order by o.slot_start), '{}')
    from public.orders o
   where p_lat is not null and p_lng is not null
     and o.store_id = p_store_id and o.slot_start is not null and o.slot_start > now()
     and o.status = any (core.two_day_open_statuses())
     and core.order_lat(o) is not null
     and extensions.st_dwithin(extensions.st_point(core.order_lng(o), core.order_lat(o))::extensions.geography,
                               extensions.st_point(p_lng, p_lat)::extensions.geography,
                               coalesce(core.pricing_value('two_day.van_nearby_m', p_store_id), 0)::double precision);
$$;

-- A store's own old fee columns (min_order_amount: where the ₹20 small-order fee stopped,
-- delivery_fee, free_delivery_above) as its overrides, with no minimum order: the fees as they were
-- before this migration. Not run here (the decided city-wide values replace them); kept for a
-- one-time step should the owner want a store to keep its old fees, and for the database tests
-- written before Pricing and margins. Retailers are left alone (a shop delivering itself keeps its own).
create or replace function core.pricing_keep_store_fees(p_store_id uuid)
returns void language sql security definer set search_path = public as $$
  insert into public.pricing_values (key, store_id, value, to_review, source)
  select core.store_section(s.kind) || '.' || f.k, s.id,
         case f.k when 'min_order' then 0 when 'small_cart_fee' then 2000 when 'small_cart_below' then s.min_order_amount
                  when 'delivery_fee' then s.delivery_fee else s.free_delivery_above end, false, 'console'
    from public.stores s cross join (values ('min_order'), ('small_cart_fee'), ('small_cart_below'), ('delivery_fee'), ('free_delivery_from')) f(k)
   where s.id = p_store_id and s.kind in ('dark_store', 'godown')
  on conflict (key, store_id) where store_id is not null do update set value = excluded.value, to_review = false;
$$;
revoke execute on function core.pricing_keep_store_fees(uuid) from public, anon, authenticated, service_role;

revoke execute on function core.pricing_value_text(text, numeric), core.pricing_values_log(), core.store_section(text),
  core.pricing_value(text, uuid), core.fee_rules(uuid), core.van_slots(uuid, double precision, double precision)
  from public, anon, authenticated, service_role;

-- For customers (no login needed: these are public prices, like the stores themselves): each
-- store's fees and minimum. With one of the caller's own addresses, a godown's answer adds the
-- slots where the lower "van nearby" minimum applies (slot times only).
create or replace function public.pricing_fee_rules(p_store_ids uuid[], p_address_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  a public.addresses%rowtype;
begin
  if p_store_ids is null or cardinality(p_store_ids) > 50 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if p_address_id is not null and auth.uid() is not null then
    select * into a from public.addresses where id = p_address_id and user_id = auth.uid();
  end if;
  return coalesce((
    select jsonb_agg(r.rules || jsonb_build_object(
             'van_slots', case when r.rules->>'section' = 'two_day' and a.id is not null
                               then to_jsonb(core.van_slots(r.id, a.lat, a.lng)) else '[]'::jsonb end) order by r.ord)
      from (select x.id, x.ord, core.fee_rules(x.id) as rules
              from unnest(p_store_ids) with ordinality x(id, ord)) r
     where r.rules is not null), '[]'::jsonb);
end;
$$;
revoke execute on function public.pricing_fee_rules(uuid[], uuid) from public;
grant execute on function public.pricing_fee_rules(uuid[], uuid) to anon, authenticated, service_role;

-- The stores the apps are shown carry the legacy numbers from the values (see the top).
create or replace function public.serving_store(lat double precision, lng double precision)
returns table (
  id uuid, name text, code text, is_open boolean, promised_minutes integer,
  min_order_amount bigint, delivery_fee bigint, free_delivery_above bigint,
  opens_at time, closes_at time, distance_m double precision
)
language sql stable
as $$
  select s.id, s.name, s.code, s.is_open, s.promised_minutes,
         (f.r->>'legacy_min_order_amount')::bigint, (f.r->>'legacy_delivery_fee')::bigint, (f.r->>'legacy_free_delivery_above')::bigint,
         s.opens_at, s.closes_at,
         extensions.st_distance(s.location, extensions.st_point(serving_store.lng, serving_store.lat)::extensions.geography) as distance_m
  from public.find_serving_store(serving_store.lat, serving_store.lng) s
  cross join lateral (select public.pricing_fee_rules(array[s.id])->0 as r) f
  where s.id is not null;
$$;

create or replace function public.serving_locations(p_lat double precision, p_lng double precision)
returns table (
  channel text, id uuid, name text, code text, kind text, is_open boolean, promised_minutes integer,
  min_order_amount bigint, delivery_fee bigint, free_delivery_above bigint,
  opens_at time, closes_at time, distance_m double precision
)
language sql stable
as $$
  select public.channel_of(s.kind), s.id, s.name, s.code, s.kind, s.is_open, s.promised_minutes,
         (f.r->>'legacy_min_order_amount')::bigint, (f.r->>'legacy_delivery_fee')::bigint, (f.r->>'legacy_free_delivery_above')::bigint,
         s.opens_at, s.closes_at,
         extensions.st_distance(s.location, extensions.st_point(p_lng, p_lat)::extensions.geography)
    from unnest(array['dark_store', 'godown']) k
    cross join lateral public.find_serving_location(k, p_lat, p_lng) s
    cross join lateral (select public.pricing_fee_rules(array[s.id])->0 as r) f
   where s.id is not null;
$$;

create or replace function public.b2b_retailers(p_lat double precision, p_lng double precision)
returns table (id uuid, name text, code text, address text, is_open boolean, delivery_mode text, order_mode text, min_order_amount bigint, delivery_fee bigint, free_delivery_above bigint, confirm_minutes integer, distance_m double precision)
language sql stable as $$
  select s.id, s.name, s.code, s.address, public.store_state(s.is_open, s.closed_by, s.opens_at, s.closes_at) = 'open' and public.ordering_open(),
         s.delivery_mode, s.order_mode,
         (f.r->>'legacy_min_order_amount')::bigint, (f.r->>'legacy_delivery_fee')::bigint, (f.r->>'legacy_free_delivery_above')::bigint,
         s.confirm_minutes,
         extensions.st_distance(s.location, extensions.st_point(p_lng, p_lat)::extensions.geography)
    from public.stores s
    cross join lateral (select public.pricing_fee_rules(array[s.id])->0 as r) f
   where s.kind = 'retailer' and s.gstin is not null and public.location_serves(s, p_lat, p_lng)
     -- Only after login and a GSTIN (0099); the read rule on stores says the same.
     and (select public.b2b_access())
   order by 12;
$$;

-- ---------------------------------------------------------------------------------------------
-- 2. Orders: the bag choice and the fee parts
-- ---------------------------------------------------------------------------------------------
-- carry_bags: null on orders from before (their ₹5 handling fee stays as it was); new orders take
-- bags unless the customer unticks them. handling_fee stays the sum of the fees other than
-- delivery (small cart fee + bags, or an old order's handling fee).
alter table public.orders
  add column small_order_fee bigint not null default 0 check (small_order_fee >= 0),
  add column bag_fee bigint not null default 0 check (bag_fee >= 0),
  add column carry_bags boolean;
alter table public.orders alter column carry_bags set default true;

-- The bags' cost to us when the order took bags (admins only; kept through a void like item costs).
create table public.order_bag_costs (
  order_id uuid primary key,             -- no foreign key: kept through a void and back
  bag_cost bigint not null check (bag_cost >= 0),
  created_at timestamptz not null default now()
);
alter table public.order_bag_costs enable row level security;
create policy "order_bag_costs admin read" on public.order_bag_costs for select using (public.is_admin());
revoke all on table public.order_bag_costs from public, anon, authenticated;
grant select on table public.order_bag_costs to service_role;

create or replace function core.order_bag_cost_sync()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.carry_bags is true and new.bag_fee > 0 then
    insert into public.order_bag_costs (order_id, bag_cost)
    values (new.id, coalesce(core.pricing_value('shared.bag_cost', new.store_id), 0)::bigint)
    on conflict (order_id) do nothing;
  elsif tg_op = 'UPDATE' then
    delete from public.order_bag_costs where order_id = new.id;
  end if;
  return null;
end;
$$;
revoke execute on function core.order_bag_cost_sync() from public, anon, authenticated, service_role;
create trigger orders_bag_cost after insert or update of carry_bags, bag_fee on public.orders
  for each row execute function core.order_bag_cost_sync();

-- ---------------------------------------------------------------------------------------------
-- 3. Placing an order: the fees and minimum from the values, carry bags by choice
-- ---------------------------------------------------------------------------------------------
-- As 0116, with: the minimum order (BELOW_MINIMUM:<paise>; in a 2-day slot where a van already
-- passes nearby, the lower minimum), the delivery fee and small cart fee from the values, and carry
-- bags (p_carry_bags; null from app versions before the choice: bags, which matches their ₹5
-- handling fee) in place of the fixed ₹5 handling fee. The answer adds small_order_fee, bag_fee and
-- carry_bags; handling_fee stays the small cart fee plus the bags (what older apps add up).
drop function public.place_order(uuid, uuid, uuid, jsonb, public.payment_method, text, bigint, text, bigint, timestamptz, boolean);
create function public.place_order(
  p_user_id uuid,
  p_store_id uuid,
  p_address_id uuid,
  p_items jsonb,
  p_payment_method public.payment_method,
  p_coupon_code text default null,
  p_tip bigint default 0,
  p_customer_note text default null,
  p_expected_total bigint default null,
  p_slot_start timestamptz default null,
  p_use_wallet boolean default false,
  p_carry_bags boolean default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_store public.stores%rowtype;
  v_address public.addresses%rowtype;
  v_coupon public.coupons%rowtype;
  v_item record;
  v_product public.products%rowtype;
  v_inv public.inventory%rowtype;
  v_price bigint;
  v_subtotal bigint := 0;
  v_mrp_total bigint := 0;
  v_base_delivery bigint := 0;
  v_delivery bigint := 0;
  v_small_order bigint := 0;
  v_bags boolean := coalesce(p_carry_bags, true);
  v_bag_fee bigint := 0;
  v_rules jsonb;
  v_min bigint;
  v_discount bigint := 0;
  v_free_delivery boolean := false;
  v_tip bigint := greatest(0, least(coalesce(p_tip, 0), 10000));
  v_total bigint;
  v_order_id uuid;
  v_lines jsonb := '[]'::jsonb;
  v_redeemed integer;
  v_slot_end timestamptz;
  v_remaining integer;
  v_method public.payment_method := p_payment_method;
  v_balance bigint;
  v_wallet bigint := 0;
begin
  -- The launch event: nobody orders while ordering is closed, except the company owner.
  perform public.ordering_check(p_user_id);
  if p_items is null or jsonb_array_length(p_items) = 0 then
    raise exception 'EMPTY_CART' using errcode = 'P0001';
  end if;

  select * into v_store from public.stores where id = p_store_id for share;
  if not found or not v_store.is_open then
    raise exception 'STORE_CLOSED' using errcode = 'P0001';
  end if;

  select * into v_address from public.addresses where id = p_address_id and user_id = p_user_id;
  if not found then
    raise exception 'ADDRESS_NOT_FOUND' using errcode = 'P0001';
  end if;

  -- B2B orders go through retailer confirmation (b2b_place_order), not here.
  if v_store.kind = 'retailer' then
    raise exception 'B2B_NOT_AVAILABLE' using errcode = 'P0001';
  end if;
  if not public.section_access(p_user_id, public.channel_of(v_store.kind)) then
    raise exception '%', case when (select is_enabled from public.sections where channel = public.channel_of(v_store.kind)) then 'INVITE_ONLY' else 'SECTION_CLOSED' end using errcode = 'P0001';
  end if;
  -- The address must be served by the requested location, and it must be the nearest of its
  -- kind (customers do not choose their dark store or godown).
  if (select id from core.find_serving_location_for(v_store.kind, v_address.lat, v_address.lng, p_user_id)) is distinct from p_store_id then
    raise exception 'ADDRESS_NOT_SERVICEABLE' using errcode = 'P0001';
  end if;

  -- 2-day orders book a delivery slot; one booking at a time per slot so it cannot overfill.
  if v_store.kind = 'godown' then
    if p_slot_start is null then
      raise exception 'SLOT_REQUIRED' using errcode = 'P0001';
    end if;
    perform pg_advisory_xact_lock(hashtext(p_store_id::text || p_slot_start::text));
    select a.slot_end, a.remaining into v_slot_end, v_remaining from public.available_slots(p_store_id) a where a.slot_start = p_slot_start;
    if v_slot_end is null then
      raise exception 'SLOT_UNAVAILABLE' using errcode = 'P0001';
    end if;
    if v_remaining < 1 then
      raise exception 'SLOT_FULL' using errcode = 'P0001';
    end if;
  end if;

  -- Price every line from the database, locking inventory rows in a stable order.
  for v_item in
    select (e->>'product_id')::uuid as product_id, (e->>'quantity')::int as quantity
    from jsonb_array_elements(p_items) e
    order by (e->>'product_id')
  loop
    if v_item.quantity is null or v_item.quantity < 1 or v_item.quantity > 50 then
      raise exception 'INVALID_QUANTITY' using errcode = 'P0001';
    end if;
    select * into v_product from public.products where id = v_item.product_id and is_active;
    if not found then
      raise exception 'PRODUCT_UNAVAILABLE:%', v_item.product_id using errcode = 'P0001';
    end if;
    select * into v_inv from public.inventory where store_id = p_store_id and product_id = v_item.product_id for update;
    if not found or (v_inv.quantity - v_inv.reserved) < v_item.quantity then
      raise exception 'OUT_OF_STOCK:%', v_product.name using errcode = 'P0001';
    end if;
    v_price := coalesce(v_inv.price_override, v_product.price);
    v_subtotal := v_subtotal + v_price * v_item.quantity;
    v_mrp_total := v_mrp_total + v_product.mrp * v_item.quantity;
    update public.inventory set reserved = reserved + v_item.quantity where store_id = p_store_id and product_id = v_item.product_id;
    v_lines := v_lines || jsonb_build_object(
      'product_id', v_product.id, 'name', v_product.name, 'unit_label', v_product.unit_label,
      'image_url', v_product.images[1], 'quantity', v_item.quantity, 'unit_price', v_price,
      'mrp', v_product.mrp, 'line_total', v_price * v_item.quantity
    );
  end loop;

  -- Fees and the minimum (Console > Pricing and margins; packages/shared pricing.ts mirrors this).
  v_rules := core.fee_rules(p_store_id);
  v_min := (v_rules->>'min_order')::bigint;
  if v_store.kind = 'godown' and v_rules->>'van_min_order' is not null
     and p_slot_start = any (core.van_slots(p_store_id, v_address.lat, v_address.lng)) then
    v_min := least(v_min, (v_rules->>'van_min_order')::bigint);
  end if;
  if v_subtotal < coalesce(v_min, 0) then
    raise exception 'BELOW_MINIMUM:%', v_min using errcode = 'P0001';
  end if;
  v_base_delivery := case when v_subtotal >= (v_rules->>'free_delivery_from')::bigint then 0 else (v_rules->>'delivery_fee')::bigint end;
  v_small_order := case when v_subtotal > 0 and v_subtotal < (v_rules->>'small_cart_below')::bigint then (v_rules->>'small_cart_fee')::bigint else 0 end;
  v_bag_fee := case when v_bags then (v_rules->>'bag_fee')::bigint else 0 end;

  -- Coupon
  if p_coupon_code is not null and length(trim(p_coupon_code)) > 0 then
    select * into v_coupon from public.coupons where upper(code) = upper(trim(p_coupon_code)) and is_active
      and (starts_at is null or starts_at <= now()) and (ends_at is null or ends_at >= now()) for update;
    if not found then
      raise exception 'COUPON_INVALID' using errcode = 'P0001';
    end if;
    if v_subtotal < v_coupon.min_order_amount then
      raise exception 'COUPON_MIN_ORDER:%', v_coupon.min_order_amount using errcode = 'P0001';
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
    if v_coupon.discount_type = 'free_delivery' then
      v_free_delivery := true;
      v_discount := v_base_delivery;
    elsif v_coupon.discount_type = 'flat' then
      v_discount := least(v_coupon.discount_value, v_subtotal);
    else
      v_discount := least(floor(v_subtotal * v_coupon.discount_value / 100.0)::bigint, coalesce(v_coupon.max_discount, v_subtotal), v_subtotal);
    end if;
  end if;

  v_delivery := case when v_free_delivery then 0 else v_base_delivery end;
  v_total := greatest(0, v_subtotal - (case when v_free_delivery then 0 else v_discount end)) + v_delivery + v_small_order + v_bag_fee + v_tip;

  -- The customer confirmed a total; if prices, fees or the coupon changed since, show them the new one.
  if p_expected_total is not null and p_expected_total <> v_total then
    raise exception 'PRICE_CHANGED:%', v_total using errcode = 'P0001';
  end if;

  -- The wallet pays what it can (the balance as it is now, the profile locked until the order is
  -- saved); when it covers everything this is a wallet order.
  if coalesce(p_use_wallet, false) and v_method <> 'ration_wallet' then
    select wallet_balance into v_balance from public.profiles where id = p_user_id for update;
    v_wallet := least(greatest(coalesce(v_balance, 0), 0), v_total);
    if v_wallet >= v_total then
      v_method := 'ration_wallet';
      v_wallet := 0;
    end if;
  end if;

  insert into public.orders (
    user_id, store_id, address_snapshot, status, payment_method, subtotal, discount, delivery_fee,
    handling_fee, small_order_fee, bag_fee, carry_bags, tip, total, coupon_code, promised_at, customer_note, slot_start, slot_end
  ) values (
    p_user_id, p_store_id, to_jsonb(v_address) - 'location',
    (case when v_method in ('cod', 'ration_wallet') then 'placed' else 'pending_payment' end)::public.order_status,
    v_method, v_subtotal, v_discount, v_delivery, v_small_order + v_bag_fee, v_small_order, v_bag_fee, v_bags, v_tip, v_total,
    case when v_coupon.id is not null then v_coupon.code else null end,
    coalesce(v_slot_end, now() + make_interval(mins => v_store.promised_minutes)), p_customer_note,
    case when v_slot_end is not null then p_slot_start end, v_slot_end
  ) returning id into v_order_id;

  insert into public.order_items (order_id, product_id, name, unit_label, image_url, quantity, unit_price, mrp, line_total)
  select v_order_id, (l->>'product_id')::uuid, l->>'name', l->>'unit_label', l->>'image_url',
         (l->>'quantity')::int, (l->>'unit_price')::bigint, (l->>'mrp')::bigint, (l->>'line_total')::bigint
  from jsonb_array_elements(v_lines) l;

  if v_coupon.id is not null then
    insert into public.coupon_redemptions (coupon_id, user_id, order_id) values (v_coupon.id, p_user_id, v_order_id);
    update public.coupons set used_count = used_count + 1 where id = v_coupon.id;
  end if;

  if v_method = 'ration_wallet' then
    update public.profiles set wallet_balance = wallet_balance - v_total where id = p_user_id and wallet_balance >= v_total;
    if not found then
      raise exception 'INSUFFICIENT_WALLET' using errcode = 'P0001';
    end if;
    insert into public.wallet_transactions (user_id, amount, kind, order_id, note) values (p_user_id, -v_total, 'order_debit', v_order_id, 'Order payment');
    insert into public.payments (order_id, provider, method, amount, status) values (v_order_id, 'wallet', 'ration_wallet', v_total, 'captured');
  else
    -- The wallet's part first, so the open payment below is the rest.
    if v_wallet > 0 then
      update public.profiles set wallet_balance = wallet_balance - v_wallet where id = p_user_id and wallet_balance >= v_wallet;
      if not found then
        raise exception 'INSUFFICIENT_WALLET' using errcode = 'P0001';
      end if;
      insert into public.wallet_transactions (user_id, amount, kind, order_id, note) values (p_user_id, -v_wallet, 'order_debit', v_order_id, 'Order payment (part)');
      insert into public.payments (order_id, provider, method, amount, status) values (v_order_id, 'wallet', 'ration_wallet', v_wallet, 'captured');
    end if;
    if v_method = 'cod' then
      insert into public.payments (order_id, provider, method, amount, status) values (v_order_id, 'cod', 'cod', v_total - v_wallet, 'created');
    else
      insert into public.payments (order_id, provider, method, amount, status) values (v_order_id, 'razorpay', v_method, v_total - v_wallet, 'created');
    end if;
  end if;

  perform public.append_order_event(v_order_id, (select status from public.orders where id = v_order_id),
    case when v_wallet > 0 then format('Order created: ₹%s from the RATION wallet, ₹%s %s', public.rupees_text(v_wallet), public.rupees_text(v_total - v_wallet),
                                       case when v_method = 'cod' then 'on delivery' else 'online' end)
         else 'Order created' end, p_user_id);
  -- clear the server-side cart mirror if any
  delete from public.cart_items where cart_id = (select id from public.carts where user_id = p_user_id);

  return jsonb_build_object(
    'order_id', v_order_id,
    'order_number', (select order_number from public.orders where id = v_order_id),
    'status', (select status from public.orders where id = v_order_id),
    'total', v_total,
    'subtotal', v_subtotal,
    'discount', v_discount,
    'delivery_fee', v_delivery,
    'handling_fee', v_small_order + v_bag_fee,
    'small_order_fee', v_small_order,
    'bag_fee', v_bag_fee,
    'carry_bags', v_bags,
    'tip', v_tip,
    'payment_method', v_method,
    'wallet_paid', case when v_method = 'ration_wallet' then v_total else v_wallet end,
    'to_pay', case when v_method = 'ration_wallet' then 0 else v_total - v_wallet end
  );
end;
$$;
revoke execute on function public.place_order(uuid, uuid, uuid, jsonb, public.payment_method, text, bigint, text, bigint, timestamptz, boolean, boolean) from public, anon, authenticated;
grant execute on function public.place_order(uuid, uuid, uuid, jsonb, public.payment_method, text, bigint, text, bigint, timestamptz, boolean, boolean) to service_role;

-- As 0051, with the minimum of our own B2B deliveries from the values (a shop delivering itself
-- keeps its own); recompute_order_totals works the delivery fee out the same way.
create or replace function public.b2b_place_order(p_user_id uuid, p_store_id uuid, p_address_id uuid, p_items jsonb, p_payment_method public.payment_method, p_customer_note text default null, p_expected_total bigint default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_store public.stores%rowtype;
  v_address public.addresses%rowtype;
  v_business public.business_profiles%rowtype;
  v_order_id uuid;
  v_total bigint;
  v_auto boolean;
  v_status public.order_status;
  v_min bigint;
begin
  perform public.ordering_check(p_user_id);
  select * into v_store from public.stores where id = p_store_id for share;
  if not found or v_store.kind <> 'retailer' or not v_store.is_open then
    raise exception 'STORE_CLOSED' using errcode = 'P0001';
  end if;
  if not public.section_access(p_user_id, 'b2b') then
    raise exception '%', case when (select is_enabled from public.sections where channel = 'b2b') then 'INVITE_ONLY' else 'SECTION_CLOSED' end using errcode = 'P0001';
  end if;
  select * into v_business from public.business_profiles where user_id = p_user_id;
  if not found then
    raise exception 'BUSINESS_PROFILE_REQUIRED' using errcode = 'P0001';
  end if;
  select * into v_address from public.addresses where id = p_address_id and user_id = p_user_id;
  if not found then
    raise exception 'ADDRESS_NOT_FOUND' using errcode = 'P0001';
  end if;
  if not public.location_serves(v_store, v_address.lat, v_address.lng) then
    raise exception 'ADDRESS_NOT_SERVICEABLE' using errcode = 'P0001';
  end if;
  v_auto := v_store.order_mode = 'auto';
  v_status := case when not v_auto then 'awaiting_confirmation' when p_payment_method = 'cod' then 'placed' else 'pending_payment' end;

  insert into public.orders (user_id, store_id, address_snapshot, status, payment_method, subtotal, total, customer_note, business_snapshot, respond_by, carry_bags)
  values (p_user_id, p_store_id, to_jsonb(v_address) - 'location', v_status, p_payment_method, 0, 0, p_customer_note,
          jsonb_build_object('business_name', v_business.business_name, 'gstin', v_business.gstin),
          case v_status when 'awaiting_confirmation' then now() + make_interval(mins => v_store.confirm_minutes)
                        when 'pending_payment' then now() + interval '2 hours' end,
          false)
  returning id into v_order_id;
  perform public.add_order_lines(v_order_id, p_items);
  v_total := public.recompute_order_totals(v_order_id);
  v_min := (core.fee_rules(p_store_id)->>'min_order')::bigint;
  if (select subtotal from public.orders where id = v_order_id) < coalesce(v_min, 0) then
    raise exception 'BELOW_MINIMUM:%', v_min using errcode = 'P0001';
  end if;
  if p_expected_total is not null and p_expected_total <> v_total then
    raise exception 'PRICE_CHANGED:%', v_total using errcode = 'P0001';
  end if;
  perform public.open_payment(v_order_id, p_payment_method);
  perform public.append_order_event(v_order_id, v_status,
    case when v_auto then 'Accepted: the shop has these items in stock' else 'Sent to the retailer to confirm stock' end, p_user_id);
  delete from public.cart_items where cart_id = (select id from public.carts where user_id = p_user_id);

  return (select jsonb_build_object('order_id', id, 'order_number', order_number, 'status', status, 'total', total, 'subtotal', subtotal,
                                    'discount', 0, 'delivery_fee', delivery_fee, 'handling_fee', 0, 'tip', 0, 'respond_by', respond_by)
            from public.orders where id = v_order_id);
end;
$$;

-- As 0015, with the fees from the values. Orders from before the bag choice (carry_bags null) keep
-- the old ₹5 handling fee; others pay bags when they took them. B2B: no small cart fee or bags.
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
  update public.payments set amount = v_total where order_id = p_order_id and status = 'created';
  return v_total;
end;
$$;
revoke execute on function public.recompute_order_totals(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- 4. The bill and the CA's sales register show the small cart fee and the bags
-- ---------------------------------------------------------------------------------------------
-- As 0093 (display only), with the fees other than delivery in their parts (see inside).
create or replace function public.order_bill(p_order_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  o public.orders%rowtype;
  s public.stores%rowtype;
  v_day date;
  v_entity record;
  v_buyer_gstin text;
  v_seller_state text;
  v_inter boolean;
  v_lines_total bigint;
  v_unitemised bigint;
  v_gap bigint;
  v_discount bigint;
  v_other bigint;
  v_free_delivery boolean;
  v_items jsonb;
  v_fees jsonb;
  v_small bigint;
  v_bagpart bigint;
  v_gst jsonb;
  v_unset jsonb;
  v_payments jsonb;
  v_paid bigint;
  v_to_pay bigint;
  v_after jsonb;
  v_back bigint;
  v_charged bigint;
  v_seller jsonb;
  v_ist constant text := 'Asia/Kolkata';
begin
  select * into o from public.orders where id = p_order_id;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  -- The service key and the database itself (no app caller) read any bill.
  if public.current_role() is not null
     and o.user_id is distinct from auth.uid()
     and not public.is_support()
     and not public.is_store_member(o.store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into s from public.stores where id = o.store_id;

  -- The bill's date: delivery, else when it was placed (India time), as the sales register.
  v_day := (coalesce(o.delivered_at, o.created_at) at time zone v_ist)::date;
  v_buyer_gstin := nullif(trim(o.business_snapshot->>'gstin'), '');
  select e.legal_name, e.registered_address, e.state_code,
         (select r.number from core.registrations r
           where r.legal_entity_id = e.id and r.kind = 'gstin' and r.valid_from <= v_day and (r.valid_to is null or r.valid_to >= v_day)
           order by r.valid_from desc limit 1) as gstin,
         (select r.number from core.registrations r
           where r.legal_entity_id = e.id and r.kind = 'fssai' and r.valid_from <= v_day and (r.valid_to is null or r.valid_to >= v_day)
           order by r.valid_from desc limit 1) as fssai
    into v_entity
    from core.legal_entities e where e.id = o.legal_entity_id;
  -- The seller's state as books_sale_lines: a shop's GSTIN, else the company's GSTIN or state.
  v_seller_state := case when s.kind = 'retailer' then left(s.gstin, 2) else coalesce(left(v_entity.gstin, 2), v_entity.state_code) end;
  v_inter := v_buyer_gstin is not null and v_seller_state is not null and left(v_buyer_gstin, 2) <> v_seller_state;

  -- Items -------------------------------------------------------------------------------------
  select coalesce(sum(line_total), 0) into v_lines_total from public.order_items where order_id = o.id;
  -- A B2B bill read from a photo can carry a total without lines (bill_photo_request).
  v_unitemised := greatest(o.subtotal - v_lines_total, 0);

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', x.id, 'name', x.name, 'unit_label', x.unit_label,
           'ordered', x.ordered, 'quantity', x.quantity, 'unit_price', x.unit_price, 'mrp', x.mrp, 'amount', x.line_total,
           'state', x.state, 'replaces', x.replaces, 'replaced_by', x.replaced_by,
           'packed_amount', case when x.basin_amount is not null and x.quantity > 0 then x.basin_amount * x.quantity end,
           'packed_unit', case when x.basin_amount is not null and x.quantity > 0 then x.basin_unit end,
           'gst_rate', case when x.rate_set then x.gst_rate end, 'hsn_code', x.hsn_code,
           'taxable_value', x.taxable_value, 'tax', x.tax_amount)
         order by x.sort_name, x.substitute_for is not null, x.name, x.id), '[]'::jsonb)
    into v_items
    from (select i.*, coalesce(i.original_quantity, i.quantity) as ordered,
                 not (i.hsn_code is null and i.gst_rate = 0) as rate_set,
                 par.name as replaces, sub.name as replaced_by, coalesce(par.name, i.name) as sort_name,
                 case when i.substitute_for is not null then 'substitute'
                      when i.quantity = 0 and sub.name is not null then 'replaced'
                      when i.quantity = 0 then 'removed'
                      when i.original_quantity is not null and i.original_quantity > i.quantity then 'reduced'
                      else 'ok' end as state
            from public.order_items i
            left join public.order_items par on par.id = i.substitute_for
            left join lateral (select y.name from public.order_items y where y.substitute_for = i.id order by y.id limit 1) sub on true
           where i.order_id = o.id) x;
  if v_unitemised > 0 then
    v_items := v_items || jsonb_build_array(jsonb_build_object(
      'id', null, 'name', 'Items on the shop''s bill', 'unit_label', null, 'ordered', null, 'quantity', null, 'unit_price', null,
      'mrp', null, 'amount', v_unitemised, 'state', 'unitemised', 'replaces', null, 'replaced_by', null,
      'packed_amount', null, 'packed_unit', null, 'gst_rate', null, 'hsn_code', null, 'taxable_value', null, 'tax', null));
  end if;

  -- Fees, discount, tip ------------------------------------------------------------------------
  -- Whatever the lines, fees and tip come to beyond the total is the discount (the coupon, also
  -- after lines came down); a total above them is "other charges". The bill always adds up.
  v_gap := o.subtotal + o.delivery_fee + o.handling_fee + o.tip - o.total;
  v_discount := greatest(v_gap, 0);
  v_other := greatest(-v_gap, 0);
  v_free_delivery := o.coupon_code is not null and o.delivery_fee = 0
    and exists (select 1 from public.coupons c where upper(c.code) = upper(o.coupon_code) and c.discount_type = 'free_delivery');
  -- 0141: the fees other than delivery in their parts: the small cart fee, carry bags and (an
  -- order from before, or a hand edit) the rest as the handling fee. All keep kind 'handling', so
  -- app versions from before still add them up; part and label name them.
  v_small := least(greatest(o.small_order_fee, 0), greatest(o.handling_fee, 0));
  v_bagpart := least(greatest(o.bag_fee, 0), greatest(o.handling_fee, 0) - v_small);
  select coalesce(jsonb_agg(jsonb_build_object('kind', f.kind, 'part', f.part, 'label', f.label, 'amount', f.amount,
                                               'gst_rate', case when f.kind <> 'other' then 18 end,
                                               'taxable_value', case when f.kind <> 'other' then round(f.amount * 100.0 / 118)::bigint end,
                                               'tax', case when f.kind <> 'other' then f.amount - round(f.amount * 100.0 / 118)::bigint end)
                            order by f.ord), '[]'::jsonb)
    into v_fees
    from (values (1, 'delivery', null::text, 'Delivery fee', o.delivery_fee),
                 (2, 'handling', 'small_cart', 'Small cart fee', v_small),
                 (3, 'handling', 'bags', 'Carry bags', v_bagpart),
                 (4, 'handling', null, 'Handling fee', o.handling_fee - v_small - v_bagpart),
                 (5, 'other', null, 'Other charges', v_other)) f(ord, kind, part, label, amount)
   where f.amount > 0;

  -- GST by rate ----------------------------------------------------------------------------------
  -- Line by line, as books_sale_lines: CGST is half the line's tax rounded down, SGST the rest, so
  -- the halves always add up; IGST in full to a business buyer in another state.
  with t as (
    select i.gst_rate as rate, i.line_total as value, i.taxable_value as taxable, i.tax_amount as tax, true as item
      from public.order_items i
     where i.order_id = o.id and i.quantity > 0 and not (i.hsn_code is null and i.gst_rate = 0)
    union all
    select (f->>'gst_rate')::numeric, (f->>'amount')::bigint, (f->>'taxable_value')::bigint, (f->>'tax')::bigint, false
      from jsonb_array_elements(v_fees) f where f->>'gst_rate' is not null
  ), s2 as (
    select t.*, case when v_inter then 0 else t.tax / 2 end as cgst,
                case when v_inter then 0 else t.tax - t.tax / 2 end as sgst,
                case when v_inter then t.tax else 0 end as igst
      from t
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'rate', g.rate, 'value', g.value, 'taxable_value', g.taxable, 'tax', g.tax, 'cgst', g.cgst, 'sgst', g.sgst, 'igst', g.igst,
           'items_taxable_value', g.items_taxable, 'items_tax', g.items_tax, 'fees_taxable_value', g.fees_taxable, 'fees_tax', g.fees_tax)
         order by g.rate), '[]'::jsonb)
    into v_gst
    from (select rate, sum(value)::bigint as value, sum(taxable)::bigint as taxable, sum(tax)::bigint as tax,
                 sum(cgst)::bigint as cgst, sum(sgst)::bigint as sgst, sum(igst)::bigint as igst,
                 coalesce(sum(taxable) filter (where item), 0)::bigint as items_taxable, coalesce(sum(tax) filter (where item), 0)::bigint as items_tax,
                 coalesce(sum(taxable) filter (where not item), 0)::bigint as fees_taxable, coalesce(sum(tax) filter (where not item), 0)::bigint as fees_tax
            from s2 group by rate) g;
  select jsonb_build_object('value', x.value + v_unitemised + v_other, 'lines', x.n + (v_unitemised > 0)::int + (v_other > 0)::int)
    into v_unset
    from (select coalesce(sum(line_total), 0)::bigint as value, count(*)::int as n from public.order_items i
           where i.order_id = o.id and i.quantity > 0 and i.hsn_code is null and i.gst_rate = 0) x;

  -- Payments -------------------------------------------------------------------------------------
  -- Paid: captured (refunds are listed after). Still to pay: cash on delivery not collected yet,
  -- or an online payment not made yet, while the order is live.
  select coalesce(jsonb_agg(jsonb_build_object('provider', p.provider, 'method', p.method, 'amount', p.amount, 'state', p.state,
                                               'collected_via', p.collected_via, 'at', coalesce(p.collected_at, p.updated_at))
                            order by p.created_at), '[]'::jsonb),
         coalesce(sum(p.amount) filter (where p.state = 'paid'), 0),
         coalesce(sum(p.amount) filter (where p.state in ('to_pay', 'waiting')), 0)
    into v_payments, v_paid, v_to_pay
    from (select p.*, case when p.status in ('captured', 'partially_refunded', 'refunded') then 'paid'
                           when p.status = 'failed' or o.status in ('cancelled', 'refunded') then null
                           when p.provider = 'cod' then 'to_pay'
                           else 'waiting' end as state
            from public.payments p where p.order_id = o.id and p.amount > 0) p
   where p.state is not null;

  -- After delivery: refunds, credits and charges ----------------------------------------------
  -- sign -1 takes money off what was paid, +1 adds to it; counts false: shown, not in net paid
  -- (a refund coupon is spent on a later order; a charge kept from a refund is in that refund).
  with a as (
    -- Back to the original payment (gateway refunds): short picks, cheaper replacements, help
    -- requests, cancellations. Failed attempts are left out. A confirmed one carries when it was
    -- confirmed ("done on <date>"); one on its way, when it was asked for. The part of the same
    -- refund that went back to the wallet (it came from there, 0093) is in its amount, as wallet_part.
    select case when f.status = 'processed' then coalesce(f.processed_at, f.created_at) else f.created_at end as at, 'refund' as kind,
           'Refund: ' || case when ad.note is not null then regexp_replace(ad.note, '^₹[0-9.,]+ refunded: ', '')
                              when t.ticket_number is not null then 'help request #' || t.ticket_number
                              when f.reason ~ '^Support ' then 'help request #' || substr(f.reason, 9)
                              else coalesce(nullif(trim(f.reason), ''), 'refund') end as label,
           f.amount + wp.amount as amount, 'original' as dest, p.method::text as method, case when f.status = 'processed' then 'done' else 'on_the_way' end as state,
           true as counts, -1 as sign, wp.amount as wallet_part
      from public.refunds f
      join public.payments p on p.id = f.payment_id
      cross join lateral (select coalesce(sum(w.amount), 0)::bigint as amount from public.wallet_transactions w
                           where w.split_refund_id = f.id and w.order_id = o.id and w.kind = 'refund' and w.amount > 0) wp
      left join public.order_adjustments ad on ad.refund_id = f.id
      left join public.support_refunds sr on sr.refund_id = f.id
      left join public.support_tickets t on t.id = sr.ticket_id
     where p.order_id = o.id and f.status <> 'failed'
    union all
    -- Back to the RATION wallet (the wallet line's note says why), unless it is in a refund above.
    select w.created_at, 'refund',
           'Refund: ' || case when w.note ~ '^₹[0-9.,]+ refunded: ' then regexp_replace(w.note, '^₹[0-9.,]+ refunded: ', '')
                              when w.note ~ '^Support ' then 'help request #' || substr(w.note, 9)
                              else coalesce(nullif(trim(w.note), ''), 'refund') end,
           w.amount, 'wallet', null, 'done', true, -1, 0
      from public.wallet_transactions w
     where w.order_id = o.id and w.user_id = o.user_id and w.kind = 'refund' and w.amount > 0
       and not exists (select 1 from public.refunds f2 join public.payments p2 on p2.id = f2.payment_id
                        where f2.id = w.split_refund_id and p2.order_id = o.id and f2.status <> 'failed')
    union all
    -- Taken from the wallet for this order besides paying for it (a failed delivery's penalty).
    select w.created_at, 'charge', coalesce(nullif(trim(w.note), ''), 'Charge'), -w.amount, 'wallet', null, 'done', true, 1, 0
      from public.wallet_transactions w
     where w.order_id = o.id and w.user_id = o.user_id and w.amount < 0 and w.kind not in ('order_debit', 'dues')
    union all
    -- Help-request refunds paid outside the app, and refund coupons.
    select sr.created_at, case when sr.destination = 'coupon' then 'coupon' else 'refund' end,
           case when sr.destination = 'coupon' then 'Refund coupon ' || coalesce(c.code, '') || ': help request #' || t.ticket_number
                else 'Refund: help request #' || t.ticket_number || ', paid outside the app' end,
           sr.amount, sr.destination, null, 'done', sr.destination = 'manual', -1, 0
      from public.support_refunds sr
      join public.support_tickets t on t.id = sr.ticket_id
      left join public.coupons c on c.id = sr.coupon_id
     where sr.order_id = o.id and sr.destination in ('manual', 'coupon')
    union all
    -- A failed delivery's charge (0073): kept from the refund (already in it), paid since, still
    -- due, or waived.
    select d.created_at, 'charge', 'Failed delivery charge, kept from the refund', d.from_refund, null, null, 'done', false, 1, 0
      from public.customer_dues d where d.order_id = o.id and d.from_refund > 0
    union all
    select coalesce(d.settled_at, d.created_at), case d.status when 'paid' then 'charge' when 'open' then 'owed' else 'waived' end,
           case d.status when 'paid' then 'Failed delivery charge paid' when 'open' then 'Failed delivery charge still due' else 'Failed delivery charge waived' end,
           d.owed, null, null, 'done', d.status = 'paid', 1, 0
      from public.customer_dues d where d.order_id = o.id and d.owed > 0
  )
  select coalesce(jsonb_agg(jsonb_build_object('kind', a.kind, 'label', a.label, 'amount', a.amount, 'to', a.dest, 'method', a.method,
                                               'state', a.state, 'counts', a.counts, 'sign', a.sign, 'at', a.at, 'wallet_part', a.wallet_part)
                            order by a.at, a.label), '[]'::jsonb),
         coalesce(sum(a.amount) filter (where a.counts and a.sign < 0), 0),
         coalesce(sum(a.amount) filter (where a.counts and a.sign > 0), 0)
    into v_after, v_back, v_charged
    from a;

  -- Seller -------------------------------------------------------------------------------------
  v_seller := case when s.kind = 'retailer' then
      jsonb_build_object('kind', 'shop', 'legal_name', s.name, 'gstin', s.gstin, 'fssai', s.fssai_number, 'address', s.address)
    else
      jsonb_build_object('kind', 'ration', 'legal_name', v_entity.legal_name, 'gstin', v_entity.gstin,
                         'fssai', coalesce(s.fssai_number, v_entity.fssai), 'address', v_entity.registered_address)
    end;

  return jsonb_build_object(
    'order_id', o.id,
    'order_number', o.order_number,
    'status', o.status,
    'channel', o.channel,
    'placed_at', o.created_at,
    'placed_at_ist', to_char(o.created_at at time zone v_ist, 'DD Mon YYYY, FMHH12:MI AM'),
    'delivered_at', o.delivered_at,
    'delivered_at_ist', to_char(o.delivered_at at time zone v_ist, 'DD Mon YYYY, FMHH12:MI AM'),
    'bill_date', v_day,
    'store', jsonb_build_object('name', s.name, 'code', s.code, 'kind', s.kind),
    'deliver_to', nullif(concat_ws(', ', nullif(trim(o.address_snapshot->>'line1'), ''), nullif(trim(o.address_snapshot->>'city'), ''),
                                   nullif(trim(o.address_snapshot->>'pincode'), '')), ''),
    'buyer', case when o.business_snapshot is not null and nullif(trim(o.business_snapshot->>'business_name'), '') is not null
                  then jsonb_build_object('business_name', o.business_snapshot->>'business_name', 'gstin', v_buyer_gstin) end,
    'seller', v_seller,
    'items', v_items,
    'item_total', o.subtotal,
    'mrp_savings', (select coalesce(sum(greatest(i.mrp - i.unit_price, 0) * i.quantity), 0) from public.order_items i where i.order_id = o.id),
    'fees', v_fees,
    'discount', v_discount,
    'coupon_code', o.coupon_code,
    'free_delivery', v_free_delivery,
    'tip', o.tip,
    'total', o.total,
    'payments', v_payments,
    'paid', v_paid,
    'to_pay', v_to_pay,
    'after', v_after,
    'refunded', v_back,
    'charged', v_charged,
    'net_paid', v_paid + v_charged - v_back,
    'gst', jsonb_build_object(
      'inter_state', v_inter,
      'groups', v_gst,
      'total_tax', (select coalesce(sum((g->>'tax')::bigint), 0) from jsonb_array_elements(v_gst) g),
      'not_set', case when (v_unset->>'lines')::int > 0 then v_unset end,
      'before_discount', v_discount > 0),
    -- Changed through a help request before 0052: the customer's item list shows the order as placed.
    'changed_after_placing', exists (select 1 from public.order_customer_copies c where c.order_id = o.id)
  );
end;
$$;


-- As 0075, with each order's small cart fee and carry bags beside its handling fee (their sum).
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
             o.subtotal, o.discount, o.delivery_fee, o.handling_fee, o.small_order_fee, o.bag_fee, o.tip, o.total, o.payment_method::text as payment_method, o.delivered_at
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
          'discount', o.discount, 'delivery_fee', o.delivery_fee, 'handling_fee', o.handling_fee,
          -- 0141: the parts of handling_fee (it stays their sum, with an old order's handling fee).
          'small_cart_fee', least(o.small_order_fee, o.handling_fee), 'bag_fee', least(o.bag_fee, o.handling_fee - least(o.small_order_fee, o.handling_fee)),
          'tip', o.tip, 'total', o.total,
          'payment_method', o.payment_method) order by o.delivered_at, o.order_number)
        from o left join ot on ot.order_id = o.id), '[]'::jsonb),
      'totals', (select jsonb_build_object('orders', (select count(*) from o), 'lines', count(*), 'taxable_value', coalesce(sum(l.taxable_value), 0),
                                           'cgst', coalesce(sum(l.cgst), 0), 'sgst', coalesce(sum(l.sgst), 0), 'igst', coalesce(sum(l.igst), 0),
                                           'tax', coalesce(sum(l.tax), 0), 'line_total', coalesce(sum(l.line_total), 0),
                                           'fees', (select coalesce(sum(delivery_fee + handling_fee), 0) from o),
                                           'bag_fees', (select coalesce(sum(least(bag_fee, handling_fee)), 0) from o),
                                           'discounts', (select coalesce(sum(discount), 0) from o),
                                           'tips', (select coalesce(sum(tip), 0) from o),
                                           'order_totals', (select coalesce(sum(total), 0) from o))
                   from l)
    )
  );
end;
$$;


-- ---------------------------------------------------------------------------------------------
-- 5. True profit per order
-- ---------------------------------------------------------------------------------------------
-- For each order: sale (items, delivery fee and the small cart fee or an old order's handling fee),
-- the carry-bag charge, the discount actually given (what the lines and fees come to beyond the
-- total, as the bill works it out, so a free-delivery coupon is not counted twice), item costs
-- (order_item_costs: cost_known says whether every line had one), delivery cost and the bags' cost.
-- profit = sale + bag charge - discount - item costs - delivery cost - bags' cost (= total - tip -
-- costs). Delivery cost from the rider's tab line (rider_tab_lines, not void): the drop pay to its
-- own order; the km pay of a shared trip (the orders of one live 2-day route) added up and split by
-- each order's share of the distance (store to door, straight line); a top-up to the rider's
-- minimum to its own order. No line (no rider yet, or a shop's own delivery partner): 0.
create or replace function core.order_true_profit(p_order_ids uuid[])
returns table (order_id uuid, order_number text, store_id uuid, channel text, status text, placed_at timestamptz, delivered_at timestamptz,
               items bigint, fees bigint, bag_charge bigint, discount bigint, tip bigint, total bigint, item_cost bigint, cost_known boolean,
               drop_pay bigint, km_pay bigint, minimum_top_up bigint, delivery_cost bigint, shared_trip boolean, trip_orders integer,
               bag_cost bigint, profit bigint)
language sql stable security definer set search_path = public as $$
  with o as (
    select o.*, s.lat as s_lat, s.lng as s_lng
      from public.orders o join public.stores s on s.id = o.store_id
     where o.id = any (p_order_ids)
  ), costs as (
    select i.order_id, coalesce(sum(c.unit_cost * i.quantity), 0)::bigint as cost, bool_and(c.unit_cost is not null) as known
      from public.order_items i left join public.order_item_costs c on c.order_item_id = i.id
     where i.order_id = any (p_order_ids) and i.quantity > 0
     group by i.order_id
  ), line as (
    select distinct on (l.order_id) l.order_id, l.drop_pay, l.km_pay, l.pay
      from public.rider_tab_lines l
     where l.status <> 'void' and l.order_id = any (p_order_ids)
     order by l.order_id, l.allotted_at desc
  ), trip as (
    select distinct st.order_id, st.route_id
      from public.two_day_stops st join public.two_day_plans pl on pl.id = st.plan_id
     where pl.status <> 'superseded' and st.order_id = any (p_order_ids)
  ), mates as (
    select r.route_id, st.order_id,
           coalesce((select l.km_pay from public.rider_tab_lines l where l.order_id = st.order_id and l.status <> 'void' order by l.allotted_at desc limit 1), 0) as km_pay,
           coalesce(extensions.st_distance(extensions.st_point(ms.lng, ms.lat)::extensions.geography,
                                           extensions.st_point(core.order_lng(mo), core.order_lat(mo))::extensions.geography), 0) as dist
      from (select distinct t.route_id from trip t) r
      join public.two_day_stops st on st.route_id = r.route_id
      join public.orders mo on mo.id = st.order_id
      join public.stores ms on ms.id = mo.store_id
  ), route as (
    select m.route_id, sum(m.km_pay) as km_pay, sum(m.dist) as dist, count(*)::integer as n from mates m group by m.route_id
  ), share as (
    select t.order_id, r.km_pay as trip_km_pay, m.dist, r.dist as trip_dist, r.n
      from trip t join route r on r.route_id = t.route_id join mates m on m.route_id = t.route_id and m.order_id = t.order_id
  ), x as (
    select o.*, c.cost, c.known, l.drop_pay as l_drop, l.km_pay as l_km, l.pay as l_pay, sh.trip_km_pay, sh.dist, sh.trip_dist, sh.n,
           least(greatest(o.bag_fee, 0), greatest(o.handling_fee, 0)) as bag_part,
           greatest(o.subtotal + o.delivery_fee + o.handling_fee + o.tip - o.total, 0) as given,
           coalesce((select b.bag_cost from public.order_bag_costs b where b.order_id = o.id), 0) as bags_cost,
           sh.n > 1 and sh.trip_dist > 0 as shared
      from o
      left join costs c on c.order_id = o.id
      left join line l on l.order_id = o.id
      left join share sh on sh.order_id = o.id
  ), y as (
    select x.*,
           coalesce(x.l_drop, 0) as d_pay,
           case when x.shared then round(x.trip_km_pay * x.dist / x.trip_dist)::bigint else coalesce(x.l_km, 0) end as k_pay,
           greatest(coalesce(x.l_pay, 0) - coalesce(x.l_drop, 0) - coalesce(x.l_km, 0), 0) as top_up
      from x
  )
  select y.id, y.order_number, y.store_id, y.channel, y.status::text, y.created_at, y.delivered_at,
         y.subtotal, y.delivery_fee + y.handling_fee - y.bag_part, y.bag_part, y.given, y.tip, y.total,
         coalesce(y.cost, 0), coalesce(y.known, y.subtotal = 0),
         y.d_pay, y.k_pay, y.top_up, y.d_pay + y.k_pay + y.top_up, coalesce(y.shared, false), coalesce(y.n, 1),
         y.bags_cost,
         y.subtotal + (y.delivery_fee + y.handling_fee - y.bag_part) + y.bag_part - y.given - coalesce(y.cost, 0) - (y.d_pay + y.k_pay + y.top_up) - y.bags_cost
    from y;
$$;
revoke execute on function core.order_true_profit(uuid[]) from public, anon, authenticated, service_role;

-- The Console order page's money card (admins only, like costs): the order's true profit.
create or replace function public.admin_order_profit(p_order_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return (select to_jsonb(p) from core.order_true_profit(array[p_order_id]) p);
end;
$$;
revoke execute on function public.admin_order_profit(uuid) from public, anon;
grant execute on function public.admin_order_profit(uuid) to authenticated, service_role;


-- As 0094, with true profit per location (true_profit; profit_cost_unknown: orders with an item
-- cost missing) and per order ('orders', lowest first). Console 2's real figures call this with
-- its lists, so its orders list leaves out the same orders.
create or replace function public.report_admin_margin_report_core(p_from date, p_to date, p_store_id uuid default null,
                                                                   p_exclude uuid[] default null, p_only uuid[] default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_from timestamptz := core.ist_day_start(p_from);
  v_to timestamptz := core.ist_day_start(p_to + 1);
begin
  return (
    with o as (
      select o.* from public.orders o
       where o.status = 'delivered' and o.delivered_at >= v_from and o.delivered_at < v_to
         and (p_store_id is null or o.store_id = p_store_id)
         and public.report_order_passes(o.id, p_exclude, p_only)
    ), lines as (
      select o.store_id, i.product_id, i.quantity, i.line_total, c.unit_cost
        from o join public.order_items i on i.order_id = o.id
        left join public.order_item_costs c on c.order_item_id = i.id
       where i.quantity > 0
    ), refunds as (
      select o.store_id,
             coalesce(sr.amount, 0) + coalesce(rf.amount, 0) as amount
        from o
        left join (select order_id, sum(amount) as amount from public.support_refunds where order_id is not null group by 1) sr on sr.order_id = o.id
        left join (select p.order_id, sum(r.amount) as amount from public.refunds r join public.payments p on p.id = r.payment_id
                    where r.status = 'processed' and not exists (select 1 from public.support_refunds x where x.refund_id = r.id)
                      and not exists (select 1 from public.order_adjustments a where a.refund_id = r.id) group by 1) rf on rf.order_id = o.id
    ), writeoffs as (
      -- Not about orders: none with p_only.
      select m.store_id, sum(-m.quantity * coalesce(c.last_unit_cost, 0))::bigint as value, sum(-m.quantity)::int as units
        from public.stock_movements m left join public.inventory_costs c on c.store_id = m.store_id and c.product_id = m.product_id
       where m.kind = 'damage' and m.created_at >= v_from and m.created_at < v_to and (p_store_id is null or m.store_id = p_store_id)
         and p_only is null
       group by m.store_id
    ), failed as (
      select f.store_id, count(*) as orders, sum(f.order_total) as value
        from public.failed_deliveries f
       where f.failed_at >= v_from and f.failed_at < v_to and (p_store_id is null or f.store_id = p_store_id)
         and public.report_order_passes(f.order_id, p_exclude, p_only)
       group by f.store_id
    ), oa as (
      select store_id, count(*) as orders, sum(delivery_fee + handling_fee) as fees, sum(tip) as tips, sum(discount) as discounts from o group by store_id
    ), la as (
      select store_id, sum(line_total) as item_sales, sum(line_total) filter (where unit_cost is not null) as costed_sales,
             sum(unit_cost * quantity) filter (where unit_cost is not null) as cogs
        from lines group by store_id
    ), ra as (
      select store_id, sum(amount) as amount from refunds group by store_id
    ), tp as (
      -- 0141: true profit per order (core.order_true_profit).
      select p.* from core.order_true_profit((select coalesce(array_agg(o.id), '{}') from o)) p
    ), tpa as (
      select store_id, sum(profit)::bigint as profit, count(*) filter (where not cost_known)::integer as cost_unknown from tp group by store_id
    ), per_store as (
      select s.id as store_id, s.name, s.code, s.kind,
             coalesce(oa.orders, 0) as orders, coalesce(la.item_sales, 0) as item_sales, coalesce(la.costed_sales, 0) as costed_sales,
             coalesce(la.cogs, 0) as cogs, coalesce(oa.fees, 0) as fees, coalesce(oa.tips, 0) as tips, coalesce(oa.discounts, 0) as discounts,
             coalesce(ra.amount, 0) as refunds, coalesce(w.value, 0) as write_offs, coalesce(fd.orders, 0) as failed_orders, coalesce(fd.value, 0) as served_no_income,
             coalesce(tpa.profit, 0) as true_profit, coalesce(tpa.cost_unknown, 0) as profit_cost_unknown
        from public.stores s
        left join oa on oa.store_id = s.id
        left join la on la.store_id = s.id
        left join ra on ra.store_id = s.id
        left join writeoffs w on w.store_id = s.id
        left join failed fd on fd.store_id = s.id
        left join tpa on tpa.store_id = s.id
       where (p_store_id is null or s.id = p_store_id)
    ), items as (
      select l.product_id, sum(l.quantity)::int as units, sum(l.line_total) as sales, sum(l.unit_cost * l.quantity) as cost,
             sum(l.line_total) - sum(l.unit_cost * l.quantity) as margin
        from lines l where l.unit_cost is not null group by l.product_id
    )
    select jsonb_build_object(
      'from', p_from, 'to', p_to,
      'stores', coalesce((select jsonb_agg(jsonb_build_object(
          'store_id', ps.store_id, 'name', ps.name, 'code', ps.code, 'kind', ps.kind, 'orders', ps.orders,
          'item_sales', ps.item_sales, 'cogs', ps.cogs, 'gross_margin', ps.costed_sales - ps.cogs,
          'margin_pct', case when ps.costed_sales > 0 then round((ps.costed_sales - ps.cogs) * 100.0 / ps.costed_sales, 1) end,
          'cost_coverage_pct', case when ps.item_sales > 0 then round(ps.costed_sales * 100.0 / ps.item_sales, 1) end,
          'fees', ps.fees, 'tips', ps.tips, 'discounts', ps.discounts, 'refunds', ps.refunds, 'write_offs', ps.write_offs,
          'failed_orders', ps.failed_orders, 'served_no_income', ps.served_no_income,
          'true_profit', ps.true_profit, 'profit_cost_unknown', ps.profit_cost_unknown,
          'avg_order', case when ps.orders > 0 then round((ps.item_sales + ps.fees - ps.discounts)::numeric / ps.orders) end)
          order by ps.item_sales desc) from per_store ps where ps.orders > 0 or ps.write_offs > 0 or ps.failed_orders > 0), '[]'::jsonb),
      -- 0141: one row per delivered order, lowest true profit first (at most 2000; orders_count says how many).
      'orders_count', (select count(*) from tp),
      'orders', coalesce((select jsonb_agg(jsonb_build_object(
          'order_id', t.order_id, 'order_number', t.order_number, 'store_id', t.store_id, 'store_code', st.code, 'channel', t.channel,
          'delivered_at', t.delivered_at, 'items', t.items, 'fees', t.fees, 'bag_charge', t.bag_charge, 'discount', t.discount,
          'item_cost', t.item_cost, 'cost_known', t.cost_known, 'delivery_cost', t.delivery_cost, 'shared_trip', t.shared_trip,
          'bag_cost', t.bag_cost, 'profit', t.profit) order by t.profit, t.delivered_at)
          from (select * from tp order by profit, delivered_at limit 2000) t join public.stores st on st.id = t.store_id), '[]'::jsonb),
      'top_items', coalesce((select jsonb_agg(jsonb_build_object('product_id', x.product_id, 'name', p.name, 'item_code', p.item_code, 'units', x.units, 'sales', x.sales, 'margin', x.margin,
                                                                 'margin_pct', case when x.sales > 0 then round(x.margin * 100.0 / x.sales, 1) end) order by x.margin desc)
                               from (select * from items order by margin desc limit 15) x join public.products p on p.id = x.product_id), '[]'::jsonb),
      'bottom_items', coalesce((select jsonb_agg(jsonb_build_object('product_id', x.product_id, 'name', p.name, 'item_code', p.item_code, 'units', x.units, 'sales', x.sales, 'margin', x.margin,
                                                                    'margin_pct', case when x.sales > 0 then round(x.margin * 100.0 / x.sales, 1) end) order by x.margin)
                                  from (select * from items order by margin limit 15) x join public.products p on p.id = x.product_id), '[]'::jsonb)
    )
  );
end;
$$;


-- ---------------------------------------------------------------------------------------------
-- 6. Console > Pricing and margins (admins only; Console 1 = Console 2)
-- ---------------------------------------------------------------------------------------------
-- Whether a store can hold an override of a section's value: 10-minute and morning values for dark
-- stores, 2-day for godowns, B2B for shops we deliver for, shared (bags) for dark stores and godowns.
create or replace function core.pricing_store_fits(p_section text, s public.stores)
returns boolean language sql immutable as $$
  select case p_section
           when 'ten_min' then s.kind = 'dark_store'
           when 'morning' then s.kind = 'dark_store'
           when 'two_day' then s.kind = 'godown'
           when 'b2b' then s.kind = 'retailer' and s.delivery_mode = 'ration'
           when 'shared' then s.kind in ('dark_store', 'godown')
           else false end;
$$;
revoke execute on function core.pricing_store_fits(text, public.stores) from public, anon, authenticated, service_role;

-- Every value in its section: the city-wide value in force, its "to review" mark, who changed it
-- last, and the store overrides; plus the stores that can take overrides.
create or replace function public.admin_pricing_margins()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'values', coalesce((
      select jsonb_agg(jsonb_build_object(
               'key', k.key, 'section', k.section, 'label', k.label, 'hint', k.hint, 'unit', k.unit,
               'min_value', k.min_value, 'max_value', k.max_value, 'nullable', k.nullable, 'store_override', k.store_override,
               'linked', k.source = 'rider_pay_rates',
               'value', core.pricing_value(k.key, null),
               'to_review', coalesce(v.to_review, true),
               'source', v.source,
               'updated_at', case when k.source = 'rider_pay_rates' then (select r.updated_at from public.rider_pay_rates r where r.id) else v.updated_at end,
               'updated_by_name', case when k.source = 'rider_pay_rates'
                                       then (select coalesce(p.full_name, p.phone) from public.rider_pay_rates r join public.profiles p on p.id = r.updated_by where r.id)
                                       else (select coalesce(p.full_name, p.phone) from public.profiles p where p.id = v.updated_by) end,
               'overrides', coalesce((
                 select jsonb_agg(jsonb_build_object('store_id', s.id, 'store_name', s.name, 'store_code', s.code, 'value', o.value,
                                                     'to_review', o.to_review, 'source', o.source, 'updated_at', o.updated_at,
                                                     'updated_by_name', (select coalesce(p.full_name, p.phone) from public.profiles p where p.id = o.updated_by))
                                  order by s.name)
                   from public.pricing_values o join public.stores s on s.id = o.store_id
                  where o.key = k.key and o.store_id is not null), '[]'::jsonb))
             order by case k.section when 'ten_min' then 1 when 'two_day' then 2 when 'b2b' then 3 when 'morning' then 4 else 5 end, k.sort)
        from public.pricing_keys k
        left join public.pricing_values v on v.key = k.key and v.store_id is null), '[]'::jsonb),
    'stores', coalesce((
      select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'code', s.code, 'kind', s.kind, 'delivery_mode', s.delivery_mode,
                                          'sections', (select coalesce(jsonb_agg(x), '[]'::jsonb) from unnest(array['ten_min', 'two_day', 'b2b', 'morning', 'shared']) x
                                                        where core.pricing_store_fits(x, s)))
                       order by s.kind, s.name)
        from public.stores s
       where s.kind in ('dark_store', 'godown') or (s.kind = 'retailer' and s.delivery_mode = 'ration')), '[]'::jsonb));
end;
$$;

-- Sets a value: city-wide (p_store_id null) or one store's override, after the Console's
-- confirmation box. p_source 'what_if' is the What-if page's "Use this value" (packages/api
-- pricing.ts useThisValue). The "to review" mark stays unless p_reviewed says otherwise. A rider-pay
-- value is written to rider_pay_rates (the same values as Riders > Delivery rules). Logged in the
-- settings log under the admin. Answers the value's entry as admin_pricing_margins gives it.
create or replace function public.admin_set_pricing_value(p_key text, p_value numeric, p_store_id uuid default null,
                                                          p_source text default 'console', p_reviewed boolean default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  k public.pricing_keys%rowtype;
  s public.stores%rowtype;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into k from public.pricing_keys where key = p_key;
  if not found then
    raise exception 'UNKNOWN_VALUE' using errcode = 'P0001';
  end if;
  if coalesce(p_source, 'console') not in ('console', 'what_if') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if p_value is null and not k.nullable then
    raise exception 'BAD_VALUE' using errcode = 'P0001';
  end if;
  if p_value is not null and (p_value < k.min_value or p_value > k.max_value
                              or (k.unit <> 'pct' and p_value <> trunc(p_value)) or p_value <> round(p_value, 2)) then
    raise exception 'BAD_VALUE' using errcode = 'P0001';
  end if;
  if p_store_id is not null then
    select * into s from public.stores where id = p_store_id;
    if not found then
      raise exception 'STORE_NOT_FOUND' using errcode = 'P0001';
    end if;
    if not k.store_override or not core.pricing_store_fits(k.section, s) then
      raise exception 'NOT_FOR_STORE' using errcode = 'P0001';
    end if;
  end if;

  if k.source = 'rider_pay_rates' then
    execute format('update public.rider_pay_rates set %I = $1, updated_at = now(), updated_by = auth.uid() where id', k.source_column)
      using p_value::bigint;
    insert into public.pricing_values (key, store_id, value, to_review, source, updated_by)
    values (k.key, null, null, coalesce(p_reviewed is not true, true), coalesce(p_source, 'console'), auth.uid())
    on conflict (key) where store_id is null
      do update set to_review = case when p_reviewed is null then pricing_values.to_review else not p_reviewed end,
                    source = excluded.source, updated_at = now(), updated_by = auth.uid();
  elsif p_store_id is null then
    insert into public.pricing_values (key, store_id, value, to_review, source, updated_by)
    values (k.key, null, p_value, coalesce(p_reviewed is not true, true), coalesce(p_source, 'console'), auth.uid())
    on conflict (key) where store_id is null
      do update set value = excluded.value, to_review = case when p_reviewed is null then pricing_values.to_review else not p_reviewed end,
                    source = excluded.source, updated_at = now(), updated_by = auth.uid();
  else
    insert into public.pricing_values (key, store_id, value, to_review, source, updated_by)
    values (k.key, p_store_id, p_value, coalesce(p_reviewed is not true, true), coalesce(p_source, 'console'), auth.uid())
    on conflict (key, store_id) where store_id is not null
      do update set value = excluded.value, to_review = case when p_reviewed is null then pricing_values.to_review else not p_reviewed end,
                    source = excluded.source, updated_at = now(), updated_by = auth.uid();
  end if;
  return (select x from jsonb_array_elements(public.admin_pricing_margins()->'values') x where x->>'key' = p_key);
end;
$$;

-- A store goes back to the city-wide value.
create or replace function public.admin_clear_pricing_override(p_key text, p_store_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  delete from public.pricing_values where key = p_key and store_id = p_store_id;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  return (select x from jsonb_array_elements(public.admin_pricing_margins()->'values') x where x->>'key' = p_key);
end;
$$;

-- The owner's price review: a value (city-wide, or a store's override) marked reviewed, or back to
-- "to review".
create or replace function public.admin_mark_pricing_reviewed(p_key text, p_store_id uuid default null, p_reviewed boolean default true)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.pricing_keys where key = p_key) then
    raise exception 'UNKNOWN_VALUE' using errcode = 'P0001';
  end if;
  if p_store_id is null then
    insert into public.pricing_values (key, store_id, value, to_review, source, updated_by)
    values (p_key, null, (select default_value from public.pricing_keys where key = p_key and source = 'pricing_values'), not coalesce(p_reviewed, true), 'console', auth.uid())
    on conflict (key) where store_id is null
      do update set to_review = not coalesce(p_reviewed, true), updated_at = now(), updated_by = auth.uid();
  else
    update public.pricing_values set to_review = not coalesce(p_reviewed, true), updated_at = now(), updated_by = auth.uid()
     where key = p_key and store_id = p_store_id;
    if not found then
      raise exception 'NOT_FOUND' using errcode = 'P0001';
    end if;
  end if;
  return (select x from jsonb_array_elements(public.admin_pricing_margins()->'values') x where x->>'key' = p_key);
end;
$$;

revoke execute on function public.admin_pricing_margins(), public.admin_set_pricing_value(text, numeric, uuid, text, boolean),
  public.admin_clear_pricing_override(text, uuid), public.admin_mark_pricing_reviewed(text, uuid, boolean) from public, anon;
grant execute on function public.admin_pricing_margins(), public.admin_set_pricing_value(text, numeric, uuid, text, boolean),
  public.admin_clear_pricing_override(text, uuid), public.admin_mark_pricing_reviewed(text, uuid, boolean) to authenticated, service_role;

-- The definition under Reports > Margin.
insert into public.metric_definitions (key, name, definition) values
  ('true_profit', 'True profit',
   'Per delivered order: items sold, the delivery fee and small cart fee, plus the carry-bag charge; minus the item costs (the cost when sold), the delivery cost (the rider''s drop pay; a shared trip''s km pay split by each order''s share of the distance; any top-up to the rider''s minimum), the discount and the bags'' cost. The tip goes to the rider in full and is left out; the payment fee is not counted yet.')
on conflict (key) do update set name = excluded.name, definition = excluded.definition;
