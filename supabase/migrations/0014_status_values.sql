-- New enum values, in their own migration: Postgres cannot use a value added to an enum until
-- the transaction that added it has committed. 0015 uses them.
--
--   awaiting_confirmation  B2B order waiting for the retailer to check stock
--   awaiting_customer      retailer changes, or a bill built from a photo, waiting for the customer
--   partner                a retailer's owner or staff (Partner area of the Business Console)
alter type public.order_status add value if not exists 'awaiting_confirmation' before 'placed';
alter type public.order_status add value if not exists 'awaiting_customer' before 'placed';
alter type public.user_role add value if not exists 'partner';
