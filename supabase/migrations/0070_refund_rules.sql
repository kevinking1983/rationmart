-- 0070: refund, substitution and goodwill rules (owner's decisions, 11 Nov 2026).
--
-- * Refund destinations: the original payment, the RATION wallet (instant), or a coupon, only when
--   the customer chooses it: a one-use code worth the refund, valid 90 days, any store, no minimum
--   order, never worth more than the order it is used on (a flat coupon is capped at the subtotal).
--   A refund coupon belongs to one customer: only they see it and only they can redeem it.
-- * Substitutions: the default choice stays "call me" (0038). A replacement never costs more than
--   the original line, on every order (0038 capped it for prepaid orders only).
-- * Short picks and cheaper replacements: staff_short_pick records that fewer units were found.
--   Cash orders already pay only for what is delivered (the open payment follows the total). A
--   prepaid order gets the difference back at once, without a ticket: to the original payment, or
--   to the wallet when the customer chose wallet refunds (customer_preferences.refund_to) or paid
--   from the wallet. Each refund is an order_adjustments row ("₹80 refunded: Amul Butter was out
--   of stock") the customer sees on the order. The order's total already falls by the difference,
--   so the profit report no longer also counts those refunds as a cost.
-- * Problem reports (item issues): within 48 hours of delivery, 24 hours for fresh departments
--   (support_settings.fresh_departments), and a photo is needed for every kind, missing items too.
-- * Limits: an agent may pay goodwill (money not for items: no items named) up to ₹50 per order
--   and refunds up to ₹200 per ticket in all; above that the request waits for an admin in
--   Approvals. Admins are paid at once, as before.
-- These are fixed rules the team sets in support_settings; nothing here is AI.

-- ---------------------------------------------------------------------------
-- Settings
-- ---------------------------------------------------------------------------
alter table public.support_settings
  add column goodwill_limit bigint not null default 5000,                  -- paise per order: goodwill an agent pays alone
  add column fresh_complaint_window_hours integer not null default 24,      -- item problems on fresh departments
  add column fresh_departments text[] not null default '{dairy-bread-eggs,vegetables-fruits,chicken-meat-fish}';
alter table public.support_settings alter column approval_above set default 20000;     -- paise per ticket
alter table public.support_settings alter column complaint_window_hours set default 48;
update public.support_settings set approval_above = 20000, complaint_window_hours = 48;

-- Every item problem needs a photo, a missing item too (a photo of what did arrive).
update public.support_playbooks set photo_required = true where item_issue;

-- ---------------------------------------------------------------------------
-- Coupons as a refund destination
-- ---------------------------------------------------------------------------
alter table public.support_tickets drop constraint support_tickets_refund_preference_check;
alter table public.support_tickets add constraint support_tickets_refund_preference_check check (refund_preference in ('wallet', 'original', 'coupon'));
alter table public.support_refunds drop constraint support_refunds_destination_check;
alter table public.support_refunds add constraint support_refunds_destination_check check (destination in ('wallet', 'original', 'manual', 'coupon'));
alter table public.support_approvals drop constraint support_approvals_destination_check;
alter table public.support_approvals add constraint support_approvals_destination_check check (destination in ('wallet', 'original', 'manual', 'coupon'));

-- A coupon for one customer only (refund coupons); null: for everyone, as before.
alter table public.coupons
  add column user_id uuid references public.profiles (id) on delete cascade,
  add column refund_order_id uuid references public.orders (id) on delete set null;
create index coupons_user_idx on public.coupons (user_id) where user_id is not null;
alter table public.support_refunds add column coupon_id uuid references public.coupons (id);

drop policy "coupons public read" on public.coupons;
create policy "coupons public read" on public.coupons for select
  using ((is_active and (user_id is null or user_id = auth.uid())) or public.is_staff() or public.is_support());

-- Only its customer can redeem a personal coupon (place_order records every redemption here).
create or replace function public.coupon_redemptions_owner()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.coupons c where c.id = new.coupon_id and c.user_id is not null and c.user_id <> new.user_id) then
    raise exception 'COUPON_INVALID' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke execute on function public.coupon_redemptions_owner() from public, anon, authenticated;
create trigger coupon_redemptions_owner before insert on public.coupon_redemptions
  for each row execute function public.coupon_redemptions_owner();

-- ₹ text for messages: "80" or "80.50".
create or replace function public.rupees_text(p_paise bigint)
returns text language sql immutable set search_path = public as $$
  select case when p_paise % 100 = 0 then (p_paise / 100)::text else to_char(p_paise / 100.0, 'FM999999990.00') end;
$$;

-- A one-use refund coupon: flat, worth p_amount, 90 days, any store, no minimum order.
create or replace function public.issue_refund_coupon(p_user_id uuid, p_amount bigint, p_order_id uuid, p_reason text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_code text;
  v_id uuid;
begin
  if p_user_id is null or p_amount is null or p_amount <= 0 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if p_order_id is not null and p_amount > (select total from public.orders where id = p_order_id) then
    raise exception 'REFUND_EXCEEDS_ORDER' using errcode = 'P0001';
  end if;
  loop
    v_code := 'RF' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
    exit when not exists (select 1 from public.coupons where upper(code) = v_code);
  end loop;
  insert into public.coupons (code, title, description, discount_type, discount_value, min_order_amount, per_user_limit, total_limit,
                              first_order_only, is_active, starts_at, ends_at, user_id, refund_order_id)
  values (v_code, format('Refund coupon ₹%s', public.rupees_text(p_amount)),
          format('%s. One use, any store, no minimum order. Valid until %s.', coalesce(nullif(trim(p_reason), ''), 'Refund'),
                 to_char((now() + interval '90 days') at time zone 'Asia/Kolkata', 'DD Mon YYYY')),
          'flat', p_amount, 0, 1, 1, false, true, now(), now() + interval '90 days', p_user_id, p_order_id)
  returning id into v_id;
  return v_id;
end;
$$;
revoke execute on function public.issue_refund_coupon(uuid, bigint, uuid, text) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Paying a support refund (as 0017): coupons, and either payment gateway
-- ---------------------------------------------------------------------------
create or replace function public.pay_support_refund(p_ticket_id uuid, p_amount bigint, p_destination text, p_items jsonb, p_reference text, p_approved_by uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ticket public.support_tickets%rowtype;
  v_order public.orders%rowtype;
  v_payment public.payments%rowtype;
  v_refund uuid;
  v_coupon uuid;
  v_id uuid;
  v_item record;
begin
  select * into v_ticket from public.support_tickets where id = p_ticket_id for update;
  select * into v_order from public.orders where id = v_ticket.order_id for update;
  if v_ticket.order_id is not null then
    if coalesce((select sum(amount) from public.support_refunds where order_id = v_ticket.order_id), 0) + p_amount > v_order.total then
      raise exception 'REFUND_EXCEEDS_ORDER' using errcode = 'P0001';
    end if;
    for v_item in select (e->>'order_item_id')::uuid as order_item_id, (e->>'quantity')::int as quantity from jsonb_array_elements(coalesce(p_items, '[]')) e loop
      if v_item.quantity + coalesce((select sum((x->>'quantity')::int) from public.support_refunds r, jsonb_array_elements(r.items) x
                                       where r.order_id = v_ticket.order_id and (x->>'order_item_id')::uuid = v_item.order_item_id), 0)
         > (select quantity from public.order_items where id = v_item.order_item_id and order_id = v_ticket.order_id) then
        raise exception 'ITEM_ALREADY_REFUNDED' using errcode = 'P0001';
      end if;
    end loop;
  end if;

  if p_destination = 'wallet' then
    update public.profiles set wallet_balance = wallet_balance + p_amount where id = v_ticket.user_id;
    insert into public.wallet_transactions (user_id, amount, kind, order_id, note)
    values (v_ticket.user_id, p_amount, 'refund', v_ticket.order_id, 'Support ' || v_ticket.ticket_number);
  elsif p_destination = 'original' then
    select * into v_payment from public.payments
     where order_id = v_ticket.order_id and public.is_gateway(provider) and status in ('captured', 'partially_refunded')
     order by created_at limit 1;
    if not found then
      raise exception 'ORIGINAL_NOT_AVAILABLE' using errcode = 'P0001';  -- paid on delivery or by wallet: use wallet, coupon or manual
    end if;
    v_refund := public.queue_refund(v_payment.id, p_amount, 'Support ' || v_ticket.ticket_number);
  elsif p_destination = 'coupon' then
    v_coupon := public.issue_refund_coupon(v_ticket.user_id, p_amount, v_ticket.order_id, 'Refund for help request ' || v_ticket.ticket_number);
    insert into public.support_messages (ticket_id, author_id, author_kind, body)
    select p_ticket_id, auth.uid(), 'system',
           format('Your refund coupon %s is worth ₹%s. Use it on any order in the next 90 days, at any store, with no minimum order.', c.code, public.rupees_text(p_amount))
      from public.coupons c where c.id = v_coupon;
  elsif p_destination = 'manual' then
    if nullif(trim(p_reference), '') is null then
      raise exception 'REFERENCE_REQUIRED' using errcode = 'P0001';
    end if;
  else
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;

  insert into public.support_refunds (ticket_id, order_id, amount, destination, items, refund_id, coupon_id, reference, approved_by, created_by)
  values (p_ticket_id, v_ticket.order_id, p_amount, p_destination, coalesce(p_items, '[]'), v_refund, v_coupon, nullif(trim(p_reference), ''), p_approved_by, auth.uid())
  returning id into v_id;
  perform public.support_log(p_ticket_id, 'refunded', jsonb_build_object('amount', p_amount, 'destination', p_destination, 'refund_id', v_refund,
                                                                          'coupon_id', v_coupon, 'approved_by', p_approved_by));
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- An agent's refund (as 0017) with the limits: goodwill (no items named) up to goodwill_limit
-- per order, everything on a ticket up to approval_above; above either, an admin approves.
-- ---------------------------------------------------------------------------
create or replace function public.support_refund(p_ticket_id uuid, p_amount bigint, p_destination text, p_items jsonb default '[]', p_off_policy boolean default false, p_note text default null, p_reference text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ticket public.support_tickets%rowtype;
  v_order public.orders%rowtype;
  v_settings public.support_settings%rowtype := (select s from public.support_settings s);
  v_claims integer;
  v_goodwill boolean := jsonb_array_length(coalesce(p_items, '[]')) = 0;
  v_ticket_so_far bigint;
  v_goodwill_so_far bigint := 0;
  v_rules text[] := '{}';
  v_facts jsonb;
  v_approval uuid;
begin
  perform public.require_support();
  select * into v_ticket from public.support_tickets where id = p_ticket_id;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if p_amount is null or p_amount <= 0 or p_destination is null or p_destination not in ('wallet', 'original', 'manual', 'coupon') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  select * into v_order from public.orders where id = v_ticket.order_id;
  -- Never the same item twice, checked before anything waits for an admin.
  if v_order.id is not null and exists (
       select 1 from jsonb_array_elements(coalesce(p_items, '[]')) e
        where (e->>'quantity')::int + coalesce((select sum((x->>'quantity')::int) from public.support_refunds r, jsonb_array_elements(r.items) x
                                                  where r.order_id = v_order.id and (x->>'order_item_id')::uuid = (e->>'order_item_id')::uuid), 0)
              > coalesce((select quantity from public.order_items where id = (e->>'order_item_id')::uuid and order_id = v_order.id), 0)) then
    raise exception 'ITEM_ALREADY_REFUNDED' using errcode = 'P0001';
  end if;
  select count(distinct t.id) into v_claims
    from public.support_tickets t join public.support_refunds r on r.ticket_id = t.id
   where t.user_id = v_ticket.user_id and r.created_at > now() - make_interval(days => v_settings.repeat_claims_days);

  -- Paid on this ticket, and asked for on it and still waiting.
  v_ticket_so_far := coalesce((select sum(amount) from public.support_refunds where ticket_id = p_ticket_id), 0)
                   + coalesce((select sum(amount) from public.support_approvals where ticket_id = p_ticket_id and status = 'pending' and kind in ('refund', 'missing_items')), 0);
  if v_goodwill then
    -- Goodwill on the whole order (every ticket about it); without an order, on this ticket.
    v_goodwill_so_far :=
      coalesce((select sum(r.amount) from public.support_refunds r
                 where r.items = '[]'::jsonb and (case when v_order.id is not null then r.order_id = v_order.id else r.ticket_id = p_ticket_id end)), 0)
    + coalesce((select sum(a.amount) from public.support_approvals a join public.support_tickets t on t.id = a.ticket_id
                 where a.kind = 'refund' and a.status = 'pending' and a.items = '[]'::jsonb
                   and (case when v_order.id is not null then t.order_id = v_order.id else a.ticket_id = p_ticket_id end)), 0);
  end if;

  if v_ticket_so_far + p_amount > v_settings.approval_above then v_rules := array_append(v_rules, 'above_amount'); end if;
  if v_goodwill and v_goodwill_so_far + p_amount > v_settings.goodwill_limit then v_rules := array_append(v_rules, 'goodwill_limit'); end if;
  if v_settings.approve_full_order and v_order.id is not null and p_amount >= v_order.total then v_rules := array_append(v_rules, 'full_order'); end if;
  if v_claims + 1 >= v_settings.repeat_claims then v_rules := array_append(v_rules, 'repeat_claimant'); end if;
  if p_off_policy then v_rules := array_append(v_rules, 'off_policy'); end if;

  v_facts := jsonb_build_object('amount', p_amount, 'order_total', v_order.total, 'claims_in_window', v_claims,
                                'window_days', v_settings.repeat_claims_days, 'destination', p_destination, 'off_policy', p_off_policy,
                                'goodwill', v_goodwill, 'ticket_so_far', v_ticket_so_far, 'goodwill_so_far', v_goodwill_so_far,
                                'ticket_limit', v_settings.approval_above, 'goodwill_limit', v_settings.goodwill_limit);

  if cardinality(v_rules) > 0 and not public.is_admin() then
    insert into public.support_approvals (ticket_id, amount, destination, items, reference, rules, facts, note, requested_by)
    values (p_ticket_id, p_amount, p_destination, coalesce(p_items, '[]'), p_reference, v_rules, v_facts, nullif(trim(p_note), ''), auth.uid())
    returning id into v_approval;
    update public.support_tickets set status = 'waiting_approval' where id = p_ticket_id;
    perform public.support_log(p_ticket_id, 'approval_requested', v_facts || jsonb_build_object('rules', v_rules, 'approval_id', v_approval));
    return jsonb_build_object('status', 'approval_required', 'approval_id', v_approval, 'rules', v_rules);
  end if;

  return jsonb_build_object('status', 'paid', 'support_refund_id',
    public.pay_support_refund(p_ticket_id, p_amount, p_destination, p_items, p_reference, case when cardinality(v_rules) > 0 then auth.uid() end));
end;
$$;

-- ---------------------------------------------------------------------------
-- Requests from a ticket (as 0052): coupons, and either payment gateway
-- ---------------------------------------------------------------------------
create or replace function public.support_request_failed_delivery(p_ticket_id uuid, p_reason text, p_goods text, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v public.support_tickets%rowtype := public.support_request_ticket(p_ticket_id, 'failed_delivery');
  v_order public.orders%rowtype;
  v_prepaid bigint;
begin
  select * into v_order from public.orders where id = v.order_id;
  if not found then
    raise exception 'ORDER_REQUIRED' using errcode = 'P0001';
  end if;
  if p_reason not in ('customer_not_responding', 'problem_on_the_way') or p_goods not in ('back_in_stock', 'lost') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if v_order.status not in ('picked_up', 'out_for_delivery') then
    raise exception 'NOT_OUT_FOR_DELIVERY' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.support_approvals a join public.support_tickets t on t.id = a.ticket_id
              where t.order_id = v_order.id and a.kind = 'failed_delivery' and a.status = 'pending') then
    raise exception 'REQUEST_PENDING' using errcode = 'P0001';
  end if;
  select coalesce(sum(case when public.is_gateway(provider) then public.refundable_amount(id) else amount end), 0) into v_prepaid
    from public.payments where order_id = v_order.id and (provider = 'wallet' or public.is_gateway(provider)) and status in ('captured', 'partially_refunded');
  return public.support_file_request(p_ticket_id, 'failed_delivery', v_prepaid, null, '[]', null,
    jsonb_build_object('order_id', v_order.id, 'order_number', v_order.order_number, 'order_total', v_order.total, 'prepaid', v_prepaid,
                       'reason', p_reason, 'goods', p_goods, 'status', v_order.status, 'rider_id', v_order.rider_id),
    p_note);
end;
$$;

create or replace function public.support_request_missing_items(p_ticket_id uuid, p_items jsonb, p_destination text, p_note text default null, p_reference text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v public.support_tickets%rowtype := public.support_request_ticket(p_ticket_id, 'missing_items');
  v_order public.orders%rowtype;
  v_bad integer;
  v_over integer;
  v_amount bigint;
  v_lines jsonb;
begin
  select * into v_order from public.orders where id = v.order_id;
  if not found then
    raise exception 'ORDER_REQUIRED' using errcode = 'P0001';
  end if;
  if v_order.status <> 'delivered' then
    raise exception 'NOT_DELIVERED' using errcode = 'P0001';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 or p_destination is null
     or p_destination not in ('wallet', 'original', 'manual', 'coupon') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if p_destination = 'manual' and nullif(trim(p_reference), '') is null then
    raise exception 'REFERENCE_REQUIRED' using errcode = 'P0001';
  end if;
  if p_destination = 'original' and not exists (select 1 from public.payments where order_id = v_order.id and public.is_gateway(provider) and status in ('captured', 'partially_refunded')) then
    raise exception 'ORIGINAL_NOT_AVAILABLE' using errcode = 'P0001';
  end if;
  -- Items of this order, each at most what was ordered less what was refunded or asked for already.
  select count(*) filter (where i.id is null or coalesce((e->>'quantity')::int, 0) <= 0),
         count(*) filter (where i.id is not null and (e->>'quantity')::int
                            + coalesce((select sum((x->>'quantity')::int) from public.support_refunds r, jsonb_array_elements(r.items) x
                                         where r.order_id = v_order.id and (x->>'order_item_id')::uuid = i.id), 0)
                            + coalesce((select sum((x->>'quantity')::int) from public.support_approvals a join public.support_tickets t on t.id = a.ticket_id,
                                               jsonb_array_elements(a.items) x
                                         where t.order_id = v_order.id and a.status = 'pending' and (x->>'order_item_id')::uuid = i.id), 0)
                            > i.quantity),
         coalesce(sum(i.unit_price * (e->>'quantity')::int), 0),
         coalesce(jsonb_agg(jsonb_build_object('order_item_id', i.id, 'product_id', i.product_id, 'name', i.name, 'unit_label', i.unit_label,
                                               'quantity', (e->>'quantity')::int, 'amount', i.unit_price * (e->>'quantity')::int) order by i.name)
                  filter (where i.id is not null), '[]'::jsonb)
    into v_bad, v_over, v_amount, v_lines
    from jsonb_array_elements(p_items) e
    left join public.order_items i on i.id = (e->>'order_item_id')::uuid and i.order_id = v_order.id;
  if v_bad > 0 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if v_over > 0 then
    raise exception 'ITEM_ALREADY_REFUNDED' using errcode = 'P0001';
  end if;
  if v_amount <= 0 or coalesce((select sum(amount) from public.support_refunds where order_id = v_order.id), 0) + v_amount > v_order.total then
    raise exception 'REFUND_EXCEEDS_ORDER' using errcode = 'P0001';
  end if;
  return public.support_file_request(p_ticket_id, 'missing_items', v_amount, p_destination,
    (select jsonb_agg(jsonb_build_object('order_item_id', l->>'order_item_id', 'quantity', (l->>'quantity')::int)) from jsonb_array_elements(v_lines) l),
    p_reference,
    jsonb_build_object('order_id', v_order.id, 'order_number', v_order.order_number, 'order_total', v_order.total, 'lines', v_lines, 'destination', p_destination),
    p_note);
end;
$$;

-- ---------------------------------------------------------------------------
-- Problem reports: 48 hours (24 for fresh departments), a photo for every item problem
-- ---------------------------------------------------------------------------
-- Is the product in a fresh department (itself or any category above it)?
create or replace function public.product_is_fresh(p_product_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  with recursive up as (
    select c.id, c.parent_id, c.slug, 0 as depth from public.categories c
     where c.id = (select category_id from public.products where id = p_product_id)
    union all
    select c.id, c.parent_id, c.slug, up.depth + 1 from public.categories c join up on c.id = up.parent_id where up.depth < 10
  )
  select exists (select 1 from up where up.slug = any (coalesce((select s.fresh_departments from public.support_settings s), '{}'::text[])));
$$;
revoke execute on function public.product_is_fresh(uuid) from public, anon;
grant execute on function public.product_is_fresh(uuid) to authenticated, service_role;

-- The window for each line of a delivered order: when item problems can no longer be reported.
create or replace function public.customer_complaint_windows(p_order_id uuid)
returns table (order_item_id uuid, fresh boolean, hours integer, closes_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
declare
  v_order public.orders%rowtype;
  v_settings public.support_settings%rowtype := (select s from public.support_settings s);
begin
  select * into v_order from public.orders where id = p_order_id;
  if not found or (v_order.user_id is distinct from auth.uid() and not public.is_support()) then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
  end if;
  return query
    select i.id, f.fresh,
           case when f.fresh then v_settings.fresh_complaint_window_hours else v_settings.complaint_window_hours end,
           v_order.delivered_at + make_interval(hours => case when f.fresh then v_settings.fresh_complaint_window_hours else v_settings.complaint_window_hours end)
      from public.order_items i cross join lateral (select public.product_is_fresh(i.product_id) as fresh) f
     where i.order_id = p_order_id;
end;
$$;
revoke execute on function public.customer_complaint_windows(uuid) from public, anon;
grant execute on function public.customer_complaint_windows(uuid) to authenticated;

-- Customer: "Get help" (as 0017). Item problems: within the window of every item named (24 hours
-- for fresh items, 48 for the rest), and always with a photo.
create or replace function public.create_support_ticket(p_order_id uuid, p_category text, p_body text, p_items jsonb default '[]', p_attachments text[] default '{}', p_refund_preference text default 'wallet')
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_book public.support_playbooks%rowtype;
  v_order public.orders%rowtype;
  v_settings public.support_settings%rowtype := (select s from public.support_settings s);
  v_fresh boolean;
  v_hours integer;
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED' using errcode = 'P0001';
  end if;
  select * into v_book from public.support_playbooks where category = p_category;
  if not found then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if coalesce(p_refund_preference, 'wallet') not in ('wallet', 'original', 'coupon') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if exists (select 1 from unnest(coalesce(p_attachments, '{}')) a where a not like auth.uid()::text || '/%') or cardinality(coalesce(p_attachments, '{}')) > 5 then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if v_book.item_issue then
    select * into v_order from public.orders where id = p_order_id and user_id = auth.uid();
    if not found then
      raise exception 'ORDER_NOT_FOUND' using errcode = 'P0001';
    end if;
    if jsonb_array_length(coalesce(p_items, '[]')) = 0 then
      raise exception 'ITEMS_REQUIRED' using errcode = 'P0001';
    end if;
    select coalesce(bool_or(public.product_is_fresh(i.product_id)), false) into v_fresh
      from jsonb_array_elements(p_items) e join public.order_items i on i.id = (e->>'order_item_id')::uuid and i.order_id = p_order_id;
    v_hours := case when v_fresh then v_settings.fresh_complaint_window_hours else v_settings.complaint_window_hours end;
    if v_order.status <> 'delivered' or v_order.delivered_at < now() - make_interval(hours => v_hours) then
      raise exception 'COMPLAINT_WINDOW_CLOSED:%', v_hours using errcode = 'P0001';
    end if;
    if cardinality(coalesce(p_attachments, '{}')) = 0 then
      raise exception 'PHOTO_REQUIRED' using errcode = 'P0001';
    end if;
  elsif v_book.photo_required and cardinality(coalesce(p_attachments, '{}')) = 0 then
    raise exception 'PHOTO_REQUIRED' using errcode = 'P0001';
  end if;
  -- One open ticket per order and issue; a second message goes to the existing ticket.
  if p_order_id is not null and exists (select 1 from public.support_tickets where order_id = p_order_id and category = p_category and user_id = auth.uid() and status not in ('resolved', 'closed')) then
    raise exception 'TICKET_ALREADY_OPEN' using errcode = 'P0001';
  end if;
  return public.open_ticket(auth.uid(), p_order_id, p_category, trim(p_body), p_items, p_attachments, p_refund_preference, 'app', auth.uid());
end;
$$;

-- ---------------------------------------------------------------------------
-- Money back for short picks and cheaper replacements
-- ---------------------------------------------------------------------------
alter table public.customer_preferences
  add column refund_to text not null default 'original' check (refund_to in ('original', 'wallet'));

create table public.order_adjustments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  kind text not null check (kind in ('short_pick', 'cheaper_substitute')),
  item_name text not null,
  amount bigint not null check (amount > 0),
  destination text not null check (destination in ('original', 'wallet')),
  refund_id uuid references public.refunds (id) on delete set null,   -- original: the payment refund queued
  note text not null,                                                  -- what the customer sees
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now()
);
create index order_adjustments_order_idx on public.order_adjustments (order_id);
create index order_adjustments_refund_idx on public.order_adjustments (refund_id) where refund_id is not null;
alter table public.order_adjustments enable row level security;
create policy "order_adjustments read" on public.order_adjustments for select
  using (exists (select 1 from public.orders o where o.id = order_id and o.user_id = auth.uid())
         or public.is_staff() or public.is_support() or public.is_admin());
revoke insert, update, delete on public.order_adjustments from anon, authenticated;

-- After an order's total went down: what was paid up front beyond the new total goes back at
-- once. Gateway payments (less their refunds) and wallet payments, less wallet money already
-- given back for this order's adjustments. Answers the amount refunded (0: nothing due).
create or replace function public.refund_order_difference(p_order_id uuid, p_kind text, p_item text)
returns bigint language plpgsql security definer set search_path = public as $$
declare
  v_order public.orders%rowtype;
  v_paid bigint;
  v_due bigint;
  v_pay public.payments%rowtype;
  v_dest text;
  v_refund uuid;
  v_note text;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  select coalesce(sum(case when public.is_gateway(p.provider) then public.refundable_amount(p.id) else p.amount end), 0) into v_paid
    from public.payments p
   where p.order_id = p_order_id and p.status in ('captured', 'partially_refunded')
     and (p.provider = 'wallet' or (public.is_gateway(p.provider) and p.provider_payment_id is not null));
  v_paid := v_paid - coalesce((select sum(amount) from public.order_adjustments where order_id = p_order_id and destination = 'wallet'), 0);
  v_due := v_paid - v_order.total;
  if v_due <= 0 then
    return 0;
  end if;

  select * into v_pay from public.payments p
   where p.order_id = p_order_id and public.is_gateway(p.provider) and p.provider_payment_id is not null
     and p.status in ('captured', 'partially_refunded') and public.refundable_amount(p.id) >= v_due
   order by p.created_at limit 1;
  v_dest := case when found and coalesce((select refund_to from public.customer_preferences where user_id = v_order.user_id), 'original') = 'original'
                 then 'original' else 'wallet' end;
  v_note := case p_kind when 'short_pick' then format('₹%s refunded: %s was out of stock', public.rupees_text(v_due), p_item)
                        else format('₹%s refunded: %s was replaced with a cheaper item', public.rupees_text(v_due), p_item) end;
  if v_dest = 'original' then
    v_refund := public.queue_refund(v_pay.id, v_due, v_note);
  else
    update public.profiles set wallet_balance = wallet_balance + v_due where id = v_order.user_id;
    insert into public.wallet_transactions (user_id, amount, kind, order_id, note) values (v_order.user_id, v_due, 'refund', p_order_id, v_note);
  end if;
  insert into public.order_adjustments (order_id, kind, item_name, amount, destination, refund_id, note, created_by)
  values (p_order_id, p_kind, p_item, v_due, v_dest, v_refund, v_note, auth.uid());
  perform public.append_order_event(p_order_id, v_order.status,
    v_note || case when v_dest = 'wallet' then ' (to your RATION wallet)' else ' (to your original payment)' end, auth.uid());
  return v_due;
end;
$$;
revoke execute on function public.refund_order_difference(uuid, text, text) from public, anon, authenticated, service_role;

-- Totals follow the lines (fees stay); an open payment follows the total.
create or replace function public.order_totals_follow_lines(p_order_id uuid)
returns void language sql security definer set search_path = public as $$
  update public.orders o2
     set subtotal = x.subtotal, total = greatest(0, x.subtotal - o2.discount) + o2.delivery_fee + o2.handling_fee + o2.tip
    from (select coalesce(sum(line_total), 0) as subtotal from public.order_items where order_id = p_order_id) x
   where o2.id = p_order_id;
  update public.payments p set amount = o2.total from public.orders o2 where o2.id = p_order_id and p.order_id = p_order_id and p.status = 'created';
$$;
revoke execute on function public.order_totals_follow_lines(uuid) from public, anon, authenticated, service_role;

-- Store staff: fewer units of a line were found than ordered (p_found 0: none at all). The line
-- comes down, the hold on the rest is released, and a prepaid order gets the difference back.
create or replace function public.staff_short_pick(p_order_item_id uuid, p_found integer)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  i public.order_items%rowtype;
  o public.orders%rowtype;
  v_refunded bigint;
begin
  select * into i from public.order_items where id = p_order_item_id for update;
  select * into o from public.orders where id = i.order_id for update;
  if o.id is null then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if not public.is_location_staff(o.store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if o.status not in ('placed', 'accepted', 'packing') or i.quantity = 0 then
    raise exception 'INVALID_TRANSITION' using errcode = 'P0001';
  end if;
  if p_found is null or p_found < 0 or p_found >= i.quantity then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;

  update public.inventory set reserved = greatest(0, reserved - (i.quantity - p_found)) where store_id = o.store_id and product_id = i.product_id;
  update public.order_items
     set original_quantity = coalesce(original_quantity, quantity),
         change = case when change = 'substitute' then change when p_found = 0 then 'removed' else 'reduced' end
   where id = i.id;
  perform public.set_line_amounts(i.id, p_found);
  perform public.order_totals_follow_lines(o.id);
  perform public.append_order_event(o.id, o.status,
    case when p_found = 0 then format('%s was out of stock: removed', i.name) else format('%s: only %s of %s found', i.name, p_found, i.quantity) end, auth.uid());
  v_refunded := public.refund_order_difference(o.id, 'short_pick', i.name);
  return jsonb_build_object('item_id', i.id, 'quantity', p_found, 'total', (select total from public.orders where id = o.id), 'refunded', v_refunded);
end;
$$;
revoke execute on function public.staff_short_pick(uuid, integer) from public, anon;
grant execute on function public.staff_short_pick(uuid, integer) to authenticated;

-- Replace an out-of-stock line (as 0038): never more than the original line on any order, and a
-- prepaid order gets the difference back when the replacement is cheaper.
create or replace function public.staff_substitute_item(p_order_item_id uuid, p_substitute_product_id uuid, p_agreed_by_call boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  i public.order_items%rowtype;
  o public.orders%rowtype;
  opt record;
  v_new uuid;
  v_price bigint;
  v_refunded bigint;
begin
  select * into i from public.order_items where id = p_order_item_id for update;
  select * into o from public.orders where id = i.order_id for update;
  if o.id is null then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  if not public.is_location_staff(o.store_id) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if o.status not in ('placed', 'accepted', 'packing') or i.quantity = 0 or i.change = 'substitute' then
    raise exception 'INVALID_TRANSITION' using errcode = 'P0001';
  end if;
  select * into opt from public.substitution_options(p_order_item_id) x where x.product_id = p_substitute_product_id;
  if not found then
    raise exception 'NOT_AN_OPTION' using errcode = 'P0001';     -- not linked, or not in stock
  end if;
  if not opt.allowed and not coalesce(p_agreed_by_call, false) then
    raise exception 'CUSTOMER_CHOICE:%', coalesce(opt.why, 'not allowed') using errcode = 'P0001';
  end if;
  if opt.available < i.quantity then
    raise exception 'OUT_OF_STOCK:%', opt.name using errcode = 'P0001';
  end if;

  -- The original line comes off (its reservation released), the substitute goes on.
  update public.inventory set reserved = greatest(0, reserved - i.quantity) where store_id = o.store_id and product_id = i.product_id;
  update public.order_items set original_quantity = coalesce(original_quantity, quantity), change = 'removed' where id = i.id;
  perform public.set_line_amounts(i.id, 0);
  perform public.add_order_lines(o.id, jsonb_build_array(jsonb_build_object('product_id', p_substitute_product_id, 'quantity', i.quantity, 'substitute_for', i.id)));
  select id, unit_price into v_new, v_price from public.order_items where order_id = o.id and substitute_for = i.id order by id desc limit 1;
  -- Never more than the original line, however the order is paid.
  if v_price > i.unit_price then
    update public.order_items set unit_price = i.unit_price where id = v_new;
    perform public.set_line_amounts(v_new, i.quantity);
    v_price := i.unit_price;
  end if;
  perform public.order_totals_follow_lines(o.id);
  insert into public.substitution_events (order_id, original_item_id, original_product_id, substitute_product_id, quantity, mode, agreed_by_call, unit_price, actor)
  values (o.id, i.id, i.product_id, p_substitute_product_id, i.quantity, coalesce(o.substitution_pref->>'mode', 'call_me'), coalesce(p_agreed_by_call, false), v_price, auth.uid());
  perform public.append_order_event(o.id, o.status, format('%s was out of stock: replaced with %s', i.name, opt.name), auth.uid());
  v_refunded := public.refund_order_difference(o.id, 'cheaper_substitute', i.name);
  return jsonb_build_object('item_id', v_new, 'unit_price', v_price, 'total', (select total from public.orders where id = o.id), 'refunded', v_refunded);
end;
$$;

-- ---------------------------------------------------------------------------
-- Profit by location (as 0061): refunds of short picks and cheaper replacements are not a cost
-- (the order's total already fell by them).
-- ---------------------------------------------------------------------------
create or replace function public.report_admin_margin_report_core(p_from date, p_to date, p_store_id uuid default null,
                                                                   p_exclude uuid[] default null, p_only uuid[] default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_from timestamptz := p_from::timestamptz;
  v_to timestamptz := (p_to + 1)::timestamptz;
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
    ), per_store as (
      select s.id as store_id, s.name, s.code, s.kind,
             coalesce(oa.orders, 0) as orders, coalesce(la.item_sales, 0) as item_sales, coalesce(la.costed_sales, 0) as costed_sales,
             coalesce(la.cogs, 0) as cogs, coalesce(oa.fees, 0) as fees, coalesce(oa.tips, 0) as tips, coalesce(oa.discounts, 0) as discounts,
             coalesce(ra.amount, 0) as refunds, coalesce(w.value, 0) as write_offs, coalesce(fd.orders, 0) as failed_orders, coalesce(fd.value, 0) as served_no_income
        from public.stores s
        left join oa on oa.store_id = s.id
        left join la on la.store_id = s.id
        left join ra on ra.store_id = s.id
        left join writeoffs w on w.store_id = s.id
        left join failed fd on fd.store_id = s.id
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
          'avg_order', case when ps.orders > 0 then round((ps.item_sales + ps.fees - ps.discounts)::numeric / ps.orders) end)
          order by ps.item_sales desc) from per_store ps where ps.orders > 0 or ps.write_offs > 0 or ps.failed_orders > 0), '[]'::jsonb),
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
