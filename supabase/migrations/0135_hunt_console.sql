-- 0135: the Console bug hunt (build "hunt-console", pause of 29 Nov 2026).
--
-- 1. Settings > Wallet credit by admins reads its saved limits with a read of its own. The table
--    (wallet_credit_settings, 0087) is closed to logins, so the card read them through the wallet
--    lookup on the signed-in admin's own phone number (console3's workaround): an admin with no phone
--    on their profile, or whose number had no profile row, saw empty fields and saved blind, and the
--    admin's own wallet lines were read for nothing. admin_wallet_credit_settings() returns only the
--    two limits and who changed them last, for admins.
--
-- New: admin_wallet_credit_settings(). Nothing replaced or altered.

create or replace function public.admin_wallet_credit_settings()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  return (select to_jsonb(s) - 'id' from public.wallet_credit_settings s where s.id);
end;
$$;
revoke execute on function public.admin_wallet_credit_settings() from public, anon, service_role;
grant execute on function public.admin_wallet_credit_settings() to authenticated;
