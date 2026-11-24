-- 0090: order numbers from day one, and what pushed and Console 2 orders need to fit into
-- production (the owner's rule, decided 23 Nov 2026; ration-test docs/DESIGN.md, "The owner's rule
-- for pushed orders").
--
-- * Order numbers. The system counts orders 1, 2, 3... behind the scenes (core.order_counts, never
--   shown to customers, riders or Console 1: the core schema is not served by the API). Every screen
--   shows a long random-looking number made from that count by a secret rule:
--     <brand prefix><yy>-<12 digits>          e.g. RT26-482910365571
--   The 12 digits are a keyed format-preserving permutation (a Feistel network over two halves of
--   six digits, round function sha256(key, round, half)) of count * 1000 + decimal, where the
--   "decimal" (three digits) is 000 for a real order and 001 to 999 for orders fitted after it
--   (pushed or Console 2 orders). yy is the order's financial year as before. The rule is
--   reversible with the key: only Console 2 and the test console decode it (core.order_number_decode,
--   callable by the database owner only).
-- * The key lives in each system's settings file (production.env, test.env: ORDER_NUMBER_KEY) and
--   the runner puts it into core.number_keys at every start (core.set_number_key). It is never in
--   code: a database without a key refuses to number an order (ORDER_NUMBER_KEY_MISSING), and a key
--   that would change the rule after orders were numbered with it is refused (NUMBER_KEY_CHANGED).
--   Development and CI databases get a random key from their seed.
-- * Existing orders keep the numbers they have (bills, the CA's Books, tickets and payments quote
--   them); they get their counts in date order, decimal 000.
-- * Fitted orders: inside a transaction with ration.order_fitted = 'on' (Console 2 creating an
--   order), a new order takes the count of the latest real order placed at or before it and the
--   next free decimal. A push numbers its orders itself (core.fitted_order_slot).
-- * Influx IDs of deliveries a push makes (no delivery to raise in its window) get the same kind of
--   decimal: IN-RC01-2611-0012.001 is the first delivery fitted after IN-RC01-2611-0012
--   (core.fitted_influx_id); such lines are marked stock_movements.made_by_push (the push number).
-- * Items a push brings that the store does not list in production come in hidden and marked:
--   inventory.listed_by_push and products.listed_by_push (the push number).
-- * ai_redact (0056) also keeps the new order numbers out of the phone rule.
--
-- Replaced here (latest definitions in brackets): public.orders_stamp_entity (0013),
-- public.ai_redact (0056). New: core.number_keys, core.order_counts, core.order_counter and the
-- functions below; columns stock_movements.made_by_push, inventory.listed_by_push,
-- products.listed_by_push; trigger orders_count_record.

-- ---------------------------------------------------------------------------
-- The secret rule's key (one per system, from its settings file)
-- ---------------------------------------------------------------------------
create table core.number_keys (
  kind text primary key check (kind = 'order'),
  key bytea not null check (octet_length(key) = 32),
  key_hash text not null,
  set_at timestamptz not null default now()
);
alter table core.number_keys enable row level security;  -- no policies
revoke all on table core.number_keys from public, anon, authenticated, service_role;

-- The key for order numbers; a database without one refuses to number orders.
create or replace function core.number_key()
returns bytea language plpgsql stable security definer set search_path = core, public as $$
declare
  v bytea := (select key from core.number_keys where kind = 'order');
begin
  if v is null then
    raise exception 'ORDER_NUMBER_KEY_MISSING' using errcode = 'P0001',
      hint = 'ORDER_NUMBER_KEY is missing from this system''s settings file; the runner sets it at start.';
  end if;
  return v;
end;
$$;

-- Sets the key (64 hex characters). Answers 'set' or 'same'. Once orders carry numbers made with a
-- key, another key is refused (their numbers could no longer be decoded, and new ones could clash).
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
  if v_old is not null and exists (select 1 from public.orders where order_number ~ '-[0-9]{12}$') then
    raise exception 'NUMBER_KEY_CHANGED' using errcode = 'P0001',
      hint = 'Orders were numbered with another key: put that key back in the settings file.';
  end if;
  insert into core.number_keys (kind, key, key_hash) values ('order', v_key, v_hash)
  on conflict (kind) do update set key = excluded.key, key_hash = excluded.key_hash, set_at = now();
  return 'set';
end;
$$;

-- ---------------------------------------------------------------------------
-- The permutation: 12 digits <-> 12 digits, keyed
-- ---------------------------------------------------------------------------
-- One Feistel round's value: sha256(key, round, half) as a number below 10^6.
create or replace function core.number_round(p_key bytea, p_round integer, p_half integer)
returns integer language sql immutable strict set search_path = pg_catalog as $$
  select ((('x' || substr(encode(sha256(p_key || int4send(p_round) || int4send(p_half)), 'hex'), 1, 12))::bit(48)::bigint) % 1000000)::integer;
$$;

-- p_value (0 to 10^12 - 1) through 8 rounds; p_back undoes it. A permutation for every key.
create or replace function core.number_permute(p_value bigint, p_back boolean default false, p_key bytea default null)
returns bigint language plpgsql stable security definer set search_path = core, public as $$
declare
  c_m constant integer := 1000000;
  v_key bytea := coalesce(p_key, core.number_key());
  l integer;
  r integer;
  t integer;
  i integer;
begin
  if p_value is null or p_value < 0 or p_value >= 1000000000000 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  l := (p_value / c_m)::integer;
  r := (p_value % c_m)::integer;
  if not p_back then
    for i in 0 .. 7 loop
      t := r;
      r := (l + core.number_round(v_key, i, r)) % c_m;
      l := t;
    end loop;
  else
    for i in reverse 7 .. 0 loop
      t := l;
      l := ((r - core.number_round(v_key, i, l)) % c_m + c_m) % c_m;
      r := t;
    end loop;
  end if;
  return l::bigint * c_m + r;
end;
$$;

-- The number every screen shows for a count and decimal.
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
  return v_prefix || lpad((core.financial_year(p_at) % 100)::text, 2, '0') || '-'
    || lpad(core.number_permute(p_count * 1000 + p_decimal)::text, 12, '0');
end;
$$;

-- An order number back to its count and decimal (Console 2 and the test console only); no row for a
-- number in another shape (numbers from before 0090).
create or replace function core.order_number_decode(p_number text)
returns table (order_count bigint, order_decimal integer) language plpgsql stable security definer set search_path = core, public as $$
declare
  m text[] := regexp_match(coalesce(p_number, ''), '^[A-Za-z]{1,6}[0-9]{2}-([0-9]{12})$');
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

-- ---------------------------------------------------------------------------
-- The hidden count
-- ---------------------------------------------------------------------------
create table core.order_counts (
  order_id uuid primary key references public.orders (id) on delete cascade,
  order_count bigint not null check (order_count >= 0),
  order_decimal smallint not null default 0 check (order_decimal between 0 and 999)
);
create unique index order_counts_slot_idx on core.order_counts (order_count, order_decimal);
alter table core.order_counts enable row level security;  -- no policies
revoke all on table core.order_counts from public, anon, authenticated, service_role;

create table core.order_counter (
  id boolean primary key default true check (id),
  last_value bigint not null default 0 check (last_value >= 0)
);
alter table core.order_counter enable row level security;  -- no policies
revoke all on table core.order_counter from public, anon, authenticated, service_role;

-- Existing orders: counted in the order they were placed, all real (their numbers stay).
insert into core.order_counts (order_id, order_count, order_decimal)
select id, row_number() over (order by created_at, id), 0 from public.orders;
insert into core.order_counter (id, last_value) select true, coalesce(max(order_count), 0) from core.order_counts;

-- The next real order's count (the row lock serialises it; a rolled-back order gives its count back).
create or replace function core.next_order_count()
returns bigint language sql security definer set search_path = core, public as $$
  insert into core.order_counter (id, last_value) values (true, 0) on conflict do nothing;
  update core.order_counter set last_value = last_value + 1 where id returning last_value;
$$;

-- Where an order fitted at p_at goes: the count of the latest real order placed at or before it (0
-- before the first) and the next free decimal (ORDER_DECIMALS_FULL after 999).
create or replace function core.fitted_order_slot(p_at timestamptz)
returns table (order_count bigint, order_decimal integer) language plpgsql security definer set search_path = core, public as $$
declare
  v_count bigint;
  v_dec integer;
begin
  select coalesce(max(c.order_count), 0) into v_count
    from core.order_counts c join public.orders o on o.id = c.order_id
   where c.order_decimal = 0 and o.created_at <= p_at;
  select coalesce(max(c.order_decimal), 0) + 1 into v_dec from core.order_counts c where c.order_count = v_count;
  if v_dec > 999 then
    raise exception 'ORDER_DECIMALS_FULL' using errcode = 'P0001';
  end if;
  order_count := v_count;
  order_decimal := v_dec;
  return next;
end;
$$;

-- orders_stamp_entity (0013) now numbers with the hidden count: a real order takes the next count
-- (decimal 000); with ration.order_fitted on (Console 2 creating an order) it is fitted after the
-- latest real order. An order that brings its number (a restore) keeps it.
create or replace function public.orders_stamp_entity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count bigint;
  v_dec integer;
begin
  select s.brand_id, b.legal_entity_id, public.channel_of(s.kind) into new.brand_id, new.legal_entity_id, new.channel
    from public.stores s join core.brands b on b.id = s.brand_id
   where s.id = new.store_id;
  if new.order_number is null then
    if coalesce(current_setting('ration.order_fitted', true), '') = 'on' then
      select f.order_count, f.order_decimal into v_count, v_dec from core.fitted_order_slot(coalesce(new.created_at, now())) f;
    else
      v_count := core.next_order_count();
      v_dec := 0;
    end if;
    new.order_number := core.order_display_number(new.brand_id, v_count, v_dec, coalesce(new.created_at, now()));
  end if;
  return new;
end;
$$;

-- The count goes with the order (after the insert: it points at the order). Read back from the
-- number itself, so a restored order gets its count again; numbers from before 0090 get none.
create or replace function public.orders_count_record()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.order_number ~ '-[0-9]{12}$' and exists (select 1 from core.number_keys) then
    insert into core.order_counts (order_id, order_count, order_decimal)
    select new.id, d.order_count, d.order_decimal from core.order_number_decode(new.order_number) d
    on conflict do nothing;
  end if;
  return new;
end;
$$;
revoke execute on function public.orders_count_record() from public, anon, authenticated, service_role;
create trigger orders_count_record after insert on public.orders
  for each row execute function public.orders_count_record();

-- ---------------------------------------------------------------------------
-- Deliveries a push makes, and items it lists hidden
-- ---------------------------------------------------------------------------
alter table public.stock_movements add column made_by_push integer;
alter table public.inventory add column listed_by_push integer;
alter table public.products add column listed_by_push integer;
comment on column public.stock_movements.made_by_push is 'A delivery a push made for its own orders (the push number); taken out by its undo.';
comment on column public.inventory.listed_by_push is 'Listed (hidden) by a push for its orders: the store did not list the item in production.';
comment on column public.products.listed_by_push is 'Brought hidden by a push for its orders: a product only the test system had.';

-- The next decimal Influx ID after the latest real delivery at a store at or before p_at
-- (IN-RC01-2611-0012.001, .002, ...); with none before, IN-<code>-<YYMM>-0000.001.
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
   where store_id = p_store_id and influx_id is not null and influx_id !~ '\.[0-9]{3}$' and created_at <= p_at
   order by created_at desc, id desc limit 1;
  v_base := coalesce(v_base, 'IN-' || v_code || '-' || to_char(p_at at time zone 'Asia/Kolkata', 'YYMM') || '-0000');
  select coalesce(max(substr(influx_id, length(v_base) + 2)::integer), 0) + 1 into v_n
    from public.stock_movements where influx_id like v_base || '.___' and substr(influx_id, length(v_base) + 2) ~ '^[0-9]{3}$';
  if v_n > 999 then
    raise exception 'INFLUX_DECIMALS_FULL' using errcode = 'P0001';
  end if;
  return v_base || '.' || lpad(v_n::text, 3, '0');
end;
$$;

revoke execute on function core.number_key(), core.set_number_key(text), core.number_round(bytea, integer, integer),
  core.number_permute(bigint, boolean, bytea), core.order_display_number(uuid, bigint, integer, timestamptz),
  core.order_number_decode(text), core.next_order_count(), core.fitted_order_slot(timestamptz),
  core.fitted_influx_id(uuid, timestamptz)
  from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- ai_redact (0056): the new order numbers are RATION's own too
-- ---------------------------------------------------------------------------
create or replace function public.ai_redact(p_text text)
returns text language plpgsql immutable set search_path = public as $$
declare
  c_sep constant text := '[ -]';
  c_not_after constant text := '(?<![A-Za-z0-9])';
  v_patterns text[] := array[
    -- 1-2 Influx IDs; 3 tickets, invoices, credit notes; 4 orders since 0090 (12 digits);
    -- 5-6 orders per financial year; 7 orders before 0012; 8 purchase orders.
    c_not_after || 'IN-([A-Za-z0-9]{2,10})-([0-9]{4})-([0-9]{4,7})(?![0-9])',
    c_not_after || 'IN' || c_sep || '+([A-Za-z]{1,8})' || c_sep || '?([0-9]{1,3})' || c_sep || '+([0-9]{2}(?:0[1-9]|1[0-2]))' || c_sep || '+([0-9]{1,6})(?![0-9])',
    c_not_after || 'RT([TIC])' || c_sep || '*([0-9]{2})' || c_sep || '*([0-9]{1,7})(?![0-9])',
    c_not_after || 'RT' || c_sep || '*([0-9]{2})' || c_sep || '*([0-9]{4})' || c_sep || '?([0-9]{4})' || c_sep || '?([0-9]{4})(?![0-9])',
    c_not_after || 'RT' || c_sep || '*([0-9]{2})' || c_sep || '+([0-9]{6,7})(?![0-9])',
    c_not_after || 'RT' || c_sep || '*([0-9]{2})([0-9]{7})(?![0-9])',
    c_not_after || 'RT' || c_sep || '*([0-9]{6,7})(?![0-9])',
    c_not_after || 'PO' || c_sep || '*([0-9]{2}(?:0[1-9]|1[0-2]))' || c_sep || '*([0-9]{1,5})(?![0-9])'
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
        when 1 then 'IN-' || upper(m[1]) || '-' || m[2] || '-' || m[3]
        when 2 then 'IN-' || upper(m[1]) || m[2] || '-' || m[3] || '-' || case when length(m[4]) < 4 then lpad(m[4], 4, '0') else m[4] end
        when 3 then 'RT' || upper(m[1]) || m[2] || '-' || lpad(m[3], 7, '0')
        when 4 then 'RT' || m[1] || '-' || m[2] || m[3] || m[4]
        when 5 then 'RT' || m[1] || '-' || lpad(m[2], 7, '0')
        when 6 then 'RT' || m[1] || '-' || m[2]
        when 7 then 'RT' || m[1]
        else 'PO' || m[1] || '-' || lpad(m[2], 5, '0')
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
