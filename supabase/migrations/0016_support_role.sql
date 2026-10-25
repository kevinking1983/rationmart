-- Customer support agents (migration 0017). In its own migration: a new enum value cannot be used
-- in the transaction that adds it.
alter type public.user_role add value if not exists 'support';
