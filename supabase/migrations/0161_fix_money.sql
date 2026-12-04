-- 0161 (build "money", scheduled fixes from the 4 Dec 2026 code check): order money, refunds, profit
-- and reports. Each section names its TODO label; supabase/tests/fix-money.sql checks every fix.
--
--   1. R49  a free-delivery coupon no longer takes the delivery fee off a second time when a line
--           changes (order_totals_follow_lines).
--   2. R50  a failed refund opens a Console alert, is listed in Support > Failed refunds, and an admin
--           tries it again or records it paid by bank or UPI transfer.
--   3. R50, R39  the bill keeps a failed refund's line; the GSTIN of the delivery's state.
--
-- Replaced (create or replace, from their latest definitions): public.order_totals_follow_lines (0070),
-- public.console_alerts_to_ring (0156), public.order_bill (0141).
-- Altered: refunds (status check with 'paid_outside'; resolved_by, resolved_at, resolve_note,
-- paid_reference; trigger refunds_failed_alert), console_alerts (kind and close_reason checks; index
-- console_alerts_open_refund).
-- New: core.order_free_delivery, core.refund_failed_alert, core.failed_refund_json, core.gstin_state_rank,
-- public.admin_failed_refunds, public.admin_refund_retry, public.admin_refund_paid_outside.

-- ---------------------------------------------------------------------------------------------
-- 1. R49: a free-delivery coupon is not taken off the items again
-- ---------------------------------------------------------------------------------------------
-- place_order (0141) saves a free-delivery coupon as discount = the delivery fee it waived, with the
-- delivery fee 0, and leaves the discount out of the total. When a line changed (a short pick, a
-- cheaper replacement, a morning missing item), this took the discount off the items as well, so the
-- fee came off twice: about ₹30 too much refunded (prepaid) or too little collected (cash). Now the
-- items' discount is 0 for an order whose coupon is a free-delivery one; the saved discount stays as
-- the record of the fee waived (the bill and true profit already work out what was given).
-- Whether an order's coupon was a free-delivery one (its redemption names the coupon; the code is
-- the fallback for an order whose redemption row is gone), as the bill reads it.
create or replace function core.order_free_delivery(o public.orders)
returns boolean language sql stable security definer set search_path = public as $$
  select o.coupon_code is not null and o.delivery_fee = 0
     and (exists (select 1 from public.coupon_redemptions r join public.coupons c on c.id = r.coupon_id
                   where r.order_id = o.id and c.discount_type = 'free_delivery')
          or (not exists (select 1 from public.coupon_redemptions r where r.order_id = o.id)
              and exists (select 1 from public.coupons c where upper(c.code) = upper(o.coupon_code) and c.discount_type = 'free_delivery')));
$$;
revoke execute on function core.order_free_delivery(public.orders) from public, anon, authenticated, service_role;

create or replace function public.order_totals_follow_lines(p_order_id uuid)
returns void language sql security definer set search_path = public as $$
  update public.orders o2
     set subtotal = x.subtotal,
         total = greatest(0, x.subtotal - case when core.order_free_delivery(o2) then 0 else o2.discount end)
                 + o2.delivery_fee + o2.handling_fee + o2.tip
    from (select coalesce(sum(line_total), 0) as subtotal from public.order_items where order_id = p_order_id) x
   where o2.id = p_order_id;
  update public.payments p set amount = o2.total from public.orders o2 where o2.id = p_order_id and p.order_id = p_order_id and p.status = 'created';
$$;
revoke execute on function public.order_totals_follow_lines(uuid) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- 2. R50: a refund that fails is listed, alerts the Console and is settled by a person
-- ---------------------------------------------------------------------------------------------
-- A refund ends "failed" after 6 errors (record_refund_attempt, 0011) or when the gateway cancels it
-- (record_refund_event). Nothing retried it, nothing showed it, and the bill dropped its line. Now:
--  - a Console alert opens for it (kind refund_failed, admins; it rings once and stays open until
--    the refund is settled);
--  - Support > Failed refunds lists them; an admin tries it again (back to the queue) or records that
--    it was paid another way (a bank or UPI transfer, with its reference): status paid_outside. Either
--    is logged under that admin on the refund (resolved_by, resolved_at) and in the order's history.
--  - the bill keeps the line, marked failed (not counted as paid back).
-- A paid_outside refund is "not failed" everywhere the money is counted (refundable_amount,
-- queue_refund), so the same money cannot go back through the gateway again.
alter table public.refunds drop constraint refunds_status_check;
alter table public.refunds add constraint refunds_status_check
  check (status in ('pending', 'processing', 'submitted', 'processed', 'failed', 'paid_outside'));
alter table public.refunds
  add column resolved_by uuid references public.profiles (id) on delete set null,
  add column resolved_at timestamptz,
  add column resolve_note text check (resolve_note is null or char_length(resolve_note) <= 300),
  add column paid_reference text check (paid_reference is null or char_length(paid_reference) between 3 and 100);
create index refunds_failed_idx on public.refunds (updated_at desc) where status in ('failed', 'paid_outside');
comment on column public.refunds.resolved_by is 'Who tried a failed refund again or recorded it paid another way (0161), with resolved_at and resolve_note.';

alter table public.console_alerts drop constraint console_alerts_kind_check;
alter table public.console_alerts add constraint console_alerts_kind_check
  check (kind in ('low_stock', 'login_codes', 'cold_wait', 'road_map', 'no_rider', 'refund_failed'));
alter table public.console_alerts drop constraint console_alerts_close_reason_check;
alter table public.console_alerts add constraint console_alerts_close_reason_check
  check (close_reason in ('back_in_stock', 'level_changed', 'seen', 'not_listed', 'order_moved', 'road_map_back', 'rider_assigned',
                          'refund_retried', 'refund_paid', 'refund_done'));
create unique index console_alerts_open_refund on public.console_alerts ((details->>'refund_id')) where kind = 'refund_failed' and closed_at is null;

-- Opens the alert (once per refund while it is failed); closes it when the refund leaves "failed".
create or replace function core.refund_failed_alert()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  o public.orders%rowtype;
begin
  if new.status = 'failed' and old.status is distinct from 'failed' then
    select o2.* into o from public.payments p join public.orders o2 on o2.id = p.order_id where p.id = new.payment_id;
    insert into public.console_alerts (kind, store_id, details)
    values ('refund_failed', o.store_id,
            jsonb_build_object('refund_id', new.id, 'order_id', o.id, 'order_number', o.order_number, 'amount', new.amount,
                               'error', left(coalesce(new.last_error, ''), 200)))
    on conflict do nothing;
  elsif old.status = 'failed' and new.status is distinct from 'failed' then
    update public.console_alerts
       set closed_at = now(), updated_at = now(),
           close_reason = case new.status when 'paid_outside' then 'refund_paid' when 'pending' then 'refund_retried' else 'refund_done' end
     where kind = 'refund_failed' and closed_at is null and details->>'refund_id' = new.id::text;
  end if;
  return null;
end;
$$;
create trigger refunds_failed_alert after update of status on public.refunds
  for each row execute function core.refund_failed_alert();

-- Refunds already failed before this: their alerts open now.
insert into public.console_alerts (kind, store_id, details, opened_at)
select 'refund_failed', o.store_id,
       jsonb_build_object('refund_id', r.id, 'order_id', o.id, 'order_number', o.order_number, 'amount', r.amount, 'error', left(coalesce(r.last_error, ''), 200)),
       r.updated_at
  from public.refunds r join public.payments p on p.id = r.payment_id join public.orders o on o.id = p.order_id
 where r.status = 'failed'
on conflict do nothing;

-- Admins: the failed refunds (oldest first), and those settled in the last 30 days.
create or replace function public.admin_failed_refunds()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'failed', coalesce((select jsonb_agg(core.failed_refund_json(r) order by r.updated_at) from public.refunds r where r.status = 'failed'), '[]'::jsonb),
    'settled', coalesce((select jsonb_agg(core.failed_refund_json(r) order by r.resolved_at desc)
                           from public.refunds r where r.resolved_at >= now() - interval '30 days'), '[]'::jsonb));
end;
$$;

create or replace function core.failed_refund_json(r public.refunds)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', r.id, 'amount', r.amount, 'reason', r.reason, 'status', r.status, 'last_error', r.last_error, 'attempts', r.attempts,
    'asked_at', r.created_at, 'failed_at', r.updated_at,
    'order_id', o.id, 'order_number', o.order_number, 'store_code', s.code, 'customer_name', c.full_name,
    'provider', p.provider, 'method', p.method,
    'resolved_at', r.resolved_at, 'resolved_by_name', (select x.full_name from public.profiles x where x.id = r.resolved_by),
    'resolve_note', r.resolve_note, 'paid_reference', r.paid_reference,
    -- Whether trying again can work: the payment still holds the amount.
    'can_retry', r.status = 'failed' and public.refundable_amount(p.id) >= r.amount and p.provider_payment_id is not null)
    from public.payments p join public.orders o on o.id = p.order_id join public.stores s on s.id = o.store_id
    left join public.profiles c on c.id = o.user_id
   where p.id = r.payment_id;
$$;

-- Admins: try a failed refund again (back to the worker's queue, with fresh tries).
create or replace function public.admin_refund_retry(p_refund_id uuid, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r public.refunds%rowtype;
  o public.orders%rowtype;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into r from public.refunds where id = p_refund_id for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if r.status <> 'failed' then
    raise exception 'NOT_FAILED' using errcode = 'P0001';
  end if;
  -- Locks the payment as queue_refund does: nothing else may take the same money meanwhile.
  perform 1 from public.payments where id = r.payment_id for update;
  if public.refundable_amount(r.payment_id) < r.amount then
    raise exception 'REFUND_EXCEEDS_PAYMENT' using errcode = 'P0001';
  end if;
  update public.refunds
     set status = 'pending', attempts = 0, next_attempt_at = now(), last_error = null,
         resolved_by = auth.uid(), resolved_at = now(), resolve_note = left(coalesce(nullif(btrim(p_note), ''), 'Tried again'), 300)
   where id = r.id;
  select o2.* into o from public.payments p join public.orders o2 on o2.id = p.order_id where p.id = r.payment_id;
  perform public.append_order_event(o.id, o.status, format('Refund of ₹%s tried again', public.rupees_text(r.amount)), auth.uid());
  perform public.kick_payments_worker();
  return core.failed_refund_json((select x from public.refunds x where x.id = r.id));
end;
$$;

-- Admins: the failed refund was paid another way (a bank or UPI transfer): its reference, logged.
create or replace function public.admin_refund_paid_outside(p_refund_id uuid, p_reference text, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r public.refunds%rowtype;
  o public.orders%rowtype;
  v_ref text := btrim(coalesce(p_reference, ''));
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if char_length(v_ref) not between 3 and 100 then
    raise exception 'REFERENCE_REQUIRED' using errcode = 'P0001';
  end if;
  select * into r from public.refunds where id = p_refund_id for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if r.status <> 'failed' then
    raise exception 'NOT_FAILED' using errcode = 'P0001';
  end if;
  update public.refunds
     set status = 'paid_outside', paid_reference = v_ref, resolved_by = auth.uid(), resolved_at = now(),
         resolve_note = left(nullif(btrim(p_note), ''), 300)
   where id = r.id;
  select o2.* into o from public.payments p join public.orders o2 on o2.id = p.order_id where p.id = r.payment_id;
  perform public.append_order_event(o.id, o.status, format('Refund of ₹%s paid by bank or UPI transfer', public.rupees_text(r.amount)), auth.uid());
  return core.failed_refund_json((select x from public.refunds x where x.id = r.id));
end;
$$;

-- As 0156, with failed refunds ringing for admins (they stay on the Alerts list until settled).
create or replace function public.console_alerts_to_ring()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_admin boolean := public.is_admin();
begin
  if not (v_admin or public.current_role() = 'store_staff') then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', a.id, 'kind', a.kind, 'store_id', a.store_id, 'store_code', s.code, 'store_name', s.name,
                                        'details', a.details, 'opened_at', a.opened_at) order by a.opened_at)
      from public.console_alerts a
      left join public.stores s on s.id = a.store_id
     where a.closed_at is null and a.seen_at is null and a.kind in ('cold_wait', 'road_map', 'no_rider', 'refund_failed')
       and (v_admin or (a.kind in ('cold_wait', 'no_rider') and public.is_location_staff(a.store_id)))), '[]'::jsonb);
end;
$$;
-- ---------------------------------------------------------------------------------------------
-- 3. The bill: a failed refund keeps its line (R50); the company GSTIN of the delivery's state (R39)
-- ---------------------------------------------------------------------------------------------
-- As 0141, with two changes (marked 0161 inside):
--  - R50: a failed refund stays on the bill as "failed" (shown, not counted as paid back); one paid
--    another way shows as done by bank or UPI transfer.
--  - R39: the seller's GSTIN was the company's newest, whatever the state. Now the GSTIN registered in
--    the state the order is delivered in (its state as the address wrote it, or the GSTIN's first two
--    digits), else the home state's (as the Company page, 0113), else the newest. The same with one GSTIN.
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
           order by core.gstin_state_rank(coalesce(r.state_code, left(r.number, 2)), o.address_snapshot->>'state', e.state_code), r.valid_from desc
           limit 1) as gstin,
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
    -- 0161: a failed refund stays, marked failed and not counted; one paid by transfer shows as done.
    select case when f.status = 'processed' then coalesce(f.processed_at, f.created_at)
                when f.status = 'paid_outside' then coalesce(f.resolved_at, f.created_at) else f.created_at end as at, 'refund' as kind,
           'Refund: ' || case when ad.note is not null then regexp_replace(ad.note, '^₹[0-9.,]+ refunded: ', '')
                              when t.ticket_number is not null then 'help request #' || t.ticket_number
                              when f.reason ~ '^Support ' then 'help request #' || substr(f.reason, 9)
                              else coalesce(nullif(trim(f.reason), ''), 'refund') end as label,
           f.amount + case when f.status = 'failed' then 0 else wp.amount end as amount,
           case when f.status = 'paid_outside' then 'manual' else 'original' end as dest, p.method::text as method,
           case when f.status in ('processed', 'paid_outside') then 'done' when f.status = 'failed' then 'failed' else 'on_the_way' end as state,
           f.status <> 'failed' as counts, -1 as sign, case when f.status = 'failed' then 0 else wp.amount end as wallet_part
      from public.refunds f
      join public.payments p on p.id = f.payment_id
      cross join lateral (select coalesce(sum(w.amount), 0)::bigint as amount from public.wallet_transactions w
                           where w.split_refund_id = f.id and w.order_id = o.id and w.kind = 'refund' and w.amount > 0) wp
      left join public.order_adjustments ad on ad.refund_id = f.id
      left join public.support_refunds sr on sr.refund_id = f.id
      left join public.support_tickets t on t.id = sr.ticket_id
     where p.order_id = o.id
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

-- R39: how well a GSTIN's state fits an order: 0 the delivery's state, 1 the company's home state, 2 any
-- other. p_order_state is what the address holds: a state's name (as gst_state_name writes it) or
-- its two-digit code.
create or replace function core.gstin_state_rank(p_gstin_state text, p_order_state text, p_home_state text)
returns integer language sql immutable set search_path = public as $$
  select case
    when p_gstin_state is not null and nullif(btrim(p_order_state), '') is not null
         and (p_gstin_state = btrim(p_order_state) or lower(core.gst_state_name(p_gstin_state)) = lower(btrim(p_order_state))) then 0
    when p_gstin_state is not null and p_gstin_state = p_home_state then 1
    else 2 end;
$$;
revoke execute on function core.gstin_state_rank(text, text, text) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- 4. r3 money gaps: refunds left "submitted" are asked about; payment grace from when paying started
-- ---------------------------------------------------------------------------------------------
-- A refund the gateway accepted waits "submitted" for its webhook. A lost webhook left it there for good
-- (and the account deletion waiting on it). The payments worker now asks the gateway about refunds
-- submitted more than 6 hours ago, at most every 6 hours each (claim_submitted_refunds marks them
-- asked), and records the answer through record_refund_event as the webhook would.
create or replace function public.claim_submitted_refunds(p_hours integer default 6, p_limit integer default 10)
returns table (refund_id uuid, payment_id uuid, provider text, provider_order_id text, provider_payment_id text, provider_refund_id text, amount bigint, order_id uuid)
language plpgsql security definer set search_path = public as $$
begin
  return query
  with due as (
    select r.id from public.refunds r
     where r.status = 'submitted' and r.updated_at < now() - make_interval(hours => greatest(coalesce(p_hours, 6), 1))
     order by r.updated_at
     limit greatest(1, least(coalesce(p_limit, 10), 50))
     for update skip locked
  ), asked as (
    -- updated_at moves (the set_updated_at trigger): the next ask is p_hours later.
    update public.refunds r set updated_at = now() from due where r.id = due.id
    returning r.id, r.payment_id, r.provider_refund_id, r.amount
  )
  select a.id, a.payment_id, p.provider, p.provider_order_id, p.provider_payment_id, a.provider_refund_id, a.amount, p.order_id
    from asked a join public.payments p on p.id = a.payment_id;
end;
$$;

-- Payment grace: the worker gave a pending UPI (or authorized card) payment 3 hours from the ORDER's
-- creation, so a payment started long after (a standing order made the night before and paid in the
-- morning) got none, and was refunded as "after the order was cancelled". The gateway order is now
-- stamped when it is attached (the customer starts paying), and stale_unpaid_orders gives that time.
alter table public.payments add column provider_order_at timestamptz;
comment on column public.payments.provider_order_at is 'When the gateway order was attached (the customer started paying, 0161): the payment grace counts from here.';

-- As 0065, stamping when the gateway order was attached.
create or replace function public.attach_provider_order(p_order_id uuid, p_provider_order_id text, p_provider text default 'razorpay')
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_gateway(p_provider) then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  update public.payments
     set provider_order_id = p_provider_order_id, provider = p_provider, provider_order_at = now()
   where order_id = p_order_id and public.is_gateway(provider) and provider_payment_id is null and status in ('created', 'failed');
end;
$$;

-- As 0065, with payment_started_at: when the gateway order was attached (the order's creation for one
-- attached before 0161).
drop function public.stale_unpaid_orders(integer, integer);
create function public.stale_unpaid_orders(p_minutes integer default 30, p_limit integer default 20)
returns table (order_id uuid, provider text, provider_order_id text, created_at timestamptz, payment_started_at timestamptz)
language sql stable security definer set search_path = public as $$
  select o.id, g.provider, g.provider_order_id, o.created_at, coalesce(g.provider_order_at, o.created_at)
    from public.orders o
    left join lateral (
      select p.provider, p.provider_order_id, p.provider_order_at from public.payments p
       where p.order_id = o.id and public.is_gateway(p.provider) and p.provider_order_id is not null
       order by p.created_at limit 1) g on true
   where o.status = 'pending_payment' and coalesce(o.respond_by, o.created_at + make_interval(mins => p_minutes)) < now()
   order by o.created_at
   limit p_limit;
$$;

-- ---------------------------------------------------------------------------------------------
-- Grants (as 0062: nothing without a login; the helpers only inside the database)
-- ---------------------------------------------------------------------------------------------
revoke execute on function core.refund_failed_alert(), core.failed_refund_json(public.refunds)
  from public, anon, authenticated, service_role;
revoke execute on function public.admin_failed_refunds(), public.admin_refund_retry(uuid, text), public.admin_refund_paid_outside(uuid, text, text)
  from public, anon;
grant execute on function public.admin_failed_refunds(), public.admin_refund_retry(uuid, text), public.admin_refund_paid_outside(uuid, text, text)
  to authenticated;
revoke execute on function public.console_alerts_to_ring() from public, anon, service_role;
grant execute on function public.console_alerts_to_ring() to authenticated;
revoke execute on function public.claim_submitted_refunds(integer, integer), public.stale_unpaid_orders(integer, integer),
  public.attach_provider_order(uuid, text, text) from public, anon, authenticated;
grant execute on function public.claim_submitted_refunds(integer, integer), public.stale_unpaid_orders(integer, integer),
  public.attach_provider_order(uuid, text, text) to service_role;
