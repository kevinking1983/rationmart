-- Development seed: stores and coupons. Not run in production.

-- This database's own secret rule for order numbers (0090): a random key, made here, never in
-- code. The runner puts each system's key from its settings file in place at start.
do $$ begin
  if not exists (select 1 from core.number_keys) then
    perform core.set_number_key(encode(sha256(convert_to(gen_random_uuid()::text || gen_random_uuid()::text || clock_timestamp()::text, 'UTF8')), 'hex'));
  end if;
end $$;
insert into public.stores (name, code, address, lat, lng, service_radius_m)
values ('RATION Central', 'RC01', 'Dark Store 1', 12.9716, 77.5946, 4000);

-- Local testing only: a virtual store whose radius covers the whole of India, so testers
-- anywhere in the country get a serviceable address. Addresses near RATION Central still
-- pick that store because serviceability prefers the nearest one.
insert into public.stores (name, code, address, lat, lng, service_radius_m)
values ('RATION Test Store (anywhere in India)', 'TEST01', 'Virtual store for local testing', 21.1458, 79.0882, 2500000);

-- 2-day delivery: a godown serving greater Bengaluru, and a nationwide test godown like TEST01.
insert into public.stores (name, code, address, lat, lng, service_radius_m, kind, promised_minutes, min_order_amount, delivery_fee, free_delivery_above)
values ('RATION Godown Peenya', 'GD01', 'Godown 1, Peenya Industrial Area', 13.0285, 77.5197, 40000, 'godown', 2880, 49900, 4900, 99900),
       ('RATION Test Godown (anywhere in India)', 'TESTGD01', 'Virtual godown for local testing', 21.1458, 79.0882, 2500000, 'godown', 2880, 49900, 4900, 99900);
insert into public.delivery_slot_windows (store_id, start_time, end_time, capacity)
select s.id, w.start_time, w.end_time, 30
  from public.stores s cross join (values (time '09:00', time '13:00'), (time '14:00', time '18:00'), (time '18:00', time '21:00')) as w(start_time, end_time)
 where s.kind = 'godown';
-- These godowns have no riders on a roster (riders come later, from the tests or the people page),
-- so their slots keep the windows' own capacity (0068); a real godown's slots follow its roster.
update public.stores set slots_from_roster = false where kind = 'godown';

-- B2B: a wholesale shop near RATION Central that delivers itself. Link a partner login to it
-- from the Business Console (Stores, Retailer staff) after that number has logged in once.
-- B2B shops need a GSTIN (a sample one here, with a correct check character) before buyers see them.
insert into public.stores (name, code, address, lat, lng, service_radius_m, kind, delivery_mode, min_order_amount, delivery_fee, free_delivery_above, confirm_minutes, gstin)
values ('RATION Test Wholesale', 'RT01', 'Wholesale market, Chickpet', 12.9700, 77.5800, 15000, 'retailer', 'self', 10000, 3000, 200000, 30, '29AABCR1234M1Z9');

-- Local and test stacks are open to everyone; production starts invite-only (migration 0013).
update public.sections set invite_only = false where channel in ('ten_min', 'two_day');
update public.sections set is_enabled = true, invite_only = false where channel = 'b2b';

-- Categories, brands, products and stock come from seeds/catalog.sql (generated from
-- supabase/catalog by scripts/catalog/build-seed.mjs), which runs after this file.

insert into public.coupons (code, title, description, discount_type, discount_value, max_discount, min_order_amount, first_order_only)
values ('WELCOME50', 'Flat ₹50 off', 'On your first order above ₹199', 'flat', 5000, 5000, 19900, true);
