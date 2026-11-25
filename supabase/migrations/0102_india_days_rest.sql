-- 0102: The rules that still counted world-time days count India days too (decided 25 Nov 2026, loose
-- end 7 of the second pause builds; 0094 moved the reports). The database's own day is world time
-- (UTC), so between midnight and 5:30 am India time current_date was still yesterday: milk that
-- expired yesterday could be picked for a late-night order (food safety, FSSAI). "Today" is now
-- core.ist_today() and a day or month starts at midnight India time, core.ist_day_start() (both 0085).
--
-- Replaced, each from its latest definition, with only the day arithmetic changed:
-- * Expiry and freshness: packer_pick_list (0088: which batches break the freshness promise),
--   product_details (0072: the basin's best-before date, today or later), product_freshness (0041:
--   "fresh until"), stock_check_priorities (0036: expiring within 7 days) and the stock trigger
--   stock_movements_batches (0052: order lines take batches that keep the promise first, and record a
--   breach when none is left).
-- * Batch labels: a delivery without a batch code is labelled "Received <India date>"
--   (stock_movements_batches).
-- * The monthly AI budget counts India months (ai_begin_checks, 0053). Its daily allowance stays
--   the last 24 hours, as before (a rolling window, not a world-time day).
-- * A rostered rider's limits in a slot work out the slot's length on India's date
--   (core.rider_slot_limits, 0068; a slot's length is the same every day, so its answer is too).
-- * The current CIN, GSTIN and FSSAI number on the legal, about and contact pages
--   (company_details, 0075): a registration valid from today (India) shows from midnight.
-- Grants stay as they were (create or replace keeps them); all are security definer, so they may
-- call core.ist_today() and core.ist_day_start().
-- Tests: supabase/tests/ist-days-rest.sql (each rule with the world's day as at 23:30 and at 00:30
-- India time).

-- Expiry and freshness -------------------------------------------------------------------------------

-- The packer's pick list: a batch breaks the freshness promise by India's date.
-- public.packer_pick_list: latest was 0088_store_ops.sql.
create or replace function public.packer_pick_list(p_order_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  o public.orders%rowtype;
  v_kind text;
begin
  select * into o from public.orders where id = p_order_id;
  if not found then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
  end if;
  if not public.is_location_staff(o.store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  v_kind := (select kind from public.stores where id = o.store_id);
  return jsonb_build_object(
    'order_id', o.id, 'order_number', o.order_number, 'status', o.status, 'store_id', o.store_id, 'store_kind', v_kind,
    'substitution_pref', coalesce(o.substitution_pref, '{"mode": "call_me", "max_price_increase_pct": 10, "same_brand_only": false}'::jsonb),
    'lines', coalesce((
      select jsonb_agg(jsonb_build_object(
               'order_item_id', l.id, 'product_id', l.product_id, 'name', l.name, 'unit_label', l.unit_label, 'quantity', l.quantity,
               'item_code', l.item_code, 'barcode', l.barcode, 'bin', l.bin, 'in_stock', l.in_stock, 'reserved', l.reserved,
               'substitute_for', l.substitute_for, 'batches', l.batches,
               'weigh', case when l.basin_id is not null then 'Weigh ' || l.unit_label || ' from the basin' end,
               'cold', l.cold_chain)
             order by l.cold_chain is not null, l.cold_chain, l.bin is null, l.bin, l.name)
        from (select i.id, i.product_id, i.name, i.unit_label, i.quantity, i.substitute_for, p.item_code, p.barcode, p.cold_chain,
                     coalesce(inv.bin, binv.bin) as bin, ls.basin_product_id as basin_id,
                     coalesce(inv.quantity, 0) as in_stock, coalesce(inv.reserved, 0) as reserved,
                     coalesce((select jsonb_agg(jsonb_build_object('batch_id', b.id, 'batch_code', b.batch_code, 'expiry_date', b.expiry_date,
                                                                   'quantity_left', b.quantity_left, 'breaks_freshness', b.breaks)
                                                order by b.breaks, b.expiry_date nulls last, b.received_at, b.id)
                                 from (select sb.*, (f.days is not null and sb.expiry_date is not null and sb.expiry_date < core.ist_today() + f.days) as breaks
                                         from public.stock_batches sb
                                         left join lateral (select case when v_kind in ('dark_store', 'godown') then public.product_freshness_days(i.product_id) end as days) f on true
                                        where sb.store_id = o.store_id and sb.product_id = coalesce(ls.basin_product_id, i.product_id) and sb.status = 'active' and sb.quantity_left > 0
                                        order by breaks, sb.expiry_date nulls last, sb.received_at, sb.id
                                        limit 3) b), '[]'::jsonb) as batches
                from public.order_items i
                join public.products p on p.id = i.product_id
                left join lateral public.loose_size_of(i.product_id) ls on true
                left join public.inventory inv on inv.store_id = o.store_id and inv.product_id = i.product_id
                left join public.inventory binv on binv.store_id = o.store_id and binv.product_id = ls.basin_product_id
               where i.order_id = o.id and i.quantity > 0) l), '[]'::jsonb));
end;
$$;


-- The product page: the basin's best-before date is today (India) or later.
-- public.product_details: latest was 0072_sizes_and_basin_stock.sql.
create or replace function public.product_details(p_store_id uuid, p_product_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'kind', case when g.kind = 'loose' or p.packed_by = 'we_pack' then 'loose'
                 when coalesce(p.packed_by, case when p.brand_id is not null then 'brand' end) in ('brand', 'supplier') then 'packed' end,
    'packed_by', coalesce(p.packed_by, case when g.kind = 'loose' then 'we_pack' when p.brand_id is not null then 'brand' end),
    'manufacturer', p.manufacturer, 'manufacturer_address', p.manufacturer_address, 'country_of_origin', p.country_of_origin,
    'net_quantity', p.unit_label, 'best_before', p.best_before, 'customer_care', p.customer_care,
    'basin_best_before', case when g.kind = 'loose' then
       (select min(sb.expiry_date) from public.stock_batches sb
         where sb.store_id = p_store_id and sb.product_id = g.basin_product_id and sb.status = 'active' and sb.quantity_left > 0
           and sb.expiry_date is not null and sb.expiry_date >= core.ist_today()) end,
    'store_fssai', coalesce(s.fssai_number, public.company_details() ->> 'fssai'))
  from public.products p
  left join public.product_groups g on g.id = p.group_id
  left join public.stores s on s.id = p_store_id
  where p.id = p_product_id and p.is_active and not p.is_basin
    -- A B2B shop's items only after login and a GSTIN (0099; kept when this India-day version replaced it).
    and (p_store_id is null or public.can_see_store(p_store_id))
    and (p.owner_store_id is null or public.can_see_store(p.owner_store_id));
$$;


-- The product page: "fresh until", counted from India's date.
-- public.product_freshness: latest was 0041_usp.sql.
create or replace function public.product_freshness(p_store_id uuid, p_product_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_days integer;
begin
  if (select kind from public.stores where id = p_store_id) not in ('dark_store', 'godown') then
    return null;
  end if;
  v_days := public.product_freshness_days(p_product_id);
  if v_days is null then
    return null;
  end if;
  return jsonb_build_object('days', v_days,
    'fresh_until', (select min(b.expiry_date) from public.stock_batches b
                     where b.store_id = p_store_id and b.product_id = p_product_id and b.status = 'active' and b.quantity_left > 0
                       and b.expiry_date >= core.ist_today() + v_days));
end;
$$;


-- Items to count first: "expiring" is within 7 days of India's date.
-- public.stock_check_priorities: latest was 0036_store_accuracy.sql.
create or replace function public.stock_check_priorities(p_store_id uuid, p_limit integer default 50)
returns table (product_id uuid, item_code text, name text, unit_label text, bin text, quantity integer, score numeric,
               cant_find integer, corrections integer, moves_7d integer, days_since_count integer, expiring integer)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_location_staff(p_store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return query
  with f as (
    select x.product_id, count(*)::int as n from public.pick_failures x
     where x.store_id = p_store_id and x.resolved_at is null group by x.product_id
  ), m as (
    select x.product_id,
           count(*) filter (where x.kind in ('count', 'adjustment') and x.created_at > now() - interval '30 days')::int as corrections,
           count(*) filter (where x.created_at > now() - interval '7 days')::int as moves,
           max(x.created_at) filter (where x.kind = 'count') as last_count
      from public.stock_movements x where x.store_id = p_store_id group by x.product_id
  ), e as (
    select b.product_id, sum(b.quantity_left)::int as n from public.stock_batches b
     where b.store_id = p_store_id and b.status = 'active' and b.quantity_left > 0 and b.expiry_date <= core.ist_today() + 7 group by b.product_id
  ), s as (
    select i.product_id, i.bin, i.quantity,
           coalesce(f.n, 0) as cant_find, coalesce(m.corrections, 0) as corrections, coalesce(m.moves, 0) as moves,
           coalesce(extract(day from now() - m.last_count)::int, 999) as days_since, coalesce(e.n, 0) as expiring
      from public.inventory i
      left join f on f.product_id = i.product_id left join m on m.product_id = i.product_id left join e on e.product_id = i.product_id
     where i.store_id = p_store_id and (i.quantity > 0 or f.n > 0)
  )
  select s.product_id, p.item_code, p.name, p.unit_label, s.bin, s.quantity,
         (s.cant_find * 10 + s.corrections * 3 + least(s.moves, 30) * 0.5 + least(s.days_since, 60) * 0.2 + case when s.expiring > 0 then 5 else 0 end)::numeric as score,
         s.cant_find, s.corrections, s.moves, nullif(s.days_since, 999), s.expiring
    from s join public.products p on p.id = s.product_id
   order by 7 desc, p.name
   limit greatest(1, least(coalesce(p_limit, 50), 500));
end;
$$;


-- Stock lines and batches: the "Received <date>" label is the India date of the delivery, and order
-- lines put batches that break the freshness promise (by India's date) last.
-- public.stock_movements_batches (trigger stock_movements_batches on public.stock_movements): latest was 0052_stock_rules.sql.
create or replace function public.stock_movements_batches()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_batch uuid := nullif(current_setting('ration.batch_id', true), '')::uuid;
  v_code text := nullif(trim(current_setting('ration.batch_code', true)), '');
  v_expiry date := nullif(current_setting('ration.batch_expiry', true), '')::date;
  v_left integer;
  v_take integer;
  v_days integer;
  b record;
  a record;
begin
  -- core.stock_line_insert_at allocates the line itself.
  if current_setting('ration.batch_skip', true) = 'on' then
    return null;
  end if;
  if new.quantity > 0 then
    v_left := new.quantity;
    if v_batch is null and new.kind in ('intake', 'opening') then
      insert into public.stock_batches (store_id, product_id, batch_code, expiry_date, reference, unit_cost, quantity_received, received_at, source_movement_id)
      values (new.store_id, new.product_id,
              case when v_code is not null then v_code when v_expiry is not null then 'Received ' || to_char(new.created_at at time zone 'Asia/Kolkata', 'YYYY-MM-DD') end,
              v_expiry, new.reference, new.unit_cost, new.quantity, new.created_at, new.id)
      returning id into v_batch;
      perform public.batch_move(v_batch, new.id, new.quantity);
      return null;
    end if;
    if v_batch is null and new.kind in ('return', 'failed_return', 'missing_return') and new.reference is not null then
      for a in
        select x.batch_id, -sum(x.quantity)::int as taken
          from public.batch_allocations x join public.stock_movements m on m.id = x.movement_id
         where m.reference = new.reference and m.store_id = new.store_id and m.product_id = new.product_id and m.id <> new.id
         group by x.batch_id having -sum(x.quantity) > 0
         order by max(x.created_at) desc
      loop
        exit when v_left <= 0;
        v_take := least(v_left, a.taken);
        perform public.batch_move(a.batch_id, new.id, v_take);
        v_left := v_left - v_take;
      end loop;
    end if;
    if v_left > 0 then
      perform public.batch_move(coalesce(v_batch, public.stock_pool(new.store_id, new.product_id)), new.id, v_left);
    end if;
    return null;
  end if;

  -- Out: the named batch first, then active batches, first to expire first (no expiry last, then
  -- oldest delivery first). Order lines put batches that would break the freshness promise last.
  if new.kind = 'sale' and (select kind from public.stores where id = new.store_id) in ('dark_store', 'godown') then
    v_days := public.product_freshness_days(new.product_id);
  end if;
  v_left := -new.quantity;
  for b in
    select id, quantity_left, expiry_date from public.stock_batches
     where store_id = new.store_id and product_id = new.product_id and quantity_left > 0
       and (id = v_batch or status = 'active')
     order by (id = v_batch) desc,
              (v_days is not null and expiry_date is not null and expiry_date < core.ist_today() + v_days),
              expiry_date nulls last, received_at, id
     for update
  loop
    exit when v_left <= 0;
    v_take := least(v_left, b.quantity_left);
    perform public.batch_move(b.id, new.id, -v_take);
    if v_days is not null and b.expiry_date is not null and b.expiry_date < core.ist_today() + v_days then
      insert into public.freshness_breaches (movement_id, store_id, product_id, reference, batch_id, expiry_date, promised_days, quantity)
      values (new.id, new.store_id, new.product_id, new.reference, b.id, b.expiry_date, v_days, v_take);
    end if;
    v_left := v_left - v_take;
  end loop;
  return null;
end;
$$;


-- The monthly AI budget ----------------------------------------------------------------------------

-- A feature's spend this month counts from midnight India time on the 1st.
-- public.ai_begin_checks: latest was 0053_shopping_assistant.sql.
create or replace function public.ai_begin_checks(p_feature text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  f public.ai_features%rowtype;
  v_spent numeric;
  v_today integer;
  v_minute integer;
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  select * into f from public.ai_features where key = p_feature;
  if not found or f.mode = 'off' or (f.mode = 'admins_only' and not public.is_admin()) then
    raise exception 'AI_OFF' using errcode = 'P0001';
  end if;
  v_spent := (select coalesce(sum(cost_usd), 0) from public.ai_recommendations
               where feature = p_feature and created_at >= core.ist_day_start(date_trunc('month', core.ist_today())::date));
  if f.monthly_budget_usd <= 0 or v_spent >= f.monthly_budget_usd then
    raise exception 'AI_BUDGET_REACHED' using errcode = 'P0001';
  end if;
  select count(*), count(*) filter (where created_at >= now() - interval '1 minute') into v_today, v_minute
    from public.ai_recommendations
   where requested_by = auth.uid() and feature = p_feature and created_at >= now() - interval '1 day';
  if v_minute >= 12 then
    raise exception 'AI_TOO_FAST' using errcode = 'P0001';
  end if;
  if v_today >= (case when public.is_support() then greatest(coalesce(f.daily_allowance, 30), 200) else coalesce(f.daily_allowance, 30) end) then
    raise exception 'AI_LIMIT_REACHED' using errcode = 'P0001';
  end if;
  return jsonb_build_object('model', f.model, 'mode', f.mode, 'route', to_jsonb(f.route),
                            'local_model', f.local_model, 'gemini_model', f.gemini_model);
end;
$$;


-- Rider slot limits --------------------------------------------------------------------------------

-- core.rider_slot_limits: latest was 0068_two_day_delivery.sql.
create or replace function core.rider_slot_limits(p_rider_id uuid, p_window_id uuid, out vehicle_type text, out max_kg numeric, out max_drops integer)
language sql stable security definer set search_path = public as $$
  select w.vehicle_type, core.vehicle_max_kg(w.vehicle_type), core.vehicle_drops(w.vehicle_type, (core.shift_times(p_window_id, core.ist_today())).hours)
    from core.rider_work(p_rider_id) w;
$$;


-- The current registrations ------------------------------------------------------------------------

-- For the website and apps' legal, about and contact pages: the registrations valid on India's date.
-- public.company_details: latest was 0075_books_and_company.sql.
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
    'grievance_officer', case when b.grievance_officer_name is not null then jsonb_build_object('name', b.grievance_officer_name, 'email', b.grievance_officer_email, 'phone', b.grievance_officer_phone) end
  )
  from core.brands b join core.legal_entities e on e.id = b.legal_entity_id
  where b.code = upper(p_brand) and b.is_active;
$$;
