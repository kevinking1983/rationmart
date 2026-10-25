-- Test environment seed (scripts/test-env.mjs), after the product catalogue. Unlike the developer
-- seed there are no stores, stock, coupons or virtual nationwide stores: testers create the real
-- dark store, godown and retailers in the Business Console and receive stock through the register.

-- All three sections take orders, invite-only (testers are invited automatically).
update public.sections set is_enabled = true, invite_only = true;
