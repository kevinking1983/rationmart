-- 0058: AI help for packers (store staff) and riders, under the company rule (CLAUDE.md): AI
-- recommends and serves; people decide.
--
-- * The register (both Off): packer_assistant (the Console's packing screen: a spoken or typed
--   picking list, voice commands, substitutes for an item that is out, stock-check prompts) and
--   rider_assistant (the delivery app: voice actions, the next stop read aloud, cash to collect,
--   what to say when the customer does not answer).
-- * The AI only reads a short command ("next", "done", "out of stock", "mark delivered", "customer
--   not answering"), in English or any of the apps' 12 languages; fixed rules read the common ones
--   without any AI. The app then shows a card and the packer or rider confirms; the normal function
--   runs as that person (staff_advance_order, report_pick_failure, staff_substitute_item,
--   create_store_ticket, rider_advance_order, rider_complete_delivery). Nothing runs on its own.
-- * Everything else comes from the database, never from the AI: the picking list with each item's
--   rack and the batch to take first (the same order the stock register takes batches out:
--   first to expire first, batches that would break the freshness promise last), the next stop
--   and the cash to collect. The next-stop summary and the call script are fixed sentences per
--   language in the app, so no address, phone number or name ever reaches a model.
-- * Substitutes: substitution_options also offers similar items in stock (same category, a word of
--   the name in common) that are not linked to the item. They are never "within the customer's
--   choice": only with the customer's agreement on the phone, through staff_substitute_item as
--   before. Linked items follow the customer's choice exactly as before.
-- * Stock-check prompts: a pick that shows a different count from RATION's suggests a store
--   ticket "Stock shown is wrong" (create_store_ticket, as the packer); the stock-left request
--   and the admin's approval follow as in 0052. Stock never changes from the prompt.
-- * A rider whose customer does not answer can open a ticket for support (rider_ask_failed_delivery):
--   support then files the failed delivery and an admin approves it (0052). The ticket changes
--   nothing on the order.
-- * The AI role gains two read-only functions (ai_ops_pick_line, substitution_options) and still
--   writes nothing but ai_record_recommendation.
--
-- As in 0050, no function here runs through PUBLIC; each is granted to the roles that need it.

-- ---------------------------------------------------------------------------------------------
-- 1. The register
-- ---------------------------------------------------------------------------------------------
insert into public.ai_features (key, name, purpose, success_measure, fallback, monthly_budget_usd, route, daily_allowance) values
  ('packer_assistant', 'Packer assistant',
   'On the Console''s order page while packing: reads each item aloud with its rack and the batch to take first (from the database), understands spoken or typed commands ("next", "repeat", "done", "out of stock", "can''t find", "only 2 here") in English and the apps'' languages, suggests substitutes for an item that is out (the customer''s choice first, then similar items in stock) and a stock-check ticket when a count differs. The packer confirms every step; the normal packing actions run as the packer.',
   'Share of commands read right; substitutes and stock checks accepted; packing time per order.', 'The packer uses the order page''s buttons.', 5, '{local,gemini}', 400),
  ('rider_assistant', 'Rider assistant',
   'In the delivery app: understands spoken commands ("picked up", "reached", "mark delivered, cash", "customer not answering") in English and the apps'' languages and shows a card for the rider to confirm; reads the next stop (area, items, payment, cash to collect, note) and today''s cash from the database with fixed sentences; gives a call or message script in the customer''s language. Addresses and phone numbers never reach the AI.',
   'Share of commands read right and confirmed; fewer wrong taps; failed deliveries raised with a ticket.', 'The rider uses the app''s buttons.', 5, '{local,gemini}', 300)
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------------------------
-- 2. The picking list (store staff of the order's location; read-only)
-- ---------------------------------------------------------------------------------------------
-- Each line to pack, in rack order, with the quantity, the stock RATION shows and the batches to
-- take from, first one first: active batches with units left, in the order the stock register
-- takes them out at delivery (stock_movements_batches, 0052): at a dark store or godown, batches
-- that would break the freshness promise last; then first to expire (no expiry last), oldest
-- delivery, id.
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
               'substitute_for', l.substitute_for, 'batches', l.batches)
             order by l.bin is null, l.bin, l.name)
        from (select i.id, i.product_id, i.name, i.unit_label, i.quantity, i.substitute_for, p.item_code, p.barcode, inv.bin,
                     coalesce(inv.quantity, 0) as in_stock, coalesce(inv.reserved, 0) as reserved,
                     coalesce((select jsonb_agg(jsonb_build_object('batch_id', b.id, 'batch_code', b.batch_code, 'expiry_date', b.expiry_date,
                                                                   'quantity_left', b.quantity_left, 'breaks_freshness', b.breaks)
                                                order by b.breaks, b.expiry_date nulls last, b.received_at, b.id)
                                 from (select sb.*, (f.days is not null and sb.expiry_date is not null and sb.expiry_date < current_date + f.days) as breaks
                                         from public.stock_batches sb
                                         left join lateral (select case when v_kind in ('dark_store', 'godown') then public.product_freshness_days(i.product_id) end as days) f on true
                                        where sb.store_id = o.store_id and sb.product_id = i.product_id and sb.status = 'active' and sb.quantity_left > 0
                                        order by breaks, sb.expiry_date nulls last, sb.received_at, sb.id
                                        limit 3) b), '[]'::jsonb) as batches
                from public.order_items i
                join public.products p on p.id = i.product_id
                left join public.inventory inv on inv.store_id = o.store_id and inv.product_id = i.product_id
               where i.order_id = o.id and i.quantity > 0) l), '[]'::jsonb));
end;
$$;
revoke execute on function public.packer_pick_list(uuid) from public, anon, service_role;
grant execute on function public.packer_pick_list(uuid) to authenticated;

-- What the AI service may read about one line being packed (for a stock-check prompt): the item,
-- its rack and the stock RATION shows there. Store staff of the location only; nothing about the customer.
create or replace function public.ai_ops_pick_line(p_order_item_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v jsonb;
  v_store uuid;
begin
  select o.store_id into v_store from public.order_items i join public.orders o on o.id = i.order_id where i.id = p_order_item_id;
  if v_store is null then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if not public.is_location_staff(v_store) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select jsonb_build_object('order_item_id', i.id, 'order_number', o.order_number, 'order_status', o.status, 'store_id', o.store_id, 'store_kind', s.kind,
                            'store_code', s.code, 'product_id', i.product_id, 'name', i.name, 'unit_label', i.unit_label, 'quantity', i.quantity,
                            'item_code', p.item_code, 'bin', inv.bin, 'in_stock', coalesce(inv.quantity, 0), 'reserved', coalesce(inv.reserved, 0),
                            -- Units already packed into other orders (ready or on the way) are off the shelf but still in stock until delivered.
                            'packed_elsewhere', x.packed,
                            'expected_on_shelf', greatest(0, coalesce(inv.quantity, 0) - x.packed))
    into v
    from public.order_items i join public.orders o on o.id = i.order_id join public.stores s on s.id = o.store_id join public.products p on p.id = i.product_id
    left join public.inventory inv on inv.store_id = o.store_id and inv.product_id = i.product_id
    cross join lateral (select coalesce(sum(oi.quantity), 0)::int as packed from public.order_items oi join public.orders oo on oo.id = oi.order_id
                         where oo.store_id = o.store_id and oo.id <> o.id and oi.product_id = i.product_id and oo.status in ('ready', 'picked_up', 'out_for_delivery')) x
   where i.id = p_order_item_id;
  return v;
end;
$$;
revoke execute on function public.ai_ops_pick_line(uuid) from public, anon, authenticated, service_role;
grant execute on function public.ai_ops_pick_line(uuid) to ai_service;

-- ---------------------------------------------------------------------------------------------
-- 3. Substitutes: linked items as before, plus similar items in stock (only with the customer's agreement)
-- ---------------------------------------------------------------------------------------------
-- The options for an order line: linked pack sizes and equivalents in stock at the order's location,
-- each saying whether the customer's choice allows it and why not (unchanged from 0038); then up to
-- five similar items in stock that are not linked (same category, a word of the name in common,
-- nearest price first), never within the customer's choice: staff_substitute_item takes them only
-- when the customer agreed on the phone.
create or replace function public.substitution_options(p_order_item_id uuid)
returns table (product_id uuid, item_code text, name text, unit_label text, unit_price bigint, available integer, kind text, allowed boolean, why text)
language plpgsql stable security definer set search_path = public as $$
declare
  i public.order_items%rowtype;
  o public.orders%rowtype;
  v_pref jsonb;
  v_brand uuid;
  v_category uuid;
  v_never boolean;
  v_words text[];
begin
  select * into i from public.order_items x where x.id = p_order_item_id;
  select * into o from public.orders x where x.id = i.order_id;
  if o.id is null then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if not public.is_location_staff(o.store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  v_pref := coalesce(o.substitution_pref, '{"mode": "call_me", "max_price_increase_pct": 10, "same_brand_only": false}'::jsonb);
  select x.brand_id, x.category_id into v_brand, v_category from public.products x where x.id = i.product_id;
  v_never := exists (select 1 from public.customer_product_prefs c where c.user_id = o.user_id and c.product_id = i.product_id and c.never_substitute);
  -- The words of the item's name that say what it is (not sizes or units).
  v_words := array(select distinct w from regexp_split_to_table(lower(i.name), '[^a-z]+') w
                    where length(w) >= 3 and w not in ('the', 'and', 'with', 'for', 'pack', 'packet', 'pcs', 'piece', 'pieces', 'combo', 'value', 'fresh', 'premium', 'special', 'gms', 'kgs', 'ltr', 'litre', 'pouch', 'bottle', 'box'));
  return query
    select x.product_id, x.item_code, x.name, x.unit_label, x.unit_price, x.available, x.kind, x.allowed, x.why
      from (
        select p.id as product_id, p.item_code, p.name, p.unit_label, coalesce(inv.price_override, p.price) as unit_price,
               (inv.quantity - inv.reserved)::int as available, l.kind,
               (not v_never and v_pref->>'mode' = 'replace_similar'
                  and coalesce(inv.price_override, p.price) * 100 <= i.unit_price * (100 + (v_pref->>'max_price_increase_pct')::int)
                  and (not (v_pref->>'same_brand_only')::boolean or p.brand_id is not distinct from v_brand)) as allowed,
               case when v_never then 'The customer asked never to replace this item'
                    when v_pref->>'mode' = 'remove' then 'The customer asked to remove items that run out'
                    when v_pref->>'mode' = 'call_me' then 'Call the customer first'
                    when coalesce(inv.price_override, p.price) * 100 > i.unit_price * (100 + (v_pref->>'max_price_increase_pct')::int) then 'Above the customer''s price limit'
                    when (v_pref->>'same_brand_only')::boolean and p.brand_id is distinct from v_brand then 'Another brand (customer wants the same brand)'
                    else null end as why,
               0 as similar_rank
          from public.product_links l
          join public.products p on p.id = l.related_id and p.is_active
          join public.inventory inv on inv.store_id = o.store_id and inv.product_id = p.id and inv.listed and inv.quantity - inv.reserved > 0
         where l.product_id = i.product_id and l.kind in ('equivalent', 'pack_size')
        union all
        select s.id, s.item_code, s.name, s.unit_label, s.unit_price, s.available, 'similar', false,
               case when v_never then 'The customer asked never to replace this item'
                    when v_pref->>'mode' = 'remove' then 'The customer asked to remove items that run out'
                    else 'Similar item, not linked to this one: only if the customer agrees on the phone' end,
               1
          from (select p.id, p.item_code, p.name, p.unit_label, coalesce(inv.price_override, p.price) as unit_price,
                       (inv.quantity - inv.reserved)::int as available,
                       (select count(*) from regexp_split_to_table(lower(p.name), '[^a-z]+') w where w = any (v_words)) as shared
                  from public.products p
                  join public.inventory inv on inv.store_id = o.store_id and inv.product_id = p.id and inv.listed and inv.quantity - inv.reserved > 0
                 where v_category is not null and p.category_id = v_category and p.is_active and p.id <> i.product_id
                   and not exists (select 1 from public.product_links l where l.product_id = i.product_id and l.related_id = p.id and l.kind in ('equivalent', 'pack_size'))
                 order by 7 desc, abs(coalesce(inv.price_override, p.price) - i.unit_price), p.name
                 limit 5) s
         where s.shared > 0
      ) x
     order by x.allowed desc, x.similar_rank, abs(x.unit_price - i.unit_price), x.name;
end;
$$;
revoke execute on function public.substitution_options(uuid) from public, anon, service_role;
grant execute on function public.substitution_options(uuid) to authenticated, ai_service;

-- ---------------------------------------------------------------------------------------------
-- 4. The rider: the next stop and today's cash (their own orders; read-only)
-- ---------------------------------------------------------------------------------------------
-- What a pay-on-delivery order asks at the door: the cash-on-delivery payment's amount, else the total.
create or replace function public.order_cash_to_collect(p_order_id uuid)
returns bigint language sql stable security definer set search_path = public as $$
  select case when o.payment_method = 'cod' and o.total > 0
              then coalesce((select sum(p.amount) from public.payments p where p.order_id = o.id and p.provider = 'cod' and p.status <> 'failed'), o.total)
              else 0 end::bigint
    from public.orders o where o.id = p_order_id;
$$;
revoke execute on function public.order_cash_to_collect(uuid) from public, anon, authenticated, service_role;

-- The next stop: the given order, or the rider's order furthest along (out for delivery first),
-- then the earliest promised. The area is the address's second line (the locality), else the city:
-- the app reads it in fixed sentences, never through an AI.
create or replace function public.rider_next_stop(p_order_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  o public.orders%rowtype;
  v_store public.stores%rowtype;
begin
  if public.current_role() <> 'rider' then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into o from public.orders x
   where x.rider_id = auth.uid() and x.status in ('accepted', 'packing', 'ready', 'picked_up', 'out_for_delivery')
     and (p_order_id is null or x.id = p_order_id)
   order by case x.status when 'out_for_delivery' then 0 when 'picked_up' then 1 when 'ready' then 2 when 'packing' then 3 else 4 end,
            x.promised_at nulls last, x.created_at
   limit 1;
  if not found then
    return null;
  end if;
  select * into v_store from public.stores where id = o.store_id;
  return jsonb_build_object(
    'order_id', o.id, 'order_number', o.order_number, 'status', o.status,
    'area', coalesce(nullif(trim(o.address_snapshot->>'line2'), ''), nullif(trim(o.address_snapshot->>'city'), '')),
    'city', o.address_snapshot->>'city',
    'items', (select count(*) from public.order_items i where i.order_id = o.id and i.quantity > 0),
    'units', (select coalesce(sum(i.quantity), 0) from public.order_items i where i.order_id = o.id and i.quantity > 0),
    'payment_method', o.payment_method,
    'cash_to_collect', public.order_cash_to_collect(o.id),
    'note', nullif(trim(o.customer_note), ''),
    'promised_at', o.promised_at,
    'pickup', case when o.status in ('accepted', 'packing', 'ready') then jsonb_build_object('name', v_store.name, 'kind', v_store.kind) end,
    'others', (select count(*) from public.orders x where x.rider_id = auth.uid() and x.id <> o.id
                and x.status in ('accepted', 'packing', 'ready', 'picked_up', 'out_for_delivery')));
end;
$$;
revoke execute on function public.rider_next_stop(uuid) from public, anon, service_role;
grant execute on function public.rider_next_stop(uuid) to authenticated;

-- Today's cash (India's day): what the rider collected by cash and by UPI at the door, what is
-- still to collect on their open orders, what they handed over to a store, and the cash in hand.
create or replace function public.rider_cash_today()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_day date := (now() at time zone 'Asia/Kolkata')::date;
  v_from timestamptz := (v_day::timestamp at time zone 'Asia/Kolkata');
  v_cash bigint;
  v_upi bigint;
  v_cash_n integer;
  v_upi_n integer;
  v_handed bigint;
begin
  if public.current_role() <> 'rider' then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select coalesce(sum(p.amount) filter (where p.collected_via = 'cash'), 0), coalesce(sum(p.amount) filter (where p.collected_via = 'upi'), 0),
         count(*) filter (where p.collected_via = 'cash'), count(*) filter (where p.collected_via = 'upi')
    into v_cash, v_upi, v_cash_n, v_upi_n
    from public.payments p
   where p.provider = 'cod' and p.collected_by = auth.uid() and p.collected_at >= v_from;
  v_handed := (select coalesce(sum(h.amount), 0) from public.cash_handovers h where h.rider_id = auth.uid() and h.created_at >= v_from);
  return jsonb_build_object(
    'day', v_day,
    'collected_cash', v_cash, 'cash_orders', v_cash_n,
    'collected_upi', v_upi, 'upi_orders', v_upi_n,
    'to_collect', (select coalesce(sum(public.order_cash_to_collect(o.id)), 0) from public.orders o
                    where o.rider_id = auth.uid() and o.status in ('accepted', 'packing', 'ready', 'picked_up', 'out_for_delivery') and o.payment_method = 'cod'),
    'to_collect_orders', (select count(*) from public.orders o
                           where o.rider_id = auth.uid() and o.status in ('accepted', 'packing', 'ready', 'picked_up', 'out_for_delivery') and o.payment_method = 'cod' and o.total > 0),
    'handed_over', v_handed,
    'cash_in_hand', greatest(0, v_cash - v_handed));
end;
$$;
revoke execute on function public.rider_cash_today() from public, anon, service_role;
grant execute on function public.rider_cash_today() to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 5. "Customer not answering": a ticket for support, the start of the failed-delivery path (0052)
-- ---------------------------------------------------------------------------------------------
insert into public.support_playbooks (category, kind, title, customer_label, item_issue, photo_required, remedy, steps, sort_order) values
  ('delivery_not_reached', 'customer', 'Rider could not reach the customer', 'The delivery partner could not reach me', false, false, '{"kind":"none"}',
   E'1. Read the rider''s note: how many calls, how long they waited.\n2. Call the customer. If you reach them, tell the rider (order page) and resolve once delivered.\n3. Not reachable after 10 minutes: Failed delivery, reason "customer not responding", goods back in stock. An admin approves it.\n4. Reply to the customer with what happened, then resolve.', 95)
on conflict (category) do nothing;

-- The rider asks support for help with an order the customer is not answering for (picked up or
-- out for delivery). Opens one urgent ticket on the order (or adds to the open one), with the
-- rider's note for agents only and a line for the customer. The order itself does not change:
-- support files the failed delivery, and an admin approves it.
create or replace function public.rider_ask_failed_delivery(p_order_id uuid, p_calls integer default null, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  o public.orders%rowtype;
  v_settings public.support_settings%rowtype := (select s from public.support_settings s);
  v_id uuid;
  v_number text;
  v_text text;
begin
  if public.current_role() <> 'rider' then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into o from public.orders where id = p_order_id and rider_id = auth.uid();
  if not found then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
  end if;
  if o.status not in ('picked_up', 'out_for_delivery') then
    raise exception 'NOT_OUT_FOR_DELIVERY' using errcode = 'P0001';
  end if;
  v_text := 'Rider: the customer is not answering at the door'
            || case when p_calls is not null and p_calls > 0 then format(' (called %s time%s)', least(p_calls, 20), case when p_calls = 1 then '' else 's' end) else '' end
            || coalesce('. Note: ' || left(nullif(trim(p_note), ''), 500), '') || '.';
  select id, ticket_number into v_id, v_number from public.support_tickets
   where order_id = o.id and category = 'delivery_not_reached' and status not in ('resolved', 'closed')
   order by created_at desc limit 1;
  if v_id is not null then
    insert into public.support_messages (ticket_id, author_id, author_kind, body, internal) values (v_id, auth.uid(), 'system', v_text, true);
    perform public.support_log(v_id, 'rider_report', jsonb_build_object('calls', p_calls));
    return jsonb_build_object('ticket_id', v_id, 'ticket_number', v_number, 'existing', true);
  end if;
  insert into public.support_tickets (ticket_number, user_id, order_id, category, priority, source, first_response_due, created_by)
  values (core.next_document_number(coalesce(o.brand_id, public.default_brand_id()), 'ticket'), o.user_id, o.id, 'delivery_not_reached', 'urgent', 'app',
          now() + make_interval(mins => least(coalesce(v_settings.first_response_minutes, 5), 5)), auth.uid())
  returning id, ticket_number into v_id, v_number;
  insert into public.support_messages (ticket_id, author_id, author_kind, body, internal)
  values (v_id, auth.uid(), 'system', 'Your delivery partner is at your address and could not reach you. Please reply here or answer their call.', false),
         (v_id, auth.uid(), 'system', v_text, true);
  perform public.support_log(v_id, 'opened', jsonb_build_object('source', 'rider', 'category', 'delivery_not_reached', 'calls', p_calls));
  return jsonb_build_object('ticket_id', v_id, 'ticket_number', v_number, 'existing', false);
end;
$$;
revoke execute on function public.rider_ask_failed_delivery(uuid, integer, text) from public, anon, service_role;
grant execute on function public.rider_ask_failed_delivery(uuid, integer, text) to authenticated;
