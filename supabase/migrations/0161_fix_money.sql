-- 0161 (build "money", scheduled fixes from the 4 Dec 2026 code check): order money, refunds, profit
-- and reports. Each section names its TODO label; supabase/tests/fix-money.sql checks every fix.
--
--   1. R49  a free-delivery coupon no longer takes the delivery fee off a second time when a line
--           changes (order_totals_follow_lines).
--
-- Replaced (create or replace, from their latest definitions): public.order_totals_follow_lines (0070).
-- (Further sections list theirs.)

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
