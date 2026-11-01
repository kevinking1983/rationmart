-- 0055: the admin assistant in the Business Console, under the company rule (CLAUDE.md): AI
-- recommends and serves; people decide.
--
-- * The register (all Off): admin_assistant (the assistant itself: open a page, figures, explain,
--   summarise, drafts, help, and the recommendations for tickets, duplicates, a rider and staffing),
--   plus a switch of their own, with an owner and a budget, for the recommendations that move money
--   or stock: admin_reorder (purchase orders), admin_pricing (price cuts near expiry and price
--   changes) and admin_documents (photos of delivery slips and supplier price lists). Supplier bills
--   keep bill_reader.
-- * The AI only works out what the person asked (one intent and its slots) and may phrase a short
--   summary of figures RATION already worked out. Every figure, list and recommendation comes from
--   the read functions below, run as the AI service's role with the asking person's login: each
--   checks what that person may see (admins everything; store staff their own locations; support
--   the tickets). None of them returns customers' names, phone numbers or addresses.
-- * A recommendation is stored in ai_recommendations (subject_type = its kind) and waits for a
--   person. Accept calls the same function a person would call (admin_save_purchase_order,
--   partner_bulk_update, staff_assign_rider, support_update_ticket, admin_receive_purchase_order,
--   the supplier price and product edits), with the person's own login, so it is logged under them;
--   ai_decide then records the decision and what was done (applied).
-- * The AI role still writes nothing but ai_record_recommendation: every function granted to it here
--   is read-only (stable).
--
-- As in 0050, no function here runs through PUBLIC; each is granted to the roles that need it.

-- ---------------------------------------------------------------------------------------------
-- 1. The register
-- ---------------------------------------------------------------------------------------------
insert into public.ai_features (key, name, purpose, success_measure, fallback, monthly_budget_usd, route, daily_allowance) values
  ('admin_assistant', 'Admin assistant',
   'Typed or spoken requests in the Business Console (English, also mixed Hindi or Telugu with English): opens pages and reports with filters, answers with figures RATION works out (sales, margins, stock, expiring batches, unmet demand, failed deliveries, register mismatches, riders, tickets), explains, summarises, drafts texts, and suggests which tickets first, duplicate products, a rider for an order and staffing for busy hours. Admins everything; store staff and support only what their role and locations allow.',
   'Share of answers marked right and of suggestions accepted; no figure that RATION did not work out.', 'People open the pages and reports themselves.', 20, '{local,gemini}', 200),
  ('admin_reorder', 'Assistant: purchase orders to place',
   'Suggests purchase orders per supplier and location from sales, stock, lead times and case sizes (the reorder formula). A person accepts or edits; Accept creates a draft purchase order as that person.',
   'Share of suggested orders created unchanged; fewer stock-outs.', 'Buying > Reorder suggestions.', 10, '{local,gemini}', 50),
  ('admin_pricing', 'Assistant: price cuts and price changes',
   'Suggests price cuts for batches near expiry and price changes (margin below the floor, or a change the admin asks for) per location. A person accepts or edits; Accept changes the price through Inventory''s own action.',
   'Share of suggestions accepted; less written off; margin kept above the floor.', 'Stock > Batches and expiry, and Inventory.', 10, '{local,gemini}', 50),
  ('admin_documents', 'Assistant: delivery slips and supplier price lists',
   'Reads a photo of a delivery slip (goods to receive against a purchase order) or of a supplier''s price list (new costs). A person checks every line; Accept records the goods received or updates the supplier''s prices as that person.',
   'Share of lines accepted unchanged; time to receive a delivery.', 'The admin types it in.', 10, '{gemini}', 60)
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------------------------
-- 2. A person's decision also records what they did (the human action Accept went through)
-- ---------------------------------------------------------------------------------------------
alter table public.ai_recommendations
  add column applied jsonb,          -- what the person's action did, e.g. {"purchase_order_id": ...}
  add column applied_at timestamptz;
comment on column public.ai_recommendations.subject_type is 'ticket, purchase_order, cart, question, assistant, or the kind of recommendation (reorder, expiry_price_cut, ...)';

drop function public.ai_decide(uuid, text, text);
create function public.ai_decide(p_id uuid, p_status text, p_note text default null, p_applied jsonb default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  if p_status not in ('accepted', 'edited', 'rejected') or (p_status = 'rejected' and p_applied is not null)
     or (p_applied is not null and jsonb_typeof(p_applied) <> 'object') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  -- A purchase order said to come from this suggestion must be one this person created.
  if p_applied ? 'purchase_order_id' and not exists (
       select 1 from public.purchase_orders where id = (p_applied->>'purchase_order_id')::uuid and created_by = auth.uid()) then
    raise exception 'APPLIED_NOT_FOUND' using errcode = 'P0001';
  end if;
  update public.ai_recommendations
     set status = p_status, decided_by = auth.uid(), decided_at = now(), decision_note = nullif(trim(p_note), ''),
         applied = p_applied, applied_at = case when p_applied is not null then now() end
   where id = p_id and status = 'pending' and (requested_by = auth.uid() or public.is_admin());
  if not found then
    raise exception 'INVALID_TRANSITION' using errcode = 'P0001';
  end if;
end;
$$;
revoke execute on function public.ai_decide(uuid, text, text, jsonb) from public, anon, service_role;
grant execute on function public.ai_decide(uuid, text, text, jsonb) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 3. What the assistant may read (as the asking person; read-only)
-- ---------------------------------------------------------------------------------------------

-- Who is asking: their role and the locations they may work on (admins every location).
create or replace function public.ai_admin_context()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_role text := public.current_role()::text;
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'role', v_role, 'admin', public.is_admin(), 'support', public.is_support(),
    'stores', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'code', s.code, 'name', s.name, 'kind', s.kind) order by s.code)
                          from public.stores s where public.is_admin() or (v_role = 'store_staff' and public.is_location_staff(s.id))), '[]'::jsonb));
end;
$$;

-- The locations a request may read: one (when allowed) or every one the person works at.
create or replace function public.ai_admin_scope(p_store_id uuid)
returns uuid[] language plpgsql stable security definer set search_path = public as $$
declare
  v uuid[];
begin
  v := array(select id from public.stores where (p_store_id is null or id = p_store_id) and public.is_location_staff(id));
  if coalesce(cardinality(v), 0) = 0 then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return v;
end;
$$;

create or replace function public.ai_admin_require_admin()
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
end;
$$;

create or replace function public.ai_admin_require_support()
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_support() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
end;
$$;

-- Orders and sales per location in a period (by when the order was placed). Staff: their locations.
create or replace function public.ai_admin_sales(p_from date, p_to date, p_store_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_ids uuid[] := public.ai_admin_scope(p_store_id);
begin
  return (
    with o as (
      select o.store_id, o.status, o.total from public.orders o
       where o.store_id = any (v_ids) and o.created_at >= p_from::timestamptz and o.created_at < (p_to + 1)::timestamptz
         and o.status <> 'pending_payment'
    ), per as (
      select s.id, s.code, s.name,
             count(o.store_id) filter (where o.status not in ('cancelled', 'refunded')) as orders,
             count(o.store_id) filter (where o.status = 'delivered') as delivered,
             count(o.store_id) filter (where o.status in ('cancelled', 'refunded')) as cancelled,
             coalesce(sum(o.total) filter (where o.status not in ('cancelled', 'refunded')), 0) as sales
        from public.stores s left join o on o.store_id = s.id
       where s.id = any (v_ids)
       group by s.id, s.code, s.name
    )
    select jsonb_build_object(
      'from', p_from, 'to', p_to,
      'stores', coalesce((select jsonb_agg(jsonb_build_object('store_id', id, 'code', code, 'name', name, 'orders', orders, 'delivered', delivered,
                                                              'cancelled', cancelled, 'sales', sales,
                                                              'avg_order', case when orders > 0 then round(sales::numeric / orders) end) order by sales desc, code)
                            from per where orders > 0 or cancelled > 0), '[]'::jsonb),
      'totals', (select jsonb_build_object('orders', coalesce(sum(orders), 0), 'delivered', coalesce(sum(delivered), 0), 'cancelled', coalesce(sum(cancelled), 0),
                                           'sales', coalesce(sum(sales), 0),
                                           'avg_order', case when sum(orders) > 0 then round(sum(sales)::numeric / sum(orders)) end) from per)));
end;
$$;

-- Items running low at RATION's dark stores and godowns (free stock at or below p_below). Admins.
create or replace function public.ai_admin_low_stock(p_store_id uuid default null, p_below integer default 5, p_limit integer default 30)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.ai_admin_require_admin();
  return coalesce((
    select jsonb_agg(x order by (x->>'available')::int, x->>'store_code', x->>'name')
      from (select jsonb_build_object('store_id', s.id, 'store_code', s.code, 'product_id', p.id, 'name', p.name, 'unit_label', p.unit_label,
                                      'available', i.quantity - i.reserved,
                                      'sold_28d', coalesce((select -sum(m.quantity) from public.stock_movements m
                                                             where m.store_id = i.store_id and m.product_id = i.product_id and m.kind in ('sale', 'return')
                                                               and m.created_at >= now() - interval '28 days'), 0)) as x
              from public.inventory i join public.stores s on s.id = i.store_id join public.products p on p.id = i.product_id
             where s.kind in ('dark_store', 'godown') and i.listed and p.is_active and i.quantity - i.reserved <= greatest(0, coalesce(p_below, 5))
               and (p_store_id is null or i.store_id = p_store_id)
             order by i.quantity - i.reserved, s.code, p.name
             limit greatest(1, least(coalesce(p_limit, 30), 200))) y), '[]'::jsonb);
end;
$$;

-- Batches with stock left that expire within p_days (or have expired), with what they cost, the
-- price now and how fast the item sells there (28 days). Admins.
create or replace function public.ai_admin_expiring(p_store_id uuid default null, p_days integer default 7)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.ai_admin_require_admin();
  return coalesce((
    select jsonb_agg(x order by x->>'expiry_date', x->>'store_code', x->>'name')
      from (select jsonb_build_object(
                     'batch_id', b.id, 'store_id', s.id, 'store_code', s.code, 'product_id', p.id, 'name', p.name, 'unit_label', p.unit_label,
                     'batch_code', b.batch_code, 'expiry_date', b.expiry_date, 'days_left', b.expiry_date - current_date, 'quantity_left', b.quantity_left,
                     'unit_cost', coalesce(b.unit_cost, c.last_unit_cost), 'mrp', p.mrp, 'ration_price', p.price,
                     'price', coalesce(i.price_override, p.price), 'own_price', i.price_override is not null,
                     'available', coalesce(i.quantity - i.reserved, 0),
                     'sold_28d', coalesce((select -sum(m.quantity) from public.stock_movements m
                                            where m.store_id = b.store_id and m.product_id = b.product_id and m.kind in ('sale', 'return')
                                              and m.created_at >= now() - interval '28 days'), 0)) as x
              from public.stock_batches b
              join public.stores s on s.id = b.store_id
              join public.products p on p.id = b.product_id
              left join public.inventory i on i.store_id = b.store_id and i.product_id = b.product_id
              left join public.inventory_costs c on c.store_id = b.store_id and c.product_id = b.product_id
             where b.quantity_left > 0 and b.status = 'active' and b.expiry_date is not null
               and b.expiry_date <= current_date + greatest(0, least(coalesce(p_days, 7), 90))
               and s.kind in ('dark_store', 'godown') and (p_store_id is null or b.store_id = p_store_id)
             order by b.expiry_date, s.code, p.name
             limit 100) y), '[]'::jsonb);
end;
$$;

-- Deliveries per rider in a period at the person's locations. Names are for the screen only: the
-- assistant never sends them to an AI model.
create or replace function public.ai_admin_rider_performance(p_from date, p_to date, p_store_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_ids uuid[] := public.ai_admin_scope(p_store_id);
begin
  return (
    with o as (
      select o.rider_id, o.status, o.created_at, o.delivered_at, o.promised_at from public.orders o
       where o.store_id = any (v_ids) and o.rider_id is not null and o.created_at >= p_from::timestamptz and o.created_at < (p_to + 1)::timestamptz
    ), f as (
      select f.rider_id, count(*) as n from public.failed_deliveries f
       where f.store_id = any (v_ids) and f.rider_id is not null and f.failed_at >= p_from::timestamptz and f.failed_at < (p_to + 1)::timestamptz
       group by f.rider_id
    ), x as (
      select o.rider_id, count(*) filter (where o.status = 'delivered') as delivered,
             count(*) filter (where o.status = 'delivered' and o.promised_at is not null and o.delivered_at <= o.promised_at) as on_time,
             round(avg(extract(epoch from o.delivered_at - o.created_at) / 60) filter (where o.status = 'delivered' and o.delivered_at is not null)) as avg_minutes
        from o group by o.rider_id
    ), r as (
      select coalesce(x.rider_id, f.rider_id) as rider_id, coalesce(x.delivered, 0) as delivered, coalesce(x.on_time, 0) as on_time, x.avg_minutes, coalesce(f.n, 0) as failed
        from x full join f on f.rider_id = x.rider_id
    )
    select jsonb_build_object(
      'from', p_from, 'to', p_to,
      'riders', coalesce((select jsonb_agg(jsonb_build_object('rider_id', r.rider_id, 'name', coalesce(nullif(trim(pr.full_name), ''), 'Rider ' || right(r.rider_id::text, 4)),
                                                              'delivered', r.delivered, 'on_time', r.on_time, 'avg_minutes', r.avg_minutes, 'failed', r.failed)
                                           order by r.delivered desc, r.failed)
                            from r left join public.profiles pr on pr.id = r.rider_id), '[]'::jsonb),
      'totals', (select jsonb_build_object('riders', count(*), 'delivered', coalesce(sum(delivered), 0), 'on_time', coalesce(sum(on_time), 0), 'failed', coalesce(sum(failed), 0)) from r)));
end;
$$;

-- Tickets in a period: counts, response times, and the customers' first messages for themes (phone
-- numbers, e-mail addresses and PIN codes removed; no names, numbers or addresses from the profile).
create or replace function public.ai_admin_tickets(p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.ai_admin_require_support();
  return (
    with t as (
      select * from public.support_tickets where created_at >= p_from::timestamptz and created_at < (p_to + 1)::timestamptz
    ), first_msg as (
      select distinct on (m.ticket_id) m.ticket_id, m.body from public.support_messages m join t on t.id = m.ticket_id
       where m.author_kind = 'customer' and not m.internal order by m.ticket_id, m.created_at
    )
    select jsonb_build_object(
      'from', p_from, 'to', p_to,
      'opened', (select count(*) from t),
      'resolved', (select count(*) from public.support_tickets where resolved_at >= p_from::timestamptz and resolved_at < (p_to + 1)::timestamptz),
      'open_now', (select count(*) from public.support_tickets where status not in ('resolved', 'closed')),
      'overdue_now', (select count(*) from public.support_tickets where status not in ('resolved', 'closed') and first_response_at is null and first_response_due < now()),
      'waiting_approval_now', (select count(*) from public.support_tickets where status = 'waiting_approval'),
      'avg_first_response_minutes', (select round(avg(extract(epoch from first_response_at - created_at) / 60)) from t where first_response_at is not null),
      'by_category', coalesce((select jsonb_agg(jsonb_build_object('category', category, 'tickets', n) order by n desc, category)
                                 from (select category, count(*) as n from t group by category) x), '[]'::jsonb),
      'by_status', coalesce((select jsonb_agg(jsonb_build_object('status', status, 'tickets', n) order by n desc, status)
                               from (select status, count(*) as n from t group by status) x), '[]'::jsonb),
      'by_priority', coalesce((select jsonb_agg(jsonb_build_object('priority', priority, 'tickets', n) order by n desc, priority)
                                 from (select priority, count(*) as n from t group by priority) x), '[]'::jsonb),
      'by_day', coalesce((select jsonb_agg(jsonb_build_object('day', d, 'tickets', n) order by d)
                            from (select (created_at at time zone 'Asia/Kolkata')::date as d, count(*) as n from t group by 1) x), '[]'::jsonb),
      'snippets', coalesce((select jsonb_agg(jsonb_build_object('n', n, 'category', category, 'text', text) order by n)
                              from (select row_number() over (order by t.created_at desc) as n, t.category, left(public.ai_redact(f.body), 160) as text
                                      from t join first_msg f on f.ticket_id = t.id
                                     order by t.created_at desc limit 40) x), '[]'::jsonb)));
end;
$$;

-- Order ratings (0054) in a period, and their notes for themes (redacted). Support and admins.
create or replace function public.ai_admin_ratings(p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.ai_admin_require_support();
  return (
    with r as (
      select r.rating, r.note, r.created_at, o.store_id from public.order_ratings r join public.orders o on o.id = r.order_id
       where r.created_at >= p_from::timestamptz and r.created_at < (p_to + 1)::timestamptz
    )
    select jsonb_build_object(
      'from', p_from, 'to', p_to,
      'ratings', (select count(*) from r),
      'average', (select round(avg(rating), 2) from r),
      'low', (select count(*) from r where rating <= 2),
      'by_rating', coalesce((select jsonb_agg(jsonb_build_object('rating', rating, 'ratings', n) order by rating desc)
                               from (select rating, count(*) as n from r group by rating) x), '[]'::jsonb),
      'stores', coalesce((select jsonb_agg(jsonb_build_object('code', s.code, 'name', s.name, 'ratings', x.n, 'average', x.a) order by x.n desc)
                            from (select store_id, count(*) as n, round(avg(rating), 2) as a from r group by store_id) x join public.stores s on s.id = x.store_id), '[]'::jsonb),
      'notes', coalesce((select jsonb_agg(jsonb_build_object('n', n, 'rating', rating, 'text', text) order by n)
                           from (select row_number() over (order by created_at desc) as n, rating, left(public.ai_redact(note), 160) as text
                                   from r where note is not null order by created_at desc limit 40) x), '[]'::jsonb)));
end;
$$;

-- Why the net register of an item at a location does not add up: the net line, the first stock line
-- whose recorded "stock after" differs from what the lines add up to, totals by kind in the period
-- and the last lines (no names). Support and admins, as the registers.
create or replace function public.ai_admin_register_explain(p_store_id uuid, p_product text, p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_q text := lower(trim(coalesce(p_product, '')));
  v_matches jsonb;
  v_product uuid;
begin
  perform public.ai_admin_require_support();
  if p_store_id is null or v_q = '' or p_from is null or p_to is null or p_from > p_to then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  -- Items held or recorded at the location whose code or name fits.
  select coalesce(jsonb_agg(jsonb_build_object('product_id', id, 'name', name, 'item_code', item_code, 'unit_label', unit_label) order by exact desc, name), '[]'::jsonb)
    into v_matches
    from (select p.id, p.name, p.item_code, p.unit_label, (lower(p.item_code) = v_q or lower(p.name) = v_q) as exact
            from public.products p
           where (lower(p.item_code) = v_q or p.name ilike '%' || v_q || '%')
             and (exists (select 1 from public.inventory i where i.store_id = p_store_id and i.product_id = p.id)
                  or exists (select 1 from public.stock_movements m where m.store_id = p_store_id and m.product_id = p.id))
           order by 5 desc, p.name limit 5) x;
  if jsonb_array_length(v_matches) = 1 or (jsonb_array_length(v_matches) > 1 and exists (
       select 1 from public.products p where p.id = (v_matches->0->>'product_id')::uuid and (lower(p.item_code) = v_q or lower(p.name) = v_q))) then
    v_product := (v_matches->0->>'product_id')::uuid;
  end if;
  if v_product is null then
    return jsonb_build_object('product', null, 'candidates', v_matches);
  end if;
  return (
    with m as (
      select m.*, sum(m.quantity) over (order by m.created_at, m.id) as adds_up_to
        from public.stock_movements m
       where m.store_id = p_store_id and m.product_id = v_product and m.created_at < (p_to + 1)::timestamptz
    )
    select jsonb_build_object(
      'product', v_matches->0, 'candidates', v_matches, 'from', p_from, 'to', p_to,
      'store', (select jsonb_build_object('id', s.id, 'code', s.code, 'name', s.name) from public.stores s where s.id = p_store_id),
      'net', (select jsonb_build_object('opening', n.opening, 'inward', n.inward, 'outward', n.outward, 'closing', n.closing, 'held', n.held, 'matches', n.matches)
                from public.report_stock_net_core(p_from, p_to, p_store_id, v_product, null, null) n limit 1),
      'held_now', (select quantity from public.inventory where store_id = p_store_id and product_id = v_product),
      'lines_total', (select coalesce(sum(quantity), 0) from m),
      'first_break', (select jsonb_build_object('at', m.created_at, 'kind', m.kind, 'quantity', m.quantity, 'recorded_after', m.quantity_after,
                                                'lines_add_up_to', m.adds_up_to, 'reference', m.reference)
                        from m where m.adds_up_to <> m.quantity_after order by m.created_at, m.id limit 1),
      'by_kind', coalesce((select jsonb_agg(jsonb_build_object('kind', kind, 'lines', n, 'quantity', q) order by kind)
                             from (select kind, count(*) as n, sum(quantity)::int as q from m where m.created_at >= p_from::timestamptz group by kind) x), '[]'::jsonb),
      'lines', coalesce((select jsonb_agg(jsonb_build_object('at', created_at, 'kind', kind, 'quantity', quantity, 'recorded_after', quantity_after,
                                                             'lines_add_up_to', adds_up_to, 'reference', reference) order by created_at, id)
                           from (select * from m where m.created_at >= p_from::timestamptz order by created_at desc, id desc limit 30) y), '[]'::jsonb)));
end;
$$;

-- Items whose register does not add up to the stock held now (last 30 days' register). Support and admins.
create or replace function public.ai_admin_register_mismatches(p_store_id uuid default null, p_limit integer default 50)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.ai_admin_require_support();
  return coalesce((
    select jsonb_agg(jsonb_build_object('store_id', n.store_id, 'store_code', n.store_code, 'product_id', n.product_id, 'item_code', n.item_code,
                                        'name', n.product_name, 'unit_label', n.unit_label, 'register', n.closing, 'held', n.held,
                                        'difference', n.held - n.closing) order by n.store_code, n.product_name)
      from (select * from public.report_stock_net_core(current_date - 30, current_date, p_store_id, null, null, null) x
             where not x.matches order by x.store_code, x.product_name limit greatest(1, least(coalesce(p_limit, 50), 200))) n), '[]'::jsonb);
end;
$$;

-- One bundle of figures for a period (what changed versus last week, the daily brief). Admins.
create or replace function public.ai_admin_period_figures(p_from date, p_to date, p_store_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_from timestamptz := p_from::timestamptz;
  v_to timestamptz := (p_to + 1)::timestamptz;
begin
  perform public.ai_admin_require_admin();
  return (
    with o as (
      select o.status, o.total from public.orders o
       where o.created_at >= v_from and o.created_at < v_to and o.status <> 'pending_payment' and (p_store_id is null or o.store_id = p_store_id)
    ), lost as (
      select -m.quantity as units, -m.quantity * coalesce(c.last_unit_cost, 0) as value
        from public.stock_movements m left join public.inventory_costs c on c.store_id = m.store_id and c.product_id = m.product_id
       where m.kind in ('damage', 'stock_lost', 'delivery_lost') and m.created_at >= v_from and m.created_at < v_to and (p_store_id is null or m.store_id = p_store_id)
    )
    select jsonb_build_object(
      'from', p_from, 'to', p_to,
      'orders', (select count(*) from o where status not in ('cancelled', 'refunded')),
      'delivered', (select count(*) from o where status = 'delivered'),
      'cancelled', (select count(*) from o where status in ('cancelled', 'refunded')),
      'sales', (select coalesce(sum(total), 0) from o where status not in ('cancelled', 'refunded')),
      'failed_deliveries', (select count(*) from public.failed_deliveries f where f.failed_at >= v_from and f.failed_at < v_to and (p_store_id is null or f.store_id = p_store_id)),
      'tickets_opened', (select count(*) from public.support_tickets t where t.created_at >= v_from and t.created_at < v_to),
      'lost_units', (select coalesce(sum(units), 0) from lost),
      'lost_value', (select coalesce(sum(value), 0) from lost),
      'stock_outs', (select count(*) from public.stock_outages so where so.started_at >= v_from and so.started_at < v_to and (p_store_id is null or so.store_id = p_store_id)),
      'ratings', (select count(*) from public.order_ratings r where r.created_at >= v_from and r.created_at < v_to),
      'rating_average', (select round(avg(r.rating), 2) from public.order_ratings r where r.created_at >= v_from and r.created_at < v_to)));
end;
$$;

-- Margin per item in a period (delivered orders with a cost), to see what moved the margin. Admins.
create or replace function public.ai_admin_item_margins(p_from date, p_to date, p_store_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.ai_admin_require_admin();
  return coalesce((
    select jsonb_agg(jsonb_build_object('product_id', x.product_id, 'name', p.name, 'units', x.units, 'sales', x.sales, 'cost', x.cost,
                                        'margin', x.sales - x.cost, 'avg_price', round(x.sales::numeric / nullif(x.units, 0)),
                                        'avg_cost', round(x.cost::numeric / nullif(x.units, 0))) order by x.sales desc)
      from (select i.product_id, sum(i.quantity)::int as units, sum(i.line_total)::bigint as sales, sum(c.unit_cost * i.quantity)::bigint as cost
              from public.orders o join public.order_items i on i.order_id = o.id join public.order_item_costs c on c.order_item_id = i.id
             where o.status = 'delivered' and o.delivered_at >= p_from::timestamptz and o.delivered_at < (p_to + 1)::timestamptz
               and (p_store_id is null or o.store_id = p_store_id) and i.quantity > 0
             group by i.product_id order by sum(i.line_total) desc limit 200) x
      join public.products p on p.id = x.product_id), '[]'::jsonb);
end;
$$;

-- Stock lost per location (damaged, lost in the store, lost on a delivery), by day of the week and
-- the items lost most. Admins.
create or replace function public.ai_admin_stock_lost(p_from date, p_to date, p_store_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.ai_admin_require_admin();
  return (
    with l as (
      select m.store_id, m.product_id, m.kind, -m.quantity as units, -m.quantity * coalesce(c.last_unit_cost, 0) as value,
             extract(isodow from m.created_at at time zone 'Asia/Kolkata')::int as dow
        from public.stock_movements m left join public.inventory_costs c on c.store_id = m.store_id and c.product_id = m.product_id
       where m.kind in ('damage', 'stock_lost', 'delivery_lost') and m.created_at >= p_from::timestamptz and m.created_at < (p_to + 1)::timestamptz
         and (p_store_id is null or m.store_id = p_store_id)
    )
    select jsonb_build_object(
      'from', p_from, 'to', p_to,
      'totals', (select jsonb_build_object('lines', count(*), 'units', coalesce(sum(units), 0), 'value', coalesce(sum(value), 0)) from l),
      'stores', coalesce((select jsonb_agg(jsonb_build_object('code', s.code, 'name', s.name, 'kind', x.kind, 'lines', x.n, 'units', x.u, 'value', x.v) order by x.v desc, s.code)
                            from (select store_id, kind, count(*) as n, sum(units) as u, sum(value) as v from l group by store_id, kind) x
                            join public.stores s on s.id = x.store_id), '[]'::jsonb),
      'by_weekday', coalesce((select jsonb_agg(jsonb_build_object('weekday', dow, 'units', u, 'value', v) order by dow)
                                from (select dow, sum(units) as u, sum(value) as v from l group by dow) x), '[]'::jsonb),
      'items', coalesce((select jsonb_agg(jsonb_build_object('name', p.name, 'store_code', s.code, 'units', x.u, 'value', x.v) order by x.v desc, x.u desc)
                           from (select store_id, product_id, sum(units) as u, sum(value) as v from l group by store_id, product_id order by sum(value) desc, sum(units) desc limit 10) x
                           join public.products p on p.id = x.product_id join public.stores s on s.id = x.store_id), '[]'::jsonb)));
end;
$$;

-- Open tickets with what decides which to handle first (no customer details). Support and admins.
create or replace function public.ai_admin_ticket_queue(p_limit integer default 200)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.ai_admin_require_support();
  return coalesce((
    select jsonb_agg(x order by x->>'created_at')
      from (select jsonb_build_object(
                     'ticket_id', t.id, 'ticket_number', t.ticket_number, 'category', t.category, 'status', t.status, 'priority', t.priority,
                     'source', t.source, 'created_at', t.created_at,
                     'age_minutes', round(extract(epoch from now() - t.created_at) / 60),
                     'responded', t.first_response_at is not null,
                     'due_in_minutes', case when t.first_response_at is null then round(extract(epoch from t.first_response_due - now()) / 60) end,
                     'assigned', t.assignee_id is not null,
                     'customer_messages_waiting', (select count(*) from public.support_messages m
                                                    where m.ticket_id = t.id and m.author_kind = 'customer' and not m.internal
                                                      and m.created_at > coalesce((select max(a.created_at) from public.support_messages a
                                                                                    where a.ticket_id = t.id and a.author_kind = 'agent' and not a.internal), '-infinity'::timestamptz)),
                     'order_total', (select o.total from public.orders o where o.id = t.order_id)) as x
              from public.support_tickets t
             where t.status not in ('resolved', 'closed')
             order by t.created_at limit greatest(1, least(coalesce(p_limit, 200), 500))) y), '[]'::jsonb);
end;
$$;

-- Active RATION catalogue products that look like the same item: the same barcode, or the same name
-- and pack size. With what each sold (90 days) and holds. Admins.
create or replace function public.ai_admin_duplicate_products(p_limit integer default 20)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.ai_admin_require_admin();
  return coalesce((
    with p as (
      select p.*, lower(regexp_replace(trim(p.name), '\s+', ' ', 'g')) || '|' || lower(regexp_replace(trim(p.unit_label), '\s+', '', 'g')) as name_key
        from public.products p where p.is_active and p.owner_store_id is null
    ), g as (
      select 'barcode' as reason, barcode as key from p where barcode is not null group by barcode having count(*) > 1
      union
      select 'name_and_size', name_key from p group by name_key having count(*) > 1
    )
    select jsonb_agg(jsonb_build_object('reason', g.reason, 'key', g.key, 'products',
             (select jsonb_agg(jsonb_build_object('product_id', p.id, 'name', p.name, 'item_code', p.item_code, 'unit_label', p.unit_label,
                                                  'brand', (select b.name from public.brands b where b.id = p.brand_id), 'barcode', p.barcode,
                                                  'mrp', p.mrp, 'price', p.price, 'created_at', p.created_at,
                                                  'sold_90d', (select coalesce(sum(i.quantity), 0) from public.order_items i join public.orders o on o.id = i.order_id
                                                                where i.product_id = p.id and o.status = 'delivered' and o.created_at >= now() - interval '90 days'),
                                                  'stock', (select coalesce(sum(v.quantity), 0) from public.inventory v where v.product_id = p.id)) order by p.created_at)
                from p where (g.reason = 'barcode' and p.barcode = g.key) or (g.reason = 'name_and_size' and p.name_key = g.key))) order by g.reason, g.key)
      from (select * from g order by reason, key limit greatest(1, least(coalesce(p_limit, 20), 100))) g), '[]'::jsonb);
end;
$$;

-- An order and the riders who could take it (online in the last 10 minutes, near the location and
-- serving it, as the auto-assign rule looks at them), with their load. The person's own locations.
create or replace function public.ai_admin_rider_options(p_order_number text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  o public.orders%rowtype;
  s public.stores%rowtype;
begin
  select * into o from public.orders where order_number = upper(trim(coalesce(p_order_number, '')));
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
                       'delivered_today', (select count(*) from public.orders x where x.rider_id = rl.rider_id and x.delivered_at >= date_trunc('day', now())),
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

-- Orders per hour of the day (India time) at a location over the last p_days, and the people who
-- work there now (counts only).
create or replace function public.ai_admin_busy_hours(p_store_id uuid, p_days integer default 28)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_days integer := greatest(7, least(coalesce(p_days, 28), 90));
begin
  if p_store_id is null then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  perform public.ai_admin_scope(p_store_id);
  return (
    with o as (
      select (o.created_at at time zone 'Asia/Kolkata') as at from public.orders o
       where o.store_id = p_store_id and o.status not in ('pending_payment', 'cancelled') and o.created_at >= now() - make_interval(days => v_days)
    ), per_day as (
      select extract(hour from at)::int as hour, at::date as day, count(*) as n from o group by 1, 2
    )
    select jsonb_build_object(
      'days', v_days,
      'store', (select jsonb_build_object('id', s.id, 'code', s.code, 'name', s.name, 'opens_at', s.opens_at, 'closes_at', s.closes_at) from public.stores s where s.id = p_store_id),
      'orders', (select count(*) from o),
      'hours', coalesce((select jsonb_agg(jsonb_build_object('hour', hour, 'orders_per_day', round(total::numeric / v_days, 1), 'busiest_day', busiest) order by hour)
                           from (select hour, sum(n) as total, max(n) as busiest from per_day group by hour) h), '[]'::jsonb),
      'by_weekday', coalesce((select jsonb_agg(jsonb_build_object('weekday', dow, 'orders', n) order by dow)
                                from (select extract(isodow from at)::int as dow, count(*) as n from o group by 1) x), '[]'::jsonb),
      'staff', (select count(*) from public.store_members m join public.profiles p on p.id = m.user_id where m.store_id = p_store_id and m.role = 'staff' and p.role = 'store_staff'),
      'riders', (select count(*) from public.profiles p where p.role = 'rider' and public.rider_serves_store(p.id, p_store_id))));
end;
$$;

-- What a product description or its Telugu and Hindi names are drafted from. Admins.
create or replace function public.ai_admin_product_facts(p_query text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_q text := lower(trim(coalesce(p_query, '')));
begin
  perform public.ai_admin_require_admin();
  if v_q = '' then
    return '[]'::jsonb;
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'product_id', p.id, 'name', p.name, 'item_code', p.item_code, 'unit_label', p.unit_label,
             'brand', (select b.name from public.brands b where b.id = p.brand_id),
             'category', (select c.name from public.categories c where c.id = p.category_id),
             'parent_category', (select pc.name from public.categories c join public.categories pc on pc.id = c.parent_id where c.id = p.category_id),
             'is_veg', p.is_veg, 'tags', to_jsonb(p.tags), 'description', p.description, 'mrp', p.mrp, 'price', p.price,
             'names', coalesce((select jsonb_object_agg(n.lang, n.name) from public.product_names n where n.product_id = p.id), '{}'::jsonb)) order by x.exact desc, p.name)
      from (select p.id, (lower(p.item_code) = v_q or lower(p.name) = v_q) as exact from public.products p
             where p.owner_store_id is null and (lower(p.item_code) = v_q or p.name ilike '%' || v_q || '%')
             order by 2 desc, p.is_active desc, p.name limit 3) x
      join public.products p on p.id = x.id), '[]'::jsonb);
end;
$$;

-- A supplier's record for drafts and price lists: no contact name, phone, e-mail, address or GSTIN.
create or replace function public.ai_admin_supplier_facts(p_query text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_q text := lower(trim(coalesce(p_query, '')));
begin
  perform public.ai_admin_require_admin();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'supplier_id', s.id, 'name', s.name, 'lead_time_days', s.lead_time_days, 'payment_terms_days', s.payment_terms_days,
             'min_order_value', s.min_order_value, 'is_active', s.is_active,
             'open_orders', coalesce((select jsonb_agg(jsonb_build_object('purchase_order_id', po.id, 'po_number', po.po_number, 'status', po.status,
                                                                          'expected_at', po.expected_at, 'overdue', po.expected_at < current_date,
                                                                          'lines', (select count(*) from public.purchase_order_lines l where l.purchase_order_id = po.id))
                                                       order by po.created_at desc)
                                        from public.purchase_orders po where po.supplier_id = s.id and po.status in ('draft', 'sent', 'partly_received')), '[]'::jsonb),
             'deliveries_90d', (select count(*) from public.purchase_receipts r join public.purchase_orders po on po.id = r.purchase_order_id
                                 where po.supplier_id = s.id and r.received_at >= now() - interval '90 days'),
             'late_90d', (select count(*) from public.purchase_receipts r join public.purchase_orders po on po.id = r.purchase_order_id
                           where po.supplier_id = s.id and r.received_at >= now() - interval '90 days' and coalesce(r.days_late, 0) > 0),
             'claims_open', (select count(*) from public.supplier_claims c where c.supplier_id = s.id and c.status in ('open', 'claimed')),
             'claims_open_amount', (select coalesce(sum(c.amount), 0) from public.supplier_claims c where c.supplier_id = s.id and c.status in ('open', 'claimed')),
             'products', coalesce((select jsonb_agg(jsonb_build_object('product_id', sp.product_id, 'supplier_code', sp.supplier_code, 'name', p.name,
                                                                       'item_code', p.item_code, 'unit_label', p.unit_label, 'case_size', sp.case_size,
                                                                       'min_order_qty', sp.min_order_qty, 'last_price', sp.last_price, 'is_preferred', sp.is_preferred)
                                                    order by p.name)
                                     from (select * from public.supplier_products where supplier_id = s.id limit 300) sp join public.products p on p.id = sp.product_id), '[]'::jsonb))
           order by x.exact desc, s.name)
      from (select s.id, lower(s.name) = v_q as exact from public.suppliers s
             where v_q = '' or s.name ilike '%' || v_q || '%' order by 2 desc, s.is_active desc, s.name limit 3) x
      join public.suppliers s on s.id = x.id), '[]'::jsonb);
end;
$$;

-- A purchase order by its number, as the bill reader sees it (ai_po_context), with its id.
create or replace function public.ai_admin_po_context(p_po_number text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_id uuid;
begin
  perform public.ai_admin_require_admin();
  select id into v_id from public.purchase_orders where po_number = upper(trim(coalesce(p_po_number, '')));
  if v_id is null then
    return null;
  end if;
  return public.ai_po_context(v_id) || jsonb_build_object('purchase_order_id', v_id);
end;
$$;

-- Prices at a RATION location: the price now, MRP, RATION's price, the last cost and 28 days' sales,
-- for one item (p_query) or the items sold there. Admins (only they change these prices).
create or replace function public.ai_admin_price_facts(p_store_id uuid, p_query text default null, p_limit integer default 30)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_q text := lower(trim(coalesce(p_query, '')));
begin
  perform public.ai_admin_require_admin();
  if (select kind from public.stores where id = p_store_id) not in ('dark_store', 'godown') then
    raise exception 'NOT_A_RATION_LOCATION' using errcode = 'P0001';
  end if;
  return coalesce((
    select jsonb_agg(x order by (x->>'sold_28d')::int desc, x->>'name')
      from (select jsonb_build_object(
                     'product_id', p.id, 'name', p.name, 'item_code', p.item_code, 'unit_label', p.unit_label, 'mrp', p.mrp, 'ration_price', p.price,
                     'price', coalesce(i.price_override, p.price), 'own_price', i.price_override is not null,
                     'unit_cost', c.last_unit_cost, 'available', i.quantity - i.reserved,
                     'sold_28d', coalesce(sd.units, 0)) as x
              from public.inventory i
              join public.products p on p.id = i.product_id
              left join public.inventory_costs c on c.store_id = i.store_id and c.product_id = i.product_id
              left join lateral (select -sum(m.quantity)::int as units from public.stock_movements m
                                  where m.store_id = i.store_id and m.product_id = i.product_id and m.kind in ('sale', 'return')
                                    and m.created_at >= now() - interval '28 days') sd on true
             where i.store_id = p_store_id and i.listed and p.is_active and p.owner_store_id is null
               and (v_q = '' or lower(p.item_code) = v_q or p.name ilike '%' || v_q || '%')
               and (v_q <> '' or coalesce(sd.units, 0) > 0)
             order by coalesce(sd.units, 0) desc, p.name
             limit greatest(1, least(coalesce(p_limit, 30), 200))) y), '[]'::jsonb);
end;
$$;

-- A ticket's id by its number (support and admins), for a reply draft.
create or replace function public.ai_admin_ticket_id(p_ticket_number text)
returns uuid language plpgsql stable security definer set search_path = public as $$
begin
  perform public.ai_admin_require_support();
  return (select id from public.support_tickets where ticket_number = upper(trim(coalesce(p_ticket_number, ''))));
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 4. Grants: only the AI role runs these; the helpers run inside them only
-- ---------------------------------------------------------------------------------------------
revoke execute on function public.ai_admin_scope(uuid), public.ai_admin_require_admin(), public.ai_admin_require_support()
  from public, anon, authenticated, service_role;
revoke execute on function
  public.ai_admin_context(), public.ai_admin_sales(date, date, uuid), public.ai_admin_low_stock(uuid, integer, integer),
  public.ai_admin_expiring(uuid, integer), public.ai_admin_rider_performance(date, date, uuid), public.ai_admin_tickets(date, date),
  public.ai_admin_ratings(date, date), public.ai_admin_register_explain(uuid, text, date, date), public.ai_admin_register_mismatches(uuid, integer),
  public.ai_admin_period_figures(date, date, uuid), public.ai_admin_item_margins(date, date, uuid), public.ai_admin_stock_lost(date, date, uuid),
  public.ai_admin_ticket_queue(integer), public.ai_admin_duplicate_products(integer), public.ai_admin_rider_options(text),
  public.ai_admin_busy_hours(uuid, integer), public.ai_admin_product_facts(text), public.ai_admin_supplier_facts(text),
  public.ai_admin_po_context(text), public.ai_admin_price_facts(uuid, text, integer), public.ai_admin_ticket_id(text)
  from public, anon, authenticated, service_role;
grant execute on function
  public.ai_admin_context(), public.ai_admin_sales(date, date, uuid), public.ai_admin_low_stock(uuid, integer, integer),
  public.ai_admin_expiring(uuid, integer), public.ai_admin_rider_performance(date, date, uuid), public.ai_admin_tickets(date, date),
  public.ai_admin_ratings(date, date), public.ai_admin_register_explain(uuid, text, date, date), public.ai_admin_register_mismatches(uuid, integer),
  public.ai_admin_period_figures(date, date, uuid), public.ai_admin_item_margins(date, date, uuid), public.ai_admin_stock_lost(date, date, uuid),
  public.ai_admin_ticket_queue(integer), public.ai_admin_duplicate_products(integer), public.ai_admin_rider_options(text),
  public.ai_admin_busy_hours(uuid, integer), public.ai_admin_product_facts(text), public.ai_admin_supplier_facts(text),
  public.ai_admin_po_context(text), public.ai_admin_price_facts(uuid, text, integer), public.ai_admin_ticket_id(text),
  -- The existing reports the assistant reads (each checks that the person may read it).
  public.admin_failed_deliveries(date, date, uuid), public.admin_supplier_scorecard(integer),
  public.admin_reorder_suggestions(uuid, bigint, integer, integer)
  to ai_service;
