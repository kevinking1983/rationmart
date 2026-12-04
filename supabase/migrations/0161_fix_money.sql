-- 0161 (build "money", scheduled fixes from the 4 Dec 2026 code check): order money, refunds, profit
-- and reports. Each section names its TODO label; supabase/tests/fix-money.sql checks every fix.
--
--   1. R49  a free-delivery coupon no longer takes the delivery fee off a second time when a line
--           changes (order_totals_follow_lines).
--   2. R50  a failed refund opens a Console alert, is listed in Support > Failed refunds, and an admin
--           tries it again or records it paid by bank or UPI transfer.
--   3. R50, R39  the bill keeps a failed refund's line; the GSTIN of the delivery's state.
--   4. r3   the payments worker asks the gateway about refunds left "submitted"; an unpaid order's
--           grace counts from when paying started.
--   5. R4, b1  true profit, the What-if's margin and the morning break-even without GST; no phone
--           number as the What-if's "changed by".
--   6. R1   open dues hold an account's deletion.
--   7. R9, R18, R19  the erase blanks the AI report's note and the gateway's payment records; the
--           deleted phone kept as a keyed code; people no longer read payments.raw.
--   8. R40, R75  the referral reward is a setting (Wallet card), kept owed while the wallet is Off.
--   9. P7   cash reconciliation compares times with the India day's start and end.
--  10. b1   the notifier's AI sees a search only when 3 people made it.
--
-- Replaced (create or replace, from their latest definitions): public.order_totals_follow_lines (0070),
-- public.console_alerts_to_ring (0156), public.order_bill (0141), public.attach_provider_order (0065),
-- public.report_admin_margin_report_core (0141), public.admin_whatif_inputs (0155),
-- core.morning_break_even (0144), core.account_open_work (0112), public.admin_erase_account_now (0112),
-- core.account_deletion_run (0112), core.account_erase (0146), public.reward_referral_on_delivery (0114),
-- public.admin_wallet_settings (0114), public.cash_reconciliation (0020), public.ai_notify_context (0143).
-- Dropped and made again (their columns change): public.stale_unpaid_orders (0065: payment_started_at),
-- core.order_true_profit (0141: sale_gst, cost_gst).
-- Altered: refunds (status check with 'paid_outside'; resolved_by, resolved_at, resolve_note,
-- paid_reference; index refunds_failed_idx; trigger refunds_failed_alert), console_alerts (kind and
-- close_reason checks; index console_alerts_open_refund), payments (provider_order_at; select on every
-- column but raw for authenticated, none for anon), wallet_settings (referral_reward; trigger
-- wallet_settings_pay_owed_rewards), account_deletions (phone_hash comment; plain codes keyed in place).
-- New: core.order_free_delivery, core.refund_failed_alert, core.failed_refund_json, core.gstin_state_rank,
-- public.admin_failed_refunds, public.admin_refund_retry, public.admin_refund_paid_outside,
-- public.claim_submitted_refunds, core.fee_gst, core.hmac_sha256, core.phone_key, core.phone_keyed_code,
-- core.phone_keyed, core.phone_deleted_before, table referral_rewards_owed, core.pay_referral_reward,
-- core.pay_owed_referral_rewards, public.referral_reward, public.admin_update_referral_reward.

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
  -- extra_payment is the pay build's (0160), kept here.
  check (kind in ('low_stock', 'login_codes', 'cold_wait', 'road_map', 'no_rider', 'extra_payment', 'refund_failed'));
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
-- 5. R4: true profit without GST (order profit, Reports > Margin, What-if, the morning break-even)
-- ---------------------------------------------------------------------------------------------
-- True profit counted the GST we collect as our profit: prices and fees include GST, and the GST goes
-- to the government. Now profit = sale less the GST on it, less item costs without their GST (claimed
-- back), delivery cost and the bags' cost. sale_gst: the items' GST (as the bill and the books: before
-- the discount) and the fees' GST at 18 %; cost_gst: the GST inside the item costs. The other figures
-- (items, fees, item_cost ...) stay as charged, so the card adds up with the GST line.
create or replace function core.fee_gst(p_amount bigint)
returns bigint language sql immutable set search_path = public as $$
  select case when coalesce(p_amount, 0) > 0 then p_amount - round(p_amount * 100.0 / 118)::bigint else 0 end;
$$;

-- As 0141, with sale_gst and cost_gst, and profit without GST (0161).
drop function core.order_true_profit(uuid[]);
create function core.order_true_profit(p_order_ids uuid[])
returns table (order_id uuid, order_number text, store_id uuid, channel text, status text, placed_at timestamptz, delivered_at timestamptz,
               items bigint, fees bigint, bag_charge bigint, discount bigint, tip bigint, total bigint, item_cost bigint, cost_known boolean,
               drop_pay bigint, km_pay bigint, minimum_top_up bigint, delivery_cost bigint, shared_trip boolean, trip_orders integer,
               bag_cost bigint, sale_gst bigint, cost_gst bigint, profit bigint)
language sql stable security definer set search_path = public as $$
  with o as (
    select o.*, s.lat as s_lat, s.lng as s_lng
      from public.orders o join public.stores s on s.id = o.store_id
     where o.id = any (p_order_ids)
  ), costs as (
    select i.order_id, coalesce(sum(c.unit_cost * i.quantity), 0)::bigint as cost, bool_and(c.unit_cost is not null) as known,
           -- 0161: the GST on the items sold (the line's tax, as the bill and the books) and the GST inside
           -- their cost (cost prices include it; the books take it out, 0075), at the line's rate.
           coalesce(sum(i.tax_amount), 0)::bigint as item_tax,
           coalesce(round(sum(c.unit_cost * i.quantity * i.gst_rate / (100 + i.gst_rate))), 0)::bigint as cost_tax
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
           coalesce(c.item_tax, 0) as item_tax, coalesce(c.cost_tax, 0) as cost_tax,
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
  ), z as (
    -- 0161: the fees' GST at 18 % inside each part, as the bill splits them (delivery, small cart, bags,
    -- the rest as handling).
    select y.*,
           y.item_tax + core.fee_gst(y.delivery_fee) + core.fee_gst(least(greatest(y.small_order_fee, 0), greatest(y.handling_fee, 0)))
             + core.fee_gst(y.bag_part)
             + core.fee_gst(y.handling_fee - least(greatest(y.small_order_fee, 0), greatest(y.handling_fee, 0)) - y.bag_part) as s_gst
      from y
  )
  select y.id, y.order_number, y.store_id, y.channel, y.status::text, y.created_at, y.delivered_at,
         y.subtotal, y.delivery_fee + y.handling_fee - y.bag_part, y.bag_part, y.given, y.tip, y.total,
         coalesce(y.cost, 0), coalesce(y.known, y.subtotal = 0),
         y.d_pay, y.k_pay, y.top_up, y.d_pay + y.k_pay + y.top_up, coalesce(y.shared, false), coalesce(y.n, 1),
         y.bags_cost, y.s_gst, y.cost_tax,
         y.subtotal + (y.delivery_fee + y.handling_fee - y.bag_part) + y.bag_part - y.given - coalesce(y.cost, 0) - (y.d_pay + y.k_pay + y.top_up) - y.bags_cost
           - y.s_gst + y.cost_tax
    from z y;
$$;
revoke execute on function core.order_true_profit(uuid[]) from public, anon, authenticated, service_role;

-- As 0141, with each order's GST to pay (the sale's less the item costs', 0161) in 'orders'.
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
          'bag_cost', t.bag_cost, 'gst', t.sale_gst - t.cost_gst, 'profit', t.profit) order by t.profit, t.delivered_at)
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

-- As 0155, with the margin without GST (R4) and no phone number as the name of who changed an assumption (b1).
create or replace function public.admin_whatif_inputs()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_28 timestamptz := core.ist_day_start(core.ist_today() - 28);
  v_90 timestamptz := core.ist_day_start(core.ist_today() - 90);
  v_today timestamptz := core.ist_day_start(core.ist_today());
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'open', public.ai_feature_open('what_if'),
    'assumptions', (select jsonb_agg(jsonb_build_object('key', a.key, 'value', a.value, 'seed', a.seed, 'source', a.source, 'seed_source', a.seed_source,
                                                        'updated_at', a.updated_at,
                                                        -- 0161 (b1): the name only; the What-if service reads this, and a phone
                                                        -- number never goes to it.
                                                        'updated_by_name', (select coalesce(nullif(btrim(p.full_name), ''), 'An admin') from public.profiles p where p.id = a.updated_by))
                                     order by a.sort) from public.whatif_assumptions a),
    'real', jsonb_build_object(
      'rider_pay', (select jsonb_build_object('per_drop', r.own_per_drop, 'per_km', r.own_per_km, 'minimum', r.own_minimum,
                                              'company_per_drop', r.company_per_drop, 'company_per_km', r.company_per_km)
                      from public.rider_pay_rates r where r.id),
      'bag_fee', core.pricing_value('shared.bag_fee', null),
      'bag_cost', core.pricing_value('shared.bag_cost', null),
      'fees', jsonb_build_object(
        'ten_min', jsonb_build_object('min_order', core.pricing_value('ten_min.min_order', null), 'small_cart_fee', core.pricing_value('ten_min.small_cart_fee', null),
                                      'small_cart_below', core.pricing_value('ten_min.small_cart_below', null), 'delivery_fee', core.pricing_value('ten_min.delivery_fee', null),
                                      'free_delivery_from', core.pricing_value('ten_min.free_delivery_from', null)),
        'two_day', jsonb_build_object('min_order', core.pricing_value('two_day.min_order', null), 'small_cart_fee', core.pricing_value('two_day.small_cart_fee', null),
                                      'small_cart_below', core.pricing_value('two_day.small_cart_below', null), 'delivery_fee', core.pricing_value('two_day.delivery_fee', null),
                                      'free_delivery_from', core.pricing_value('two_day.free_delivery_from', null)),
        'b2b', jsonb_build_object('min_order', core.pricing_value('b2b.min_order', null), 'small_cart_fee', 0, 'small_cart_below', 0,
                                  'delivery_fee', core.pricing_value('b2b.delivery_fee', null), 'free_delivery_from', core.pricing_value('b2b.free_delivery_from', null))),
      -- Cost prices: items with a goods-received cost, and the margin on what sold in the last 28 days where the cost was known.
      'cost_items', (select count(distinct c.product_id) from public.inventory_costs c),
      'costed_lines', (select count(*) from public.orders o join public.order_items i on i.order_id = o.id join public.order_item_costs c on c.order_item_id = i.id
                        where o.status = 'delivered' and o.delivered_at >= v_28 and o.delivered_at < v_today),
      -- 0161 (R4): the margin without GST (the items' value less their GST, less the costs less theirs),
      -- as a share of what customers pay for the items, so the model's basket (with GST) times it is profit.
      'margin_pct', (select case when sum(i.line_total) > 0
                                 then round((sum(i.taxable_value) - sum(c.unit_cost * i.quantity * 100.0 / (100 + i.gst_rate))) * 100.0 / sum(i.line_total), 1) end
                       from public.orders o join public.order_items i on i.order_id = o.id join public.order_item_costs c on c.order_item_id = i.id
                      where o.status = 'delivered' and o.delivered_at >= v_28 and o.delivered_at < v_today and c.unit_cost is not null),
      'market_prices', (select count(distinct m.commodity) from public.market_prices m where m.price_date >= core.ist_today() - 30),
      'market_prices_on', (select max(m.price_date) from public.market_prices m),
      -- 0155: B2B. The saved businesses by type (the mix the What-if weighs the orders a week with), and B2B
      -- orders delivered in the last 28 days with the share that came from standing orders.
      'b2b', jsonb_build_object(
        'types', coalesce((select jsonb_object_agg(x.t, x.n) from (select business_type as t, count(*) as n from public.business_profiles
                                                                   where business_type is not null group by 1) x), '{}'::jsonb),
        'orders_28d', (select count(*) from public.orders o where o.channel = 'b2b' and o.status = 'delivered' and o.delivered_at >= v_28 and o.delivered_at < v_today),
        'avg_order_28d', (select round(avg(o.total - o.tip)) from public.orders o where o.channel = 'b2b' and o.status = 'delivered' and o.delivered_at >= v_28 and o.delivered_at < v_today),
        'standing_pct_28d', (select case when count(*) > 0 then round(count(*) filter (where o.standing_order_id is not null) * 100.0 / count(*), 1) end
                               from public.orders o where o.channel = 'b2b' and o.status = 'delivered' and o.delivered_at >= v_28 and o.delivered_at < v_today))),
    'stores', coalesce((select jsonb_agg(jsonb_build_object(
        'id', s.id, 'name', s.name, 'code', s.code, 'kind', s.kind,
        'section', case s.kind when 'dark_store' then 'ten_min' else 'two_day' end,
        'fees', jsonb_build_object(
          'min_order', core.pricing_value(case s.kind when 'dark_store' then 'ten_min' else 'two_day' end || '.min_order', s.id),
          'small_cart_fee', core.pricing_value(case s.kind when 'dark_store' then 'ten_min' else 'two_day' end || '.small_cart_fee', s.id),
          'small_cart_below', core.pricing_value(case s.kind when 'dark_store' then 'ten_min' else 'two_day' end || '.small_cart_below', s.id),
          'delivery_fee', core.pricing_value(case s.kind when 'dark_store' then 'ten_min' else 'two_day' end || '.delivery_fee', s.id),
          'free_delivery_from', core.pricing_value(case s.kind when 'dark_store' then 'ten_min' else 'two_day' end || '.free_delivery_from', s.id)),
        -- Real orders, the last 28 days (they replace the assumptions after launch).
        'orders_28d', (select count(*) from public.orders o where o.store_id = s.id and o.status = 'delivered' and o.delivered_at >= v_28 and o.delivered_at < v_today),
        'avg_basket_28d', (select round(avg(o.total - o.tip)) from public.orders o where o.store_id = s.id and o.status = 'delivered' and o.delivered_at >= v_28 and o.delivered_at < v_today))
        order by s.kind desc, s.name)
      from public.stores s where s.kind in ('dark_store', 'godown')), '[]'::jsonb),
    -- 0155: the B2B shops. self_delivery: the shop delivers itself and keeps its own minimum and fee (a tried B2B
    -- minimum or delivery fee changes only our own deliveries).
    'b2b_shops', coalesce((select jsonb_agg(jsonb_build_object(
        'id', s.id, 'name', s.name, 'code', s.code, 'kind', 'retailer', 'section', 'b2b',
        'self_delivery', coalesce((r->>'self_delivery')::boolean, false),
        'fees', jsonb_build_object('min_order', coalesce((r->>'min_order')::bigint, 0), 'small_cart_fee', 0, 'small_cart_below', 0,
                                   'delivery_fee', coalesce((r->>'delivery_fee')::bigint, 0), 'free_delivery_from', coalesce((r->>'free_delivery_from')::bigint, 0)),
        'orders_28d', (select count(*) from public.orders o where o.store_id = s.id and o.status = 'delivered' and o.delivered_at >= v_28 and o.delivered_at < v_today),
        'avg_basket_28d', (select round(avg(o.total - o.tip)) from public.orders o where o.store_id = s.id and o.status = 'delivered' and o.delivered_at >= v_28 and o.delivered_at < v_today))
        order by s.name)
      from public.stores s cross join lateral (select core.fee_rules(s.id) as r) f where s.kind = 'retailer'), '[]'::jsonb),
    -- Groups of items for a price change: the top two levels of the catalogue with their share of item
    -- sales in the last 90 days (null: nothing sold, the assumption group_share is used); b2b_share: of B2B sales.
    'categories', coalesce((
      with sold as (
        select p.category_id, sum(i.line_total) as v, sum(i.line_total) filter (where o.channel = 'b2b') as b
          from public.orders o join public.order_items i on i.order_id = o.id join public.products p on p.id = i.product_id
         where o.status = 'delivered' and o.delivered_at >= v_90 and o.delivered_at < v_today
         group by 1
      ), tot as (select sum(v) as t, sum(b) as tb from sold)
      select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'parent_name', pc.name,
                                          'share', case when (select t from tot) > 0
                                                        then round(coalesce((select sum(sold.v) from sold join public.categories c2 on c2.id = sold.category_id
                                                                              where c2.id = c.id or c2.parent_id = c.id), 0) * 100.0 / (select t from tot), 1) end,
                                          'b2b_share', case when (select tb from tot) > 0
                                                            then round(coalesce((select sum(sold.b) from sold join public.categories c2 on c2.id = sold.category_id
                                                                                  where c2.id = c.id or c2.parent_id = c.id), 0) * 100.0 / (select tb from tot), 1) end)
                       order by coalesce(pc.sort_order, c.sort_order), pc.name nulls first, c.sort_order, c.name)
        from public.categories c left join public.categories pc on pc.id = c.parent_id
       where c.is_active and c.owner_store_id is null and (c.parent_id is null or pc.parent_id is null)), '[]'::jsonb));
end;
$$;

-- As 0144, with the margin on morning items without GST (R4). The fee itself is left as it is (see the report).
create or replace function core.morning_break_even(p_store_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_stop numeric := coalesce(core.pricing_value('morning.stop_cost', p_store_id), 0);
  v_pct numeric := coalesce(core.pricing_value('morning.margin_pct', p_store_id), 0);
  v_override numeric := core.pricing_value('morning.break_even_override', p_store_id);
  v_small bigint := ceil(v_stop * v_pct / 100.0)::bigint;
  v_need bigint := v_stop::bigint + v_small;
  v_sale numeric;
  v_margin numeric;
  v_rate numeric;
  v_source text;
  v_be bigint;
begin
  if v_override is not null and v_override > 0 then
    v_be := v_override::bigint;
    v_rate := v_need / v_override;
    v_source := 'override';
  else
    -- 0161 (R4): the margin without GST: the price and the cost each less the GST inside them.
    select sum(x.price), sum((x.price - x.cost) * 100.0 / (100 + x.rate)) into v_sale, v_margin
      from (select core.morning_price(p_store_id, m.product_id) as price,
                   coalesce((select p.tax_rate from public.products p where p.id = m.product_id), 0) as rate,
                   coalesce((select c.last_unit_cost from public.inventory_costs c where c.store_id = p_store_id and c.product_id = m.product_id),
                            (select c.last_unit_cost from public.inventory_costs c where c.product_id = m.product_id order by c.updated_at desc limit 1)) as cost
              from public.morning_items m) x
     where x.cost is not null and x.price > 0;
    if v_sale > 0 and v_margin > 0 then
      v_rate := v_margin / v_sale;
      v_source := 'costs';
    else
      v_rate := (core.morning_settings()).unknown_cost_margin_pct / 100.0;
      v_source := 'estimate';
    end if;
    v_be := case when v_need = 0 then 0 else (ceil(v_need / v_rate / 1000.0) * 1000)::bigint end;
  end if;
  return jsonb_build_object('stop_cost', v_stop::bigint, 'small_margin', v_small, 'need', v_need, 'rate', round(v_rate, 4),
                            'break_even', v_be, 'source', v_source,
                            'free_from_deliveries', coalesce(core.pricing_value('morning.free_from_deliveries', p_store_id), 30)::integer);
end;
$$;


-- ---------------------------------------------------------------------------------------------
-- 6. R1: open dues hold back an account's deletion
-- ---------------------------------------------------------------------------------------------
-- Dues from a failed delivery (customer_dues, 0073) did not count as open work, so an account that
-- owed money was emptied after the grace days and the phone could start a fresh account. Now an open
-- due with money owed holds the erase (waiting_for 'dues') until it is paid or waived, as an open
-- order or refund does; an admin's "erase now" says OPEN_DUES.
-- As 0112, with open dues (0161).
create or replace function core.account_open_work(p_user uuid)
returns text language sql stable security definer set search_path = public as $$
  select case
    when exists (select 1 from public.orders o
                  where (o.user_id = p_user or o.rider_id = p_user)
                    and o.status in ('pending_payment', 'awaiting_confirmation', 'awaiting_customer', 'placed', 'accepted',
                                     'packing', 'ready', 'picked_up', 'out_for_delivery')) then 'open_orders'
    when exists (select 1 from public.refunds r join public.payments p on p.id = r.payment_id join public.orders o on o.id = p.order_id
                  where o.user_id = p_user and r.status in ('pending', 'processing', 'submitted')) then 'refunds'
    -- 0161 (R1): dues from a failed delivery still to pay.
    when exists (select 1 from public.customer_dues cd where cd.user_id = p_user and cd.status = 'open' and cd.owed > 0) then 'dues'
  end;
$$;

-- As 0112, with OPEN_DUES (0161).
create or replace function public.admin_erase_account_now(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  d public.account_deletions%rowtype;
  v_open text;
  v_summary jsonb;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into d from public.account_deletions where id = p_id;
  if not found or d.status <> 'waiting' then
    raise exception 'NOT_WAITING' using errcode = 'P0001';
  end if;
  if d.user_id = auth.uid() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  v_open := core.account_open_work(d.user_id);
  if v_open is not null then
    raise exception '%', case v_open when 'refunds' then 'OPEN_REFUNDS' when 'dues' then 'OPEN_DUES' else 'OPEN_ORDERS' end using errcode = 'P0001';
  end if;
  v_summary := core.account_deletion_run(p_id, auth.uid());
  if v_summary is null then
    raise exception 'OPEN_ORDERS' using errcode = 'P0001';
  end if;
  return v_summary;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 7. Deleting an account: the AI report's note (R9), a keyed code of the phone (R18), the gateway's
--    payment record (R19)
-- ---------------------------------------------------------------------------------------------
-- R18: account_deletions.phone_hash was the plain SHA-256 of the number. There are only about a
-- billion Indian mobile numbers, so anyone who read the table could try them all in minutes and get
-- the deleted person's number back. Now it is an HMAC-SHA256 with a key kept in the Vault
-- ('ration_phone_key', made on first use, read as the other server secrets are), written 'k1:' and
-- the hex code. The same number always gives the same code, so a "came back" check still matches:
-- core.phone_deleted_before(phone). The plain codes already kept are keyed in place (the key is
-- applied to the old code, which is why the key is applied to the SHA-256 of the number). Without a
-- Vault (the test database) no code is kept at all. core.phone_one_way stays as it is for the SMS
-- guard and the waitlist (their codes live for a day or two and are not kept after a deletion).

-- HMAC-SHA256 (RFC 2104) on the built-in sha256 (no pgcrypto needed).
create or replace function core.hmac_sha256(p_key bytea, p_data bytea)
returns bytea language plpgsql immutable set search_path = public as $$
declare
  v_key bytea := p_key;
  v_in bytea;
  v_out bytea;
  b integer;
  n integer;
begin
  if length(v_key) > 64 then
    v_key := sha256(v_key);
  end if;
  v_key := v_key || decode(repeat('00', 64 - length(v_key)), 'hex');
  v_in := v_key;
  v_out := v_key;
  for n in 0 .. 63 loop
    b := get_byte(v_key, n);
    v_in := set_byte(v_in, n, b # 54);    -- 0x36
    v_out := set_byte(v_out, n, b # 92);  -- 0x5c
  end loop;
  return sha256(v_out || sha256(v_in || p_data));
end;
$$;

-- The key, from the Vault (made there on first use). Null without a Vault.
create or replace function core.phone_key()
returns bytea language plpgsql security definer set search_path = public as $$
declare
  v_key text;
begin
  if to_regclass('vault.decrypted_secrets') is null then
    return null;
  end if;
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'ration_phone_key';
  if v_key is null then
    begin
      perform vault.create_secret(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'ration_phone_key',
                                  'Key for the one-way code of a deleted account''s phone number (0161)');
    exception when unique_violation then
      null;  -- made at the same moment by another call
    end;
    select decrypted_secret into v_key from vault.decrypted_secrets where name = 'ration_phone_key';
  end if;
  return case when v_key is not null then convert_to(v_key, 'UTF8') end;
end;
$$;

-- The kept code of a plain SHA-256 code (as core.phone_one_way writes it).
create or replace function core.phone_keyed_code(p_plain text)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_key bytea;
begin
  if p_plain is null then
    return null;
  end if;
  v_key := core.phone_key();
  return case when v_key is not null then 'k1:' || encode(core.hmac_sha256(v_key, convert_to(p_plain, 'UTF8')), 'hex') end;
end;
$$;

-- The kept code of a phone number, however it is written (+91, 0, spaces): null for no number.
create or replace function core.phone_keyed(p_phone text)
returns text language sql security definer set search_path = public as $$
  select case when length(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g')) >= 10
              then core.phone_keyed_code(core.phone_one_way('91' || right(regexp_replace(p_phone, '\D', '', 'g'), 10))) end;
$$;

-- "Came back": whether an account on this number was deleted before.
create or replace function core.phone_deleted_before(p_phone text)
returns boolean language sql security definer set search_path = public as $$
  select coalesce((select exists (select 1 from public.account_deletions d
                                   where d.status = 'done' and d.phone_hash = core.phone_keyed(p_phone))), false);
$$;

comment on column public.account_deletions.phone_hash is
  'A keyed one-way code of the phone number (0161: ''k1:'' HMAC-SHA256, key in the Vault), kept for dues and the cash-on-delivery rule; matched with core.phone_deleted_before.';

-- The plain codes kept until now: keyed in place, or blanked where there is no key.
do $$
begin
  if exists (select 1 from public.account_deletions where phone_hash is not null and phone_hash not like 'k1:%') then
    update public.account_deletions set phone_hash = core.phone_keyed_code(phone_hash)
     where phone_hash is not null and phone_hash not like 'k1:%';
  end if;
end $$;

-- As 0112, with the keyed code (0161, R18).
create or replace function core.account_deletion_run(p_id uuid, p_by uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  d public.account_deletions%rowtype;
  v_open text;
  v_summary jsonb;
begin
  select * into d from public.account_deletions where id = p_id for update;
  if not found or d.status <> 'waiting' then
    return null;
  end if;
  v_open := core.account_open_work(d.user_id);
  if v_open is not null then
    update public.account_deletions set waiting_for = v_open where id = p_id and waiting_for is distinct from v_open;
    return null;
  end if;
  update public.account_deletions set phone_hash = coalesce(phone_hash, core.phone_keyed((select phone from public.profiles where id = d.user_id)))
   where id = p_id;
  v_summary := core.account_erase(d.user_id, p_by);
  update public.account_deletions set status = 'done', done_at = now(), done_by = p_by, waiting_for = null, summary = v_summary where id = p_id;
  return v_summary;
end;
$$;

-- R19: the gateway's full record of a payment (payments.raw: the UPI ID, the card's bank) was
-- readable by everyone who can read the payment row: the customer, support, and a shop's and a
-- location's people. No screen reads it; the payment workers (service key) and the database do. Now
-- people read every column but raw, and the erase empties it (and a dues payment's) for the account.
do $$
declare
  v_cols text;
begin
  select string_agg(quote_ident(attname), ', ' order by attnum) into v_cols
    from pg_attribute where attrelid = 'public.payments'::regclass and attnum > 0 and not attisdropped and attname <> 'raw';
  execute 'revoke select on table public.payments from anon, authenticated';
  execute format('grant select (%s) on table public.payments to authenticated', v_cols);
end $$;

-- As 0146, with the AI report's note (R9) and the gateway's records (R19) (0161).
create or replace function core.account_erase(p_user uuid, p_by uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_profile public.profiles%rowtype;
  v_kind text;
  v_erased jsonb := '{}'::jsonb;
  v_kept jsonb;
  v_n integer;
  r_n integer;
  v_auth boolean := true;
  v_set text;
  r record;
  -- Kept: money, orders, the B2B buyer's tax details, ratings, staff tables, and tables handled below.
  v_keep text[] := array['profiles', 'customer_dues', 'business_profiles', 'coupons', 'order_ratings', 'delivery_ratings',
                         'owners', 'store_members', 'support_agents', 'admin_auto_work', 'two_step_resets', 'photo_requests'];
begin
  select * into v_profile from public.profiles where id = p_user for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  v_kind := coalesce(core.account_kind(p_user), 'customer');

  if v_kind = 'customer' then
    -- The AI's readings of the person's handwritten lists hold their words, whoever asked for the
    -- reading (often the store): the text goes, the counts stay (0127). Before the lists themselves
    -- go, so the readings of deleted lists are found too.
    update public.ai_recommendations a
       set input_summary = null, output = null, final_output = null, text_deleted_at = coalesce(a.text_deleted_at, now())
     where a.subject_type = 'photo_request'
       and a.subject_id in (select pr.id::text from public.photo_requests pr where pr.user_id = p_user)
       and (a.input_summary is not null or a.output is not null or a.final_output is not null);
    get diagnostics v_n = row_count;
    if v_n > 0 then v_erased := v_erased || jsonb_build_object('photo_readings', v_n); end if;
    -- Photo orders that never became an order go; those that did keep their photos with the bill.
    delete from public.photo_requests pr where pr.user_id = p_user and not exists (select 1 from public.orders o where o.photo_request_id = pr.id);
    get diagnostics v_n = row_count;
    if v_n > 0 then v_erased := v_erased || jsonb_build_object('photo_requests', v_n); end if;
    -- Kept photo orders (they became orders): the customer's note and what was agreed on the
    -- store's confirmation call (0121) are the person's own words, so they go.
    update public.photo_requests set note = null, agreed_note = null
     where user_id = p_user and (note is not null or agreed_note is not null);
    get diagnostics v_n = row_count;
    if v_n > 0 then v_erased := v_erased || jsonb_build_object('photo_request_notes', v_n); end if;
    -- The words the store read from the kept lists (the lines themselves stay with the bill).
    update public.photo_request_lines l set written = null
      from public.photo_requests pr
     where pr.id = l.request_id and pr.user_id = p_user and l.written is not null;
    get diagnostics v_n = row_count;
    if v_n > 0 then v_erased := v_erased || jsonb_build_object('photo_request_lines', v_n); end if;
    -- The calls and messages on the person's photo orders (0121): the messages both ways and the
    -- call outcomes' notes hold the person's words, so the rows go (the loop below would remove them
    -- by user_id too; doing it here keeps it true if that column ever changes).
    delete from public.photo_request_events where user_id = p_user;
    get diagnostics v_n = row_count;
    if v_n > 0 then v_erased := v_erased || jsonb_build_object('photo_request_events', v_n); end if;
    -- Shopping history (views, searches, cart changes).
    delete from public.analytics_events where user_id = p_user;
    get diagnostics v_n = row_count;
    if v_n > 0 then v_erased := v_erased || jsonb_build_object('analytics_events', v_n); end if;
    -- Everything else that belongs only to the person (it would go with the profile): addresses, cart,
    -- preferences, pairings, stock alerts, plans, reviews, push tokens, waitlists, sign-ups, and tables
    -- added later that point to the person the same way.
    for r in
      select c.conrelid::regclass::text as tbl, a.attname::text as col
        from pg_constraint c
        join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
       where c.contype = 'f' and c.confdeltype = 'c' and array_length(c.conkey, 1) = 1
         and c.confrelid in ('public.profiles'::regclass, 'auth.users'::regclass)
         and a.attname = 'user_id'
         and c.conrelid::regclass::text <> all (v_keep)
       order by 1
    loop
      execute format('delete from %s where %I = $1', r.tbl, r.col) using p_user;
      get diagnostics v_n = row_count;
      if v_n > 0 then v_erased := v_erased || jsonb_build_object(r.tbl, v_n); end if;
    end loop;
    -- Past orders: the street address goes, the area and pincode stay. The delivery point stays only
    -- where a rider was paid by the distance to it. A B2B order's buyer details stay (the invoice).
    update public.orders o
       set address_snapshot = jsonb_strip_nulls(jsonb_build_object(
             'label', o.address_snapshot->'label', 'area', o.address_snapshot->'area', 'city', o.address_snapshot->'city',
             'state', o.address_snapshot->'state', 'pincode', o.address_snapshot->'pincode', 'erased', true)
             || case when o.rider_id is not null
                       or exists (select 1 from public.rider_tab_lines l where l.order_id = o.id)
                       or exists (select 1 from public.failed_deliveries f where f.order_id = o.id)
                     then jsonb_strip_nulls(jsonb_build_object('lat', o.address_snapshot->'lat', 'lng', o.address_snapshot->'lng'))
                     else '{}'::jsonb end),
           customer_note = null
     where o.user_id = p_user and o.business_snapshot is null and o.address_snapshot is not null
       and not (o.address_snapshot ? 'erased');
    get diagnostics v_n = row_count;
    if v_n > 0 then v_erased := v_erased || jsonb_build_object('order_addresses', v_n); end if;
    -- money build (0161, R19): the gateway's full record of each payment (it holds the UPI ID, the
    -- card's bank and the like). The payment rows stay (amount, status, method, references).
    update public.payments p set raw = null
      from public.orders o
     where o.id = p.order_id and o.user_id = p_user and p.raw is not null;
    get diagnostics v_n = row_count;
    update public.customer_dues_payments dp set raw = null
      from public.customer_dues cd
     where cd.id = dp.dues_id and cd.user_id = p_user and dp.raw is not null;
    get diagnostics r_n = row_count;
    v_n := v_n + r_n;
    if v_n > 0 then v_erased := v_erased || jsonb_build_object('payment_records', v_n); end if;
    update public.orders set customer_note = null where user_id = p_user and customer_note is not null;
    update public.order_ratings set note = null where user_id = p_user and note is not null;
    -- Help requests stay (refund approvals hang on them); the customer's own words go.
    update public.support_messages set body = '(Removed when the account was deleted)', attachments = '{}'
     where author_id = p_user and body is distinct from '(Removed when the account was deleted)';
    get diagnostics v_n = row_count;
    if v_n > 0 then v_erased := v_erased || jsonb_build_object('support_messages', v_n); end if;
  else
    -- A delivery partner: offline at once, live position and phones gone; pay records stay.
    delete from public.rider_locations where rider_id = p_user;
    delete from public.push_tokens where user_id = p_user;
    update public.rider_offers set status = 'cancelled', closed_at = now() where rider_id = p_user and status = 'offered';
  end if;

  -- Anything the person wrote on another customer's photo order (a store message, a call note): the
  -- words go, the record of the call stays for that order.
  update public.photo_request_events set body = null where by_user = p_user and body is not null;
  get diagnostics v_n = row_count;
  if v_n > 0 then v_erased := v_erased || jsonb_build_object('photo_request_texts', v_n); end if;

  -- Where the person shared their own location for someone else's order (0120): their point and,
  -- when shared, their phone sit on the asker's request, so the request goes (an address made from
  -- it keeps its own copy, as any address does).
  delete from public.location_requests where answered_by = p_user;
  get diagnostics v_n = row_count;
  if v_n > 0 then v_erased := v_erased || jsonb_build_object('location_answers', v_n); end if;

  -- What was asked of the AI (the text); the counts stay for the AI scorecard.
  update public.ai_recommendations
     set input_summary = null, output = null, final_output = null, text_deleted_at = coalesce(text_deleted_at, now())
   where requested_by = p_user and (input_summary is not null or output is not null or final_output is not null);
  get diagnostics v_n = row_count;
  if v_n > 0 then v_erased := v_erased || jsonb_build_object('ai_texts', v_n); end if;

  -- money build (0161, R9): a report the person made on an AI answer: their own note goes and the
  -- report no longer points to them (what was asked and answered stays, already without phone numbers
  -- or e-mail addresses, for the AI scorecard).
  update public.ai_reports set note = null, reporter_id = null where reporter_id = p_user;
  get diagnostics v_n = row_count;
  if v_n > 0 then v_erased := v_erased || jsonb_build_object('ai_reports', v_n); end if;

  -- rv-notify (0146): the waitlist without a login (0139) keeps a phone number, not an account, so
  -- the loop above never reaches it: the sign-ups for this person's number go with the account, and
  -- the record of tries for it (the log keeps only last digits, as for Remove a number).
  if v_profile.phone is not null and right(regexp_replace(v_profile.phone, '\D', '', 'g'), 10) ~ '^[6-9][0-9]{9}$' then
    delete from public.open_waitlist where phone = '91' || right(regexp_replace(v_profile.phone, '\D', '', 'g'), 10);
    get diagnostics v_n = row_count;
    delete from public.open_waitlist_tries where phone_hash = core.phone_one_way('91' || right(regexp_replace(v_profile.phone, '\D', '', 'g'), 10));
    if v_n > 0 then v_erased := v_erased || jsonb_build_object('open_waitlist', v_n); end if;
  end if;

  update public.profiles
     set full_name = case when v_kind = 'rider' then 'Deleted delivery partner' else 'Deleted customer' end,
         phone = null, email = null, avatar_url = null, referral_code = null
   where id = p_user;

  -- The login: no phone, no e-mail, no way back in. Columns and tables are checked first (the test
  -- database has a small copy of auth.users). Without the rights, the rest still counts and the
  -- Console shows that the login needs removing by hand.
  begin
    select string_agg(format('%I = %s', c.column_name, case c.column_name when 'raw_user_meta_data' then '''{}''::jsonb'
                                                                          when 'phone_change' then ''''''
                                                                          when 'email_change' then ''''''
                                                                          else 'null' end), ', ')
      into v_set
      from information_schema.columns c
     where c.table_schema = 'auth' and c.table_name = 'users'
       and c.column_name in ('phone', 'email', 'phone_change', 'email_change', 'raw_user_meta_data');
    if v_set is not null then
      execute format('update auth.users set %s where id = $1', v_set) using p_user;
    end if;
    if to_regclass('auth.identities') is not null then execute 'delete from auth.identities where user_id = $1' using p_user; end if;
    if to_regclass('auth.sessions') is not null then execute 'delete from auth.sessions where user_id = $1' using p_user; end if;
    if to_regclass('auth.refresh_tokens') is not null then execute 'delete from auth.refresh_tokens where user_id::text = $1::text' using p_user; end if;
    if to_regclass('auth.mfa_factors') is not null then execute 'delete from auth.mfa_factors where user_id = $1' using p_user; end if;
  exception when insufficient_privilege then
    v_auth := false;
  end;

  v_kept := jsonb_strip_nulls(jsonb_build_object(
    'orders', (select count(*) from public.orders where user_id = p_user or rider_id = p_user),
    'wallet_balance', v_profile.wallet_balance,
    'wallet_entries', (select count(*) from public.wallet_transactions where user_id = p_user),
    'dues', (select count(*) from public.customer_dues where user_id = p_user),
    'help_requests', (select count(*) from public.support_tickets where user_id = p_user),
    'business_details', (select count(*) from public.business_profiles where user_id = p_user)));
  return jsonb_build_object('kind', v_kind, 'erased', v_erased, 'kept', v_kept, 'login_removed', v_auth, 'by', p_by);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 8. R40, R75 (part): the referral reward is a setting, and kept owed while the wallet is Off
-- ---------------------------------------------------------------------------------------------
-- The reward (₹50 to both sides at the friend's first delivery) was fixed in the code. Now it is
-- wallet_settings.referral_reward (paise, default ₹50, the owner's decision), changed on the Wallet
-- card in Console > Settings and logged with the wallet's other changes (label "wallet"). The apps
-- read it with referral_reward(). While the wallet was Off the reward was skipped for good: now it is
-- kept owed (referral_rewards_owed, at the amount of that day) and paid when the wallet is switched
-- On. What happens to a reward after a full refund is not changed (To-discuss #181).
alter table public.wallet_settings
  add column referral_reward bigint not null default 5000 check (referral_reward between 0 and 100000);

create table public.referral_rewards_owed (
  -- The friend's first delivered order.
  order_id uuid primary key references public.orders (id) on delete cascade,
  friend_id uuid not null references public.profiles (id),
  referrer_id uuid not null references public.profiles (id),
  -- Paise, to each of the two.
  amount bigint not null check (amount > 0),
  created_at timestamptz not null default now(),
  paid_at timestamptz
);
create index referral_rewards_owed_unpaid on public.referral_rewards_owed (created_at) where paid_at is null;
alter table public.referral_rewards_owed enable row level security;
create policy "referral_rewards_owed admin read" on public.referral_rewards_owed for select using (public.is_admin());
revoke all on table public.referral_rewards_owed from public, anon, authenticated;
grant select on table public.referral_rewards_owed to authenticated, service_role;
comment on table public.referral_rewards_owed is
  'Referral rewards earned while the wallet was Off (0161): paid to both sides when the wallet is switched On.';

-- Pays one reward to both sides (the wallet must be On).
create or replace function core.pay_referral_reward(p_order uuid, p_friend uuid, p_referrer uuid, p_amount bigint)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_amount is null or p_amount <= 0
     or exists (select 1 from public.wallet_transactions where kind = 'referral' and order_id = p_order) then
    return;
  end if;
  update public.profiles set wallet_balance = wallet_balance + p_amount where id in (p_friend, p_referrer);
  insert into public.wallet_transactions (user_id, amount, kind, order_id, note) values
    (p_friend, p_amount, 'referral', p_order, 'Welcome reward for using a referral code'),
    (p_referrer, p_amount, 'referral', p_order, 'Reward for referring a friend');
end;
$$;

-- As 0114, with the amount from the setting and the reward kept owed while the wallet is Off (0161).
create or replace function public.reward_referral_on_delivery()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_referrer uuid;
  v_reward bigint := coalesce((select referral_reward from public.wallet_settings where id), 5000);
begin
  if new.status <> 'delivered' or old.status = 'delivered' then return new; end if;
  select referred_by into v_referrer from public.profiles where id = new.user_id;
  if v_referrer is null then return new; end if;
  -- only the first delivered order counts
  if exists (select 1 from public.orders where user_id = new.user_id and status = 'delivered' and id <> new.id) then return new; end if;
  if exists (select 1 from public.wallet_transactions where kind = 'referral' and order_id = new.id) then return new; end if;
  if v_reward <= 0 then return new; end if;
  -- The reward is wallet money (0114): while the wallet is Off it is kept owed and paid when it is On (0161).
  if not core.wallet_on() then
    insert into public.referral_rewards_owed (order_id, friend_id, referrer_id, amount)
    values (new.id, new.user_id, v_referrer, v_reward) on conflict (order_id) do nothing;
    return new;
  end if;
  perform core.pay_referral_reward(new.id, new.user_id, v_referrer, v_reward);
  return new;
end;
$$;

-- The wallet switched On: the rewards kept owed are paid.
create or replace function core.pay_owed_referral_rewards()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  r record;
begin
  for r in select * from public.referral_rewards_owed where paid_at is null order by created_at for update loop
    perform core.pay_referral_reward(r.order_id, r.friend_id, r.referrer_id, r.amount);
    update public.referral_rewards_owed set paid_at = now() where order_id = r.order_id;
  end loop;
  return null;
end;
$$;
create trigger wallet_settings_pay_owed_rewards after update of is_on on public.wallet_settings
  for each row when (new.is_on and not old.is_on) execute function core.pay_owed_referral_rewards();

-- For everyone (no login needed, as wallet_is_on): the reward each side gets, in paise.
create or replace function public.referral_reward()
returns bigint language sql stable security definer set search_path = public as $$
  select coalesce((select referral_reward from public.wallet_settings where id), 5000);
$$;

-- As 0114, with the referral reward and what is owed (0161).
create or replace function public.admin_wallet_settings()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return (select jsonb_build_object('is_on', s.is_on, 'updated_at', s.updated_at,
                                    'updated_by_name', (select p.full_name from public.profiles p where p.id = s.updated_by),
                                    'customers_with_balance', (select count(*) from public.profiles where wallet_balance > 0),
                                    'balances', coalesce((select sum(wallet_balance) from public.profiles where wallet_balance > 0), 0),
                                    'wallet_by_default', (select count(*) from public.customer_preferences where refund_to = 'wallet'),
                                    -- 0161
                                    'referral_reward', s.referral_reward,
                                    'referral_owed', (select count(*) from public.referral_rewards_owed where paid_at is null),
                                    'referral_owed_amount', coalesce((select sum(2 * amount) from public.referral_rewards_owed where paid_at is null), 0))
            from public.wallet_settings s where s.id);
end;
$$;

-- Admins: the referral reward, logged under the admin (the wallet's log_setting_change trigger).
create or replace function public.admin_update_referral_reward(p_amount bigint)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if p_amount is null or p_amount not between 0 and 100000 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  update public.wallet_settings set referral_reward = p_amount, updated_by = auth.uid(), updated_at = now()
   where id and referral_reward is distinct from p_amount;
  return public.admin_wallet_settings();
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 9. P7: cash reconciliation compares times with the day's start and end
-- ---------------------------------------------------------------------------------------------
-- Each collection and handover time was turned into an India date before comparing, so no index
-- could be used. Now the times are compared with the India day's start and end: the same rows.
-- As 0020 (0161).
create or replace function public.cash_reconciliation(p_day date default null, p_store_id uuid default null)
returns table (rider_id uuid, rider_name text, rider_phone text, orders integer, cash_collected bigint, upi_collected bigint, cash_handed_over bigint, cash_due bigint)
language sql stable security definer set search_path = public as $$
  with d as (select core.ist_day_start(p_day) as day_start,
                    core.ist_day_start(coalesce(p_day, (now() at time zone 'Asia/Kolkata')::date) + 1) as day_end),
  coll as (
    select p.collected_by as rider_id, count(*)::integer as orders,
           coalesce(sum(p.amount) filter (where p.collected_via = 'cash'), 0)::bigint as cash,
           coalesce(sum(p.amount) filter (where p.collected_via = 'upi'), 0)::bigint as upi
      from public.payments p join public.orders o on o.id = p.order_id, d
     where p.provider = 'cod' and p.collected_at >= d.day_start and p.collected_at < d.day_end
       and (p_store_id is null or o.store_id = p_store_id) and public.is_location_staff(o.store_id)
     group by p.collected_by
  ),
  hand as (
    select h.rider_id, sum(h.amount)::bigint as amount
      from public.cash_handovers h, d
     where h.created_at >= d.day_start and h.created_at < d.day_end and (p_store_id is null or h.store_id = p_store_id)
       and public.is_location_staff(h.store_id)
     group by h.rider_id
  )
  select r.id, r.full_name, r.phone, coalesce(c.orders, 0), coalesce(c.cash, 0), coalesce(c.upi, 0), coalesce(h.amount, 0),
         coalesce(c.cash, 0) - coalesce(h.amount, 0)
    from public.profiles r
    left join coll c on c.rider_id = r.id
    left join hand h on h.rider_id = r.id
   where c.rider_id is not null or h.rider_id is not null
   order by r.full_name;
$$;

-- ---------------------------------------------------------------------------------------------
-- 10. b1: the notifier's AI sees a search only when 3 people made it
-- ---------------------------------------------------------------------------------------------
-- ai_notify_context passed on any search typed 3 times in 30 days, so one person searching their
-- own name, number or address 3 times put it in front of the AI. Now a search counts only when 3
-- different people (or sessions, before login) made it, and never one with 6 or more digits or an
-- '@'. The festivals coming are counted from India's date. The rest as 0143.
create or replace function public.ai_notify_context()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  perform core.notify_admin_only();
  return jsonb_build_object(
    'today', v_today,
    'topics', coalesce((select jsonb_agg(jsonb_build_object('key', t.key, 'name', t.name, 'occasion', t.occasion, 'date_from', t.date_from, 'date_to', t.date_to,
                                                         'mentions', t.mentions, 'status', t.status,
                                                         'phrases', coalesce((select jsonb_agg(p.body order by p.created_at) from public.notify_phrases p
                                                                               where p.topic_id = t.id and p.status = 'approved'), '[]'::jsonb))
                                      order by t.sort_order) from public.notify_topics t), '[]'::jsonb),
    'item_groups', coalesce((select jsonb_agg(jsonb_build_object('key', g.key, 'label', g.label) order by g.sort_order) from public.notify_item_groups g), '[]'::jsonb),
    'festivals', coalesce((select jsonb_agg(jsonb_build_object('name', f.name, 'day', fd.day) order by fd.day)
                             from public.festivals f join public.festival_dates fd on fd.festival_id = f.id
                            where f.active and fd.day between v_today and v_today + 90), '[]'::jsonb),
    'searches', coalesce((select jsonb_agg(jsonb_build_object('query', q.query, 'last_30_days', q.now_n, 'the_30_before', q.before_n) order by q.now_n desc)
                            from (select lower(btrim(e.query)) as query,
                                         count(*) filter (where e.created_at > now() - interval '30 days') as now_n,
                                         count(*) filter (where e.created_at <= now() - interval '30 days') as before_n
                                    from public.analytics_events e
                                   where e.event = 'search' and e.created_at > now() - interval '60 days' and length(btrim(coalesce(e.query, ''))) between 2 and 40
                                     and e.query !~ '[0-9]{6}' and e.query !~ '\d[\d -]{5,}\d' and position('@' in e.query) = 0
                                   group by 1
                                  having count(distinct coalesce(e.user_id::text, e.session_id)) filter (where e.created_at > now() - interval '30 days') >= 3
                                   order by 2 desc limit 30) q), '[]'::jsonb));
end;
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
revoke execute on function core.fee_gst(bigint), core.order_true_profit(uuid[]) from public, anon, authenticated, service_role;
revoke execute on function public.report_admin_margin_report_core(date, date, uuid, uuid[], uuid[]) from public, anon, authenticated, service_role;
-- 0161 sections 7 to 10.
revoke execute on function core.hmac_sha256(bytea, bytea), core.phone_key(), core.phone_keyed_code(text), core.phone_keyed(text),
  core.phone_deleted_before(text), core.pay_referral_reward(uuid, uuid, uuid, bigint), core.pay_owed_referral_rewards()
  from public, anon, authenticated, service_role;
revoke execute on function public.referral_reward() from public;
grant execute on function public.referral_reward() to anon, authenticated, service_role;
revoke execute on function public.admin_update_referral_reward(bigint) from public, anon;
grant execute on function public.admin_update_referral_reward(bigint) to authenticated, service_role;
