-- 0134: delivery and packing fixes from the bug hunt (hunt-rider, 29 Nov 2026).
--
-- 1. The delivery reviewer's test order could not be picked up. A delivery reviewer login (0116)
--    gets one test order at the demo dark store, ready and assigned to them, so Google's reviewer can
--    walk the whole delivery. Since 0088 a 10-minute order cannot be picked up until the store has
--    checked every item (ITEMS_NOT_CHECKED), and nobody works at the demo store: the reviewer was
--    stuck at "Picked up" with "The store has not finished checking the items yet". Orders at a demo
--    store (not real goods, only reviewer logins reach it) no longer need the check; every real
--    location is unchanged.
--
-- Replaced: core.order_check_required(uuid) (from 0088).

create or replace function core.order_check_required(p_order_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select case when s.is_demo then false
              when o.channel in ('ten_min', 'two_day') then true
              when o.channel = 'b2b' then coalesce(s.item_check, false)
              else false end
    from public.orders o join public.stores s on s.id = o.store_id
   where o.id = p_order_id;
$$;
revoke execute on function core.order_check_required(uuid) from public, anon, authenticated, service_role;
