-- 0172: stock transfers on the way, confirmed by the receiving store (next-level review point 129,
-- scheduled 5 Dec 2026; transfer build).
--
-- The owner's words: one transfer sheet per trip (many products, sent as one) from a godown or store to
-- another of RATION's places. While on the way the stock is at neither place for ordering: it cannot be
-- ordered until the receiving store's executive confirms it, line by line; a shortfall shows as a gap for
-- an admin, nothing changed by itself. Supplier stock is not part of this (purchase orders and receiving
-- stay as they are).
--
-- 1. Sheets (stock_transfers, TR261200001: TR, YYMM, 5 digits), their lines (stock_transfer_lines) and
--    their log (stock_transfer_events). Sending takes the units out of the sender at once (transfer_out,
--    the sheet's number as the reference); they are then in no store's stock, so no customer can order
--    them anywhere. The batches they left from (code, expiry, cost, arrival: R6, 0165) are kept with the
--    line while on the way (stock_transfer_batches).
-- 2. The receiving store's staff (or an admin) confirm the received quantity of each line: only that
--    quantity comes into their stock (transfer_in), taking the batches it left from, first to expire
--    first. A line received short is a gap: an alert for the admins (console_alerts 'transfer_gap') and
--    the "With gaps" list on Stock > Transfers. Nothing changes by itself.
-- 3. An admin settles a gap with a reason (logged): lost on the way (nothing moves), found after all
--    (the units come into the receiving store, with their batches) or went back to the sender (back into
--    the batches they left from).
-- 4. The old one-product transfer is routed through a one-line sheet: staff_transfer_stock (Stock
--    register's "Send to another location") and a store ticket's "Move to another location"
--    (support_stock_change) now send a sheet that waits for the receiving store, instead of arriving at
--    once (which would let customers order stock that has not arrived).
--
-- Who: admins send (as every admin stock change, 0027, even below what open orders hold); a support agent
-- sends through a store ticket (as before); the receiving location's staff confirm (is_location_staff);
-- admins settle gaps. Store staff see the sheets to and from their locations.
--
-- New: tables public.stock_transfers, public.stock_transfer_lines, public.stock_transfer_batches,
-- public.stock_transfer_events (sequence public.stock_transfer_seq); core.transfer_send,
-- core.transfer_arrive, core.transfer_open_gaps; public.staff_send_transfer, public.staff_confirm_transfer,
-- public.admin_settle_transfer_gap, public.staff_transfers.
-- Replaced (latest definition in brackets): public.staff_transfer_stock (0027),
-- public.support_stock_change (0093).
-- Altered: public.console_alerts (kind check: + transfer_gap; close_reason check: + gap_settled; a unique
-- index for one open gap alert per line).
-- As in 0062: nothing here is callable without a login.

-- ---------------------------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------------------------
create sequence public.stock_transfer_seq;

create table public.stock_transfers (
  id uuid primary key default gen_random_uuid(),
  -- Letters and digits only, as every RATION number since 0111.
  transfer_number text not null unique default ('TR' || to_char(now() at time zone 'Asia/Kolkata', 'YYMM') || lpad(nextval('public.stock_transfer_seq')::text, 5, '0')),
  from_store_id uuid not null references public.stores (id),
  to_store_id uuid not null references public.stores (id),
  -- on_the_way until every line is confirmed by the receiving store.
  status text not null default 'on_the_way' check (status in ('on_the_way', 'received')),
  note text,
  sent_by uuid references public.profiles (id) on delete set null,
  sent_at timestamptz not null default now(),
  received_at timestamptz,
  received_by uuid references public.profiles (id) on delete set null,
  ticket_id uuid references public.support_tickets (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (from_store_id <> to_store_id)
);
create index stock_transfers_status_idx on public.stock_transfers (status, sent_at desc);
create index stock_transfers_from_idx on public.stock_transfers (from_store_id, sent_at desc);
create index stock_transfers_to_idx on public.stock_transfers (to_store_id, sent_at desc);
create trigger stock_transfers_set_updated_at before update on public.stock_transfers for each row execute function public.set_updated_at();

create table public.stock_transfer_lines (
  id uuid primary key default gen_random_uuid(),
  transfer_id uuid not null references public.stock_transfers (id) on delete cascade,
  product_id uuid not null references public.products (id),
  quantity_sent integer not null check (quantity_sent > 0),
  -- What the receiving store counted (null: not confirmed yet). Never more than sent.
  quantity_received integer check (quantity_received >= 0 and quantity_received <= quantity_sent),
  received_by uuid references public.profiles (id) on delete set null,
  received_at timestamptz,
  gap integer generated always as (quantity_sent - quantity_received) stored,
  -- The admin's settling of a gap (a reason always).
  gap_outcome text check (gap_outcome in ('lost', 'found', 'returned')),
  gap_reason text,
  gap_settled_by uuid references public.profiles (id) on delete set null,
  gap_settled_at timestamptz,
  out_movement_id uuid references public.stock_movements (id) on delete set null,
  unique (transfer_id, product_id),
  check ((gap_outcome is null) = (gap_settled_at is null))
);
create index stock_transfer_lines_gap_idx on public.stock_transfer_lines (transfer_id) where gap > 0 and gap_settled_at is null;

-- The batches a line's units left from, while on the way (quantity_left: not yet placed anywhere).
create table public.stock_transfer_batches (
  id uuid primary key default gen_random_uuid(),
  line_id uuid not null references public.stock_transfer_lines (id) on delete cascade,
  from_batch_id uuid references public.stock_batches (id) on delete set null,
  batch_code text,
  expiry_date date,
  received_at timestamptz,
  unit_cost bigint,
  reference text,
  quantity integer not null check (quantity > 0),
  quantity_left integer not null check (quantity_left >= 0)
);
create index stock_transfer_batches_line_idx on public.stock_transfer_batches (line_id);

-- Every step, under the person who took it.
create table public.stock_transfer_events (
  id uuid primary key default gen_random_uuid(),
  transfer_id uuid not null references public.stock_transfers (id) on delete cascade,
  line_id uuid references public.stock_transfer_lines (id) on delete cascade,
  kind text not null check (kind in ('sent', 'received', 'gap_settled')),
  actor_id uuid references public.profiles (id) on delete set null,
  details jsonb not null default '{}',
  created_at timestamptz not null default clock_timestamp()
);
create index stock_transfer_events_transfer_idx on public.stock_transfer_events (transfer_id, created_at);

-- Read: admins, and the staff of either location. Written only through the functions below.
alter table public.stock_transfers enable row level security;
alter table public.stock_transfer_lines enable row level security;
alter table public.stock_transfer_batches enable row level security;
alter table public.stock_transfer_events enable row level security;
create policy "stock_transfers read" on public.stock_transfers for select
  using (public.is_location_staff(from_store_id) or public.is_location_staff(to_store_id));
create policy "stock_transfer_lines read" on public.stock_transfer_lines for select
  using (exists (select 1 from public.stock_transfers t where t.id = transfer_id and (public.is_location_staff(t.from_store_id) or public.is_location_staff(t.to_store_id))));
create policy "stock_transfer_batches read" on public.stock_transfer_batches for select
  using (exists (select 1 from public.stock_transfer_lines l join public.stock_transfers t on t.id = l.transfer_id
                  where l.id = line_id and (public.is_location_staff(t.from_store_id) or public.is_location_staff(t.to_store_id))));
create policy "stock_transfer_events read" on public.stock_transfer_events for select
  using (exists (select 1 from public.stock_transfers t where t.id = transfer_id and (public.is_location_staff(t.from_store_id) or public.is_location_staff(t.to_store_id))));
revoke all on table public.stock_transfers, public.stock_transfer_lines, public.stock_transfer_batches, public.stock_transfer_events from public, anon, authenticated;
grant select on table public.stock_transfers, public.stock_transfer_lines, public.stock_transfer_batches, public.stock_transfer_events to authenticated, service_role;
revoke all on sequence public.stock_transfer_seq from public, anon, authenticated;

comment on table public.stock_transfers is 'Transfer sheets between RATION''s own places (0172): sent as one, on the way (in no store''s stock) until the receiving store confirms each line.';
comment on column public.stock_transfer_lines.gap is 'Sent minus received once confirmed: above 0 is a shortfall an admin settles with a reason.';

-- ---------------------------------------------------------------------------------------------
-- 2. The gap alert (admins)
-- ---------------------------------------------------------------------------------------------
-- transfer build (0172): + transfer_gap. Other builds of the same pause may add kinds too (reconciled at merge).
-- Merge note: keeps 'cash' and 'cash_settled' from 0171 (cash build), which runs first.
alter table public.console_alerts drop constraint console_alerts_kind_check;
alter table public.console_alerts add constraint console_alerts_kind_check
  check (kind in ('low_stock', 'login_codes', 'cold_wait', 'road_map', 'no_rider', 'extra_payment', 'refund_failed', 'b2b_dues', 'cash', 'transfer_gap'));
alter table public.console_alerts drop constraint console_alerts_close_reason_check;
alter table public.console_alerts add constraint console_alerts_close_reason_check
  check (close_reason in ('back_in_stock', 'level_changed', 'seen', 'not_listed', 'order_moved', 'road_map_back', 'rider_assigned',
                          'refund_retried', 'refund_paid', 'refund_done', 'cash_settled', 'gap_settled'));
-- One open gap alert per sheet line.
create unique index console_alerts_open_transfer_gap on public.console_alerts ((details->>'line_id')) where kind = 'transfer_gap' and closed_at is null;

-- ---------------------------------------------------------------------------------------------
-- 3. Sending a sheet
-- ---------------------------------------------------------------------------------------------
-- p_lines: [{product_id, quantity}] (the same product twice is added up). All or nothing: a line the
-- sender cannot give refuses the whole sheet, naming the item. The units leave the sender now
-- (transfer_out), from its batches first to expire first; the batches go with the line.
create or replace function core.transfer_send(p_from uuid, p_to uuid, p_lines jsonb, p_note text, p_actor uuid, p_force boolean)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_number text;
  v_to_name text;
  v_note text := nullif(trim(p_note), '');
  v_line uuid;
  v_out uuid;
  v_units integer := 0;
  v_n integer := 0;
  r record;
begin
  if p_from is null or p_to is null or p_from = p_to then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if (select count(*) from public.stores where id in (p_from, p_to) and kind in ('dark_store', 'godown')) <> 2 then
    raise exception 'NOT_A_RATION_LOCATION' using errcode = 'P0001';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 or jsonb_array_length(p_lines) > 300
     or exists (select 1 from jsonb_array_elements(p_lines) e
                 where jsonb_typeof(e) <> 'object' or coalesce(e->>'product_id', '') !~ '^[0-9a-fA-F-]{36}$'
                    or coalesce(e->>'quantity', '') !~ '^[0-9]{1,6}$' or e->>'quantity' ~ '^0+$') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  -- Only RATION's own items (a shop's own items never stand in a dark store or godown).
  if exists (select 1 from jsonb_array_elements(p_lines) e left join public.products p on p.id = (e->>'product_id')::uuid
              where p.id is null or p.owner_store_id is not null) then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if length(v_note) > 500 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  select name into v_to_name from public.stores where id = p_to;

  insert into public.stock_transfers (from_store_id, to_store_id, note, sent_by)
  values (p_from, p_to, v_note, p_actor)
  returning id, transfer_number into v_id, v_number;

  for r in
    select (e->>'product_id')::uuid as product_id, sum((e->>'quantity')::int)::int as quantity, min(p.name) as name
      from jsonb_array_elements(p_lines) e join public.products p on p.id = (e->>'product_id')::uuid
     group by 1 order by 3, 1
  loop
    insert into public.stock_transfer_lines (transfer_id, product_id, quantity_sent) values (v_id, r.product_id, r.quantity) returning id into v_line;
    begin
      perform public.apply_stock_change(p_from, r.product_id, -r.quantity, 'transfer_out', v_number,
                                        'To ' || v_to_name || coalesce(' · ' || v_note, ''), null, p_force);
    exception when sqlstate 'P0001' then
      -- Said with the item's name: the sheet is refused as a whole.
      if sqlerrm = 'INVALID_QUANTITY' then
        raise exception 'NOT_ENOUGH_STOCK:%', r.name using errcode = 'P0001';
      elsif sqlerrm like 'STOCK_BELOW_RESERVED:%' then
        raise exception 'HELD_FOR_ORDERS:%:%', split_part(sqlerrm, ':', 2), r.name using errcode = 'P0001';
      end if;
      raise;
    end;
    -- The line just written (a loose size's line is its basin's, naming the size).
    select m.id into v_out from public.stock_movements m
     where m.store_id = p_from and m.kind = 'transfer_out' and m.reference = v_number and coalesce(m.size_product_id, m.product_id) = r.product_id
     order by m.created_at desc, m.id desc limit 1;
    update public.stock_transfer_lines set out_movement_id = v_out where id = v_line;
    -- The batches the units left from go with them (R6: code, expiry, cost and first arrival).
    insert into public.stock_transfer_batches (line_id, from_batch_id, batch_code, expiry_date, received_at, unit_cost, reference, quantity, quantity_left)
    select v_line, sb.id, sb.batch_code, sb.expiry_date, sb.received_at, sb.unit_cost, sb.reference, -sum(x.quantity)::int, -sum(x.quantity)::int
      from public.batch_allocations x join public.stock_batches sb on sb.id = x.batch_id
     where x.movement_id = v_out
     group by sb.id, sb.batch_code, sb.expiry_date, sb.received_at, sb.unit_cost, sb.reference
    having -sum(x.quantity) > 0;
    v_units := v_units + r.quantity;
    v_n := v_n + 1;
  end loop;

  insert into public.stock_transfer_events (transfer_id, kind, actor_id, details)
  values (v_id, 'sent', p_actor, jsonb_build_object('lines', v_n, 'units', v_units, 'forced', p_force));
  return v_id;
end;
$$;

-- Units of a line come into a store (p_how 'in': the receiving store, the batches as they left;
-- 'back': the sender, back into the batches they left from). The register line is written without the
-- usual batch choice (ration.batch_skip) and given the line's batches here, first to expire first.
create or replace function core.transfer_arrive(p_line_id uuid, p_store_id uuid, p_quantity integer, p_how text, p_note text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  l public.stock_transfer_lines%rowtype;
  v_number text;
  m public.stock_movements%rowtype;
  v_left integer;
  v_take integer;
  v_new uuid;
  b record;
begin
  select * into l from public.stock_transfer_lines where id = p_line_id;
  select transfer_number into v_number from public.stock_transfers where id = l.transfer_id;
  if p_quantity is null or p_quantity <= 0 then
    return null;
  end if;
  perform set_config('ration.batch_skip', 'on', true);
  perform public.apply_stock_change(p_store_id, l.product_id, p_quantity, 'transfer_in', v_number, p_note, null, false);
  perform set_config('ration.batch_skip', '', true);
  select * into m from public.stock_movements x
   where x.store_id = p_store_id and x.kind = 'transfer_in' and x.reference = v_number and coalesce(x.size_product_id, x.product_id) = l.product_id
   order by x.created_at desc, x.id desc limit 1;
  v_left := m.quantity;
  for b in
    select * from public.stock_transfer_batches where line_id = p_line_id and quantity_left > 0
     order by expiry_date nulls last, received_at, id
     for update
  loop
    exit when v_left <= 0;
    v_take := least(v_left, b.quantity_left);
    if p_how = 'back' and b.from_batch_id is not null and exists (select 1 from public.stock_batches where id = b.from_batch_id) then
      perform public.batch_move(b.from_batch_id, m.id, v_take);
    elsif b.batch_code is not null or b.expiry_date is not null then
      insert into public.stock_batches (store_id, product_id, batch_code, expiry_date, reference, unit_cost, quantity_received, received_at)
      values (p_store_id, m.product_id, b.batch_code, b.expiry_date, b.reference, b.unit_cost, v_take, coalesce(b.received_at, m.created_at))
      returning id into v_new;
      perform public.batch_move(v_new, m.id, v_take);
    else
      perform public.batch_move(public.stock_pool(p_store_id, m.product_id), m.id, v_take);
    end if;
    update public.stock_transfer_batches set quantity_left = quantity_left - v_take where id = b.id;
    v_left := v_left - v_take;
  end loop;
  if v_left > 0 then
    perform public.batch_move(public.stock_pool(p_store_id, m.product_id), m.id, v_left);
  end if;
  return m.id;
end;
$$;

-- Admins: a sheet of many products from one RATION place to another. Admins' stock changes apply even
-- below what open orders hold (0027); the Console shows what is held before sending.
create or replace function public.staff_send_transfer(p_from_store uuid, p_to_store uuid, p_lines jsonb, p_note text default null)
returns uuid language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return core.transfer_send(p_from_store, p_to_store, p_lines, p_note, auth.uid(), true);
end;
$$;

-- As 0027, routed through a one-line sheet (transfer build, 0172): the units are on the way until the
-- receiving store confirms them. Returns the sheet.
create or replace function public.staff_transfer_stock(p_from_store uuid, p_to_store uuid, p_product_id uuid, p_quantity integer, p_note text default null)
returns uuid language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_from_store = p_to_store or p_quantity is null or p_quantity <= 0 or p_product_id is null then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  return core.transfer_send(p_from_store, p_to_store, jsonb_build_array(jsonb_build_object('product_id', p_product_id, 'quantity', p_quantity)),
                            p_note, auth.uid(), true);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 4. Confirming receipt, line by line
-- ---------------------------------------------------------------------------------------------
-- The receiving location's staff (or an admin). p_lines: [{line_id, received}], some or all of the
-- sheet's lines not yet confirmed; received 0 to sent. A line received short opens a gap alert for the
-- admins; nothing else changes. The sheet is received once every line is confirmed.
create or replace function public.staff_confirm_transfer(p_transfer_id uuid, p_lines jsonb, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  t public.stock_transfers%rowtype;
  l public.stock_transfer_lines%rowtype;
  v_from text;
  v_note text := nullif(trim(p_note), '');
  v_got integer;
  v_done integer := 0;
  v_gaps integer := 0;
  e jsonb;
begin
  select * into t from public.stock_transfers where id = p_transfer_id for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if not (public.is_admin() or (public.current_role() = 'store_staff' and public.is_location_staff(t.to_store_id))) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if t.status <> 'on_the_way' then
    raise exception 'ALREADY_RECEIVED' using errcode = 'P0001';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0
     or exists (select 1 from jsonb_array_elements(p_lines) x
                 where jsonb_typeof(x) <> 'object' or coalesce(x->>'line_id', '') !~ '^[0-9a-fA-F-]{36}$' or coalesce(x->>'received', '') !~ '^[0-9]{1,6}$')
     or (select count(distinct x->>'line_id') from jsonb_array_elements(p_lines) x) <> jsonb_array_length(p_lines)
     or length(v_note) > 500 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  select name into v_from from public.stores where id = t.from_store_id;

  for e in select * from jsonb_array_elements(p_lines)
  loop
    select * into l from public.stock_transfer_lines where id = (e->>'line_id')::uuid and transfer_id = t.id for update;
    if not found then
      raise exception 'NOT_FOUND' using errcode = 'P0001';
    end if;
    if l.quantity_received is not null then
      raise exception 'ALREADY_CONFIRMED' using errcode = 'P0001';
    end if;
    v_got := (e->>'received')::int;
    if v_got > l.quantity_sent then
      raise exception 'MORE_THAN_SENT:%', l.quantity_sent using errcode = 'P0001';
    end if;
    perform core.transfer_arrive(l.id, t.to_store_id, v_got, 'in', 'From ' || v_from || coalesce(' · ' || v_note, ''));
    update public.stock_transfer_lines set quantity_received = v_got, received_by = auth.uid(), received_at = now() where id = l.id;
    insert into public.stock_transfer_events (transfer_id, line_id, kind, actor_id, details)
    values (t.id, l.id, 'received', auth.uid(), jsonb_strip_nulls(jsonb_build_object('sent', l.quantity_sent, 'received', v_got, 'note', v_note)));
    if v_got < l.quantity_sent then
      insert into public.console_alerts (kind, store_id, product_id, details)
      values ('transfer_gap', t.to_store_id, l.product_id,
              jsonb_build_object('transfer_id', t.id, 'transfer_number', t.transfer_number, 'line_id', l.id,
                                 'from_store_id', t.from_store_id, 'from', v_from, 'sent', l.quantity_sent, 'received', v_got, 'gap', l.quantity_sent - v_got))
      on conflict do nothing;
      v_gaps := v_gaps + 1;
    end if;
    v_done := v_done + 1;
  end loop;

  if not exists (select 1 from public.stock_transfer_lines where transfer_id = t.id and quantity_received is null) then
    update public.stock_transfers set status = 'received', received_at = now(), received_by = auth.uid() where id = t.id;
    t.status := 'received';
  end if;
  return jsonb_build_object('confirmed', v_done, 'gaps', v_gaps, 'status', t.status);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 5. Settling a gap (admins, with a reason)
-- ---------------------------------------------------------------------------------------------
-- lost: lost or damaged on the way, nothing moves (the units left the sender when it was sent);
-- found: the units turned up at the receiving store after all (they come into its stock);
-- returned: they went back to the sender (back into the batches they left from).
create or replace function public.admin_settle_transfer_gap(p_line_id uuid, p_outcome text, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare
  l public.stock_transfer_lines%rowtype;
  t public.stock_transfers%rowtype;
  v_reason text := nullif(trim(p_reason), '');
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_outcome is null or p_outcome not in ('lost', 'found', 'returned') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if v_reason is null or length(v_reason) < 3 or length(v_reason) > 500 then
    raise exception 'REASON_REQUIRED' using errcode = 'P0001';
  end if;
  select * into l from public.stock_transfer_lines where id = p_line_id for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if coalesce(l.gap, 0) <= 0 or l.gap_settled_at is not null then
    raise exception 'NO_GAP' using errcode = 'P0001';
  end if;
  select * into t from public.stock_transfers where id = l.transfer_id;
  if p_outcome = 'found' then
    perform core.transfer_arrive(l.id, t.to_store_id, l.gap, 'in', 'Gap settled, found: ' || v_reason);
  elsif p_outcome = 'returned' then
    perform core.transfer_arrive(l.id, t.from_store_id, l.gap, 'back', 'Gap settled, back from ' || (select name from public.stores where id = t.to_store_id) || ': ' || v_reason);
  end if;
  -- Nothing is left on the way for this line.
  update public.stock_transfer_batches set quantity_left = 0 where line_id = l.id and quantity_left > 0;
  update public.stock_transfer_lines set gap_outcome = p_outcome, gap_reason = v_reason, gap_settled_by = auth.uid(), gap_settled_at = now() where id = l.id;
  update public.console_alerts set closed_at = now(), close_reason = 'gap_settled', seen_by = coalesce(seen_by, auth.uid()), seen_at = coalesce(seen_at, now())
   where kind = 'transfer_gap' and closed_at is null and details->>'line_id' = l.id::text;
  insert into public.stock_transfer_events (transfer_id, line_id, kind, actor_id, details)
  values (t.id, l.id, 'gap_settled', auth.uid(), jsonb_build_object('outcome', p_outcome, 'gap', l.gap, 'reason', v_reason));
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 6. The lists (Stock > Transfers)
-- ---------------------------------------------------------------------------------------------
-- Open gaps: lines received short and not settled (the "With gaps" list; "Needs you today" can read it).
create or replace function core.transfer_open_gaps()
returns table (transfer_id uuid, transfer_number text, line_id uuid, from_store_id uuid, to_store_id uuid, product_id uuid,
               sent integer, received integer, gap integer, received_at timestamptz)
language sql stable security definer set search_path = public as $$
  select t.id, t.transfer_number, l.id, t.from_store_id, t.to_store_id, l.product_id, l.quantity_sent, l.quantity_received, l.gap, l.received_at
    from public.stock_transfer_lines l join public.stock_transfers t on t.id = l.transfer_id
   where l.gap > 0 and l.gap_settled_at is null
   order by l.received_at, l.id;
$$;

-- p_view: on_the_way (oldest first), received, gaps (a line short and not settled), all. Admins see
-- every sheet; store staff the sheets to and from their locations. p_store_id: from or to that place.
create or replace function public.staff_transfers(p_view text default 'on_the_way', p_store_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_admin boolean := public.is_admin();
begin
  if not (v_admin or public.current_role() = 'store_staff') then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if coalesce(p_view, '') not in ('on_the_way', 'received', 'gaps', 'all') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  return coalesce((
    select jsonb_agg(x.j order by x.k1, x.k2 desc)
      from (
        select case when p_view = 'on_the_way' then extract(epoch from t.sent_at) else -extract(epoch from t.sent_at) end as k1, t.transfer_number as k2,
               jsonb_build_object(
                 'id', t.id, 'transfer_number', t.transfer_number, 'status', t.status, 'note', t.note,
                 'from', jsonb_build_object('id', f.id, 'code', f.code, 'name', f.name, 'kind', f.kind),
                 'to', jsonb_build_object('id', d.id, 'code', d.code, 'name', d.name, 'kind', d.kind),
                 'sent_at', t.sent_at, 'sent_by', (select full_name from public.profiles where id = t.sent_by),
                 'received_at', t.received_at, 'received_by', (select full_name from public.profiles where id = t.received_by),
                 'ticket_number', (select ticket_number from public.support_tickets where id = t.ticket_id),
                 'can_confirm', t.status = 'on_the_way' and (v_admin or public.is_location_staff(t.to_store_id)),
                 'can_settle', v_admin,
                 'lines', (select jsonb_agg(jsonb_build_object(
                             'id', l.id, 'product_id', l.product_id, 'name', p.name, 'unit_label', p.unit_label, 'item_code', p.item_code,
                             'sent', l.quantity_sent, 'received', l.quantity_received, 'gap', l.gap,
                             'received_at', l.received_at, 'received_by', (select full_name from public.profiles where id = l.received_by),
                             'gap_outcome', l.gap_outcome, 'gap_reason', l.gap_reason, 'gap_settled_at', l.gap_settled_at,
                             'gap_settled_by', (select full_name from public.profiles where id = l.gap_settled_by),
                             'batches', (select coalesce(jsonb_agg(jsonb_build_object('batch_code', b.batch_code, 'expiry_date', b.expiry_date, 'quantity', b.quantity, 'on_the_way', b.quantity_left)
                                                                   order by b.expiry_date nulls last, b.received_at), '[]'::jsonb)
                                           from public.stock_transfer_batches b where b.line_id = l.id))
                             order by p.name, l.id)
                             from public.stock_transfer_lines l join public.products p on p.id = l.product_id where l.transfer_id = t.id),
                 'units_sent', (select coalesce(sum(quantity_sent), 0) from public.stock_transfer_lines where transfer_id = t.id),
                 'units_received', (select coalesce(sum(quantity_received), 0) from public.stock_transfer_lines where transfer_id = t.id),
                 'open_gaps', (select count(*) from public.stock_transfer_lines where transfer_id = t.id and gap > 0 and gap_settled_at is null),
                 'log', (select coalesce(jsonb_agg(jsonb_build_object('kind', e.kind, 'at', e.created_at, 'by', (select full_name from public.profiles where id = e.actor_id),
                                                                      'item', (select p.name from public.stock_transfer_lines l join public.products p on p.id = l.product_id where l.id = e.line_id),
                                                                      'details', e.details) order by e.created_at), '[]'::jsonb)
                           from public.stock_transfer_events e where e.transfer_id = t.id)) as j
          from public.stock_transfers t
          join public.stores f on f.id = t.from_store_id
          join public.stores d on d.id = t.to_store_id
         where (v_admin or public.is_location_staff(t.from_store_id) or public.is_location_staff(t.to_store_id))
           and (p_store_id is null or t.from_store_id = p_store_id or t.to_store_id = p_store_id)
           and case p_view
                 when 'on_the_way' then t.status = 'on_the_way'
                 when 'received' then t.status = 'received'
                 when 'gaps' then exists (select 1 from public.stock_transfer_lines l where l.transfer_id = t.id and l.gap > 0 and l.gap_settled_at is null)
                 else true end
         order by t.sent_at desc
         limit 200) x), '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 7. A store ticket's "Move to another location" sends a one-line sheet
-- ---------------------------------------------------------------------------------------------
-- As 0093, except the transfer: a one-line sheet from the ticket's location (the units leave now and
-- arrive when the receiving store confirms them), with the ticket on the sheet and on its stock line.
create or replace function public.support_stock_change(p_ticket_id uuid, p_product_id uuid, p_kind text, p_quantity integer, p_note text default null,
                                                       p_reference text default null, p_unit_cost bigint default null, p_to_store uuid default null, p_force boolean default false,
                                                       p_arrived_cold boolean default null)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_ticket public.support_tickets%rowtype;
  v_after integer;
  v_ref text;
  v_note text;
  v_product text;
  v_force boolean;
  v_cold text;
  v_sheet uuid;
  v_number text;
begin
  perform public.require_support();
  select * into v_ticket from public.support_tickets where id = p_ticket_id for update;
  if not found then
    raise exception 'TICKET_NOT_FOUND' using errcode = 'P0001';
  end if;
  if v_ticket.status in ('resolved', 'closed') then
    raise exception 'TICKET_CLOSED' using errcode = 'P0001';
  end if;
  if v_ticket.assignee_id is distinct from auth.uid() and not public.is_admin() then
    raise exception 'NOT_ASSIGNED' using errcode = 'P0001';
  end if;
  if v_ticket.store_id is null or (select kind from public.stores where id = v_ticket.store_id) not in ('dark_store', 'godown') then
    raise exception 'NOT_A_RATION_LOCATION' using errcode = 'P0001';
  end if;
  if p_kind = 'count' then
    raise exception 'USE_STOCK_LEFT' using errcode = 'P0001';
  end if;
  if p_kind not in ('intake', 'return', 'outtake', 'damage', 'transfer') or p_quantity is null or p_quantity <= 0
     or (nullif(trim(p_note), '') is null and not public.is_admin()) then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  select name || ' ' || unit_label, cold_chain into v_product, v_cold from public.products where id = p_product_id;
  if v_product is null then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  v_ref := v_ticket.ticket_number || coalesce(' · ' || nullif(trim(p_reference), ''), '');
  v_note := coalesce(nullif(trim(p_note), ''), 'Changed by an admin');
  v_force := p_force or public.is_admin();

  -- Cold chain (0088): a cold item's goods in must say whether they arrived cold.
  if p_kind = 'intake' and v_cold is not null then
    if p_arrived_cold is null then
      raise exception 'ARRIVED_COLD_ASK' using errcode = 'P0001';
    end if;
    insert into public.cold_intake_checks (store_id, product_id, quantity, arrived_cold, source, reference, checked_by)
    values (v_ticket.store_id, p_product_id, p_quantity, p_arrived_cold, 'ticket', v_ref, auth.uid());
    if not p_arrived_cold then
      v_after := coalesce((select quantity from public.inventory where store_id = v_ticket.store_id and product_id = p_product_id), 0);
      perform public.support_log(p_ticket_id, 'stock_refused', jsonb_strip_nulls(jsonb_build_object(
        'product_id', p_product_id, 'product', v_product, 'kind', p_kind, 'quantity', p_quantity, 'cold', v_cold,
        'stock_after', v_after, 'reference', nullif(trim(p_reference), ''), 'why', 'not_cold')));
      insert into public.support_messages (ticket_id, author_id, author_kind, body, internal)
      values (p_ticket_id, auth.uid(), 'system',
              format('Stock refused: %s × %s did not arrive cold (%s), so nothing entered stock (%s). Stock still %s. Ask the supplier to replace it.',
                     p_quantity, v_product, case v_cold when 'frozen' then 'frozen item' else 'chilled item' end, v_note, v_after), true);
      return v_after;
    end if;
  end if;

  perform set_config('ration.stock_ticket', p_ticket_id::text, true);
  if p_kind = 'transfer' then
    if p_to_store is null or p_to_store = v_ticket.store_id or (select kind from public.stores where id = p_to_store) not in ('dark_store', 'godown') then
      raise exception 'NOT_A_RATION_LOCATION' using errcode = 'P0001';
    end if;
    -- transfer build (0172): a one-line sheet, on the way until the receiving store confirms it.
    v_sheet := core.transfer_send(v_ticket.store_id, p_to_store, jsonb_build_array(jsonb_build_object('product_id', p_product_id, 'quantity', p_quantity)),
                                  v_ref || ': ' || v_note, auth.uid(), v_force);
    update public.stock_transfers set ticket_id = p_ticket_id where id = v_sheet returning transfer_number into v_number;
    v_after := coalesce((select quantity from public.inventory where store_id = v_ticket.store_id and product_id = p_product_id), 0);
  else
    v_after := public.apply_stock_change(v_ticket.store_id, p_product_id,
      case when p_kind in ('intake', 'return') then p_quantity else -p_quantity end,
      p_kind, v_ref, v_note, case when p_kind = 'intake' and public.is_admin() then p_unit_cost end, v_force);
  end if;
  perform set_config('ration.stock_ticket', '', true);

  perform public.support_log(p_ticket_id, 'stock_change', jsonb_strip_nulls(jsonb_build_object(
    'product_id', p_product_id, 'product', v_product, 'kind', p_kind, 'quantity', p_quantity, 'to_store', p_to_store,
    'stock_after', v_after, 'forced', nullif(p_force, false), 'reference', nullif(trim(p_reference), ''),
    'transfer_id', v_sheet, 'transfer_number', v_number,
    'arrived_cold', case when p_kind = 'intake' and v_cold is not null then true end)));
  insert into public.support_messages (ticket_id, author_id, author_kind, body, internal)
  values (p_ticket_id, auth.uid(), 'system',
          case when p_kind = 'transfer' then
            format('Stock sent: %s × %s to %s on transfer sheet %s (%s). It is on the way until the staff there confirm it. Stock here now %s.',
                   p_quantity, v_product, (select name from public.stores where id = p_to_store), v_number, v_note, v_after)
          else
            format('Stock %s: %s × %s (%s%s). Stock now %s.', replace(p_kind, '_', ' '), p_quantity, v_product, v_note,
                   case when p_kind = 'intake' and v_cold is not null then ', arrived cold' else '' end, v_after)
          end, true);
  return v_after;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------------------------
revoke execute on function core.transfer_send(uuid, uuid, jsonb, text, uuid, boolean), core.transfer_arrive(uuid, uuid, integer, text, text),
  core.transfer_open_gaps() from public, anon, authenticated, service_role;
revoke execute on function public.staff_send_transfer(uuid, uuid, jsonb, text), public.staff_transfer_stock(uuid, uuid, uuid, integer, text),
  public.staff_confirm_transfer(uuid, jsonb, text), public.admin_settle_transfer_gap(uuid, text, text), public.staff_transfers(text, uuid),
  public.support_stock_change(uuid, uuid, text, integer, text, text, bigint, uuid, boolean, boolean)
  from public, anon;
grant execute on function public.staff_send_transfer(uuid, uuid, jsonb, text), public.staff_transfer_stock(uuid, uuid, uuid, integer, text),
  public.staff_confirm_transfer(uuid, jsonb, text), public.admin_settle_transfer_gap(uuid, text, text), public.staff_transfers(text, uuid),
  public.support_stock_change(uuid, uuid, text, integer, text, text, bigint, uuid, boolean, boolean)
  to authenticated, service_role;
