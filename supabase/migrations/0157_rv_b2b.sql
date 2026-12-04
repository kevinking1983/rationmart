-- 0157: reviewer rv-b2b (review of the pause of 4 Dec 2026): standing orders (0151) and the GST tax invoice (0155).
--
-- 1. The delivery day's prices (core.standing_day_start) changed each line's amount but not its taxable value and
--    tax (the line's tax snapshot is made on insert only), so the tax invoice's lines, its taxable value and the CA's
--    sales register stayed at the evening's prices while the amount moved. The day's step now sets them with the
--    amount, as set_line_amounts (0015) does.
-- 2. A prepaid standing order at a shop that confirms stock first, confirmed on the delivery day after the day's
--    step had run, went to "pay online now" and was cancelled as unpaid at its deadline, though 0151 promises that
--    a prepaid order still unpaid on the delivery day is paid at the door so it still comes. release_confirmed_order
--    now sends it to the door at once (core.standing_to_door, shared with the day's step).
-- 3. A change for good, or "Start again now", after a date's cut-off made an order for that closed date at the next
--    run (the catch-up for a missed run makes today's and tomorrow's orders), with no evening message and no
--    chance to skip: e.g. adding today's day of the week at 7 am made an order for this morning. A date whose
--    cut-off has passed and that only the change brings in is now kept as not coming (skipped), as the business's
--    page shows it; a date that was coming anyway is left as it was. Trigger standing_orders_closed_dates.
--
-- Replaced (latest definitions in brackets): core.standing_day_start (0151), public.release_confirmed_order (0151).
-- New: core.standing_to_door, core.standing_closed_dates (trigger function), trigger standing_orders_closed_dates on
-- public.standing_orders.

-- A standing order's prepaid payment not made by its delivery day: pay at the door (cash or UPI), so it still
-- comes. The open online payment is closed and a door payment opened for what is still due.
create or replace function core.standing_to_door(p_order_id uuid, p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_due bigint;
begin
  update public.payments set status = 'failed' where order_id = p_order_id and public.is_gateway(provider) and status = 'created';
  v_due := public.order_amount_due(p_order_id);
  update public.orders set payment_method = 'cod', status = 'placed', respond_by = null where id = p_order_id;
  if v_due > 0 and not exists (select 1 from public.payments where order_id = p_order_id and provider = 'cod' and status = 'created') then
    insert into public.payments (order_id, provider, method, amount, status) values (p_order_id, 'cod', 'cod', v_due, 'created');
  end if;
  perform public.append_order_event(p_order_id, 'placed', p_note, null);
end;
$$;

-- As 0151, with each line's taxable value and tax set with its new amount, and the door step shared.
create or replace function core.standing_day_start(p_now timestamptz)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_today date := (p_now at time zone 'Asia/Kolkata')::date;
  r record;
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
    -- Nothing paid online yet: the lines at today's prices (lines the shop changed keep the shop's), each with its
    -- taxable value and tax (rv-b2b 0157: the invoice and the sales register read them).
    if not exists (select 1 from public.payments p where p.order_id = r.id and public.is_gateway(p.provider) and p.status in ('authorized', 'captured', 'partially_refunded')) then
      update public.order_items oi
         set unit_price = coalesce(i.price_override, p.price), line_total = coalesce(i.price_override, p.price) * oi.quantity,
             taxable_value = round(coalesce(i.price_override, p.price) * oi.quantity * 100.0 / (100 + oi.gst_rate))::bigint,
             tax_amount = coalesce(i.price_override, p.price) * oi.quantity - round(coalesce(i.price_override, p.price) * oi.quantity * 100.0 / (100 + oi.gst_rate))::bigint
        from public.products p, public.inventory i
       where oi.order_id = r.id and p.id = oi.product_id and i.store_id = (select store_id from public.orders where id = r.id) and i.product_id = oi.product_id
         and oi.change is null and oi.unit_price is distinct from coalesce(i.price_override, p.price);
      perform public.recompute_order_totals(r.id);
    end if;
    -- Prepaid and still unpaid: paid at the door instead.
    if r.status = 'pending_payment' then
      perform core.standing_to_door(r.id, 'Not paid online by the delivery day: pay at the door (cash or UPI)');
    end if;
    update public.standing_order_days set day_start_at = p_now where id = r.day_id;
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

-- As 0151, except that a prepaid standing order confirmed after its delivery day's step (the shop confirms on the
-- morning itself) goes straight to the door: that step will not come back for it.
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
  -- rv-b2b (0157): the delivery day's step already ran for this standing order: unpaid means at the door now.
  if v_status = 'pending_payment' and o.standing_order_id is not null
     and exists (select 1 from public.standing_order_days d where d.order_id = p_order_id and d.day_start_at is not null) then
    perform public.append_order_event(p_order_id, 'placed',
      p_note || case when v_wallet > 0 then format(' (₹%s from the RationMart wallet)', public.rupees_text(v_wallet)) else '' end, p_actor);
    perform core.standing_to_door(p_order_id, 'Not paid online by the delivery day: pay at the door (cash or UPI)');
    return 'placed';
  end if;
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

-- A change to a standing order (its days, its pattern, a pause or "Start again now") after a date's cut-off: the
-- dates from today up to the first one still open to changes that come only because of the change are kept as
-- not coming (skipped: "Skipped. Nothing comes this day."), so no order is made for them without the evening
-- message and the chance to skip. A date that was coming anyway, or already has its order, is left as it was.
create or replace function core.standing_closed_dates()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  insert into public.standing_order_days (standing_order_id, on_date, skipped)
  select new.id, g::date, true
    from generate_series(v_today, core.b2b_open_from(now()) - 1, interval '1 day') g
   where core.standing_comes(new, g::date) and not core.standing_comes(old, g::date)
  on conflict (standing_order_id, on_date) do update set skipped = true
   where public.standing_order_days.order_id is null and public.standing_order_days.made_at is null;
  return null;
end;
$$;
create trigger standing_orders_closed_dates after update of days, frequency, month_day, starts_on, paused_until, status on public.standing_orders
  for each row execute function core.standing_closed_dates();

revoke execute on function core.standing_to_door(uuid, text), core.standing_closed_dates() from public, anon, authenticated;
