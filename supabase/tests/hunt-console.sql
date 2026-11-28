-- Runs after the other tests (smoke.sql's people). The Console bug hunt (0135, build "hunt-console"):
-- A. Settings > Wallet credit by admins reads its saved limits with its own read
--    (admin_wallet_credit_settings), for admins only, and sees what a save wrote; an admin whose
--    profile has no phone number (the old workaround read the limits through a lookup on the
--    admin's own number) reads them too.
-- Everything here is rolled back.
\set ON_ERROR_STOP on
begin;

do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_staff uuid := (select id from public.profiles where phone = '919999900098');
  v_support uuid := (select id from public.profiles where phone = '919999900096');
  v_customer uuid := (select id from public.profiles where phone = '919999900001');
  v_s jsonb;
  v_who uuid;
begin
  if v_admin is null or v_staff is null or v_customer is null then
    raise exception 'test people missing (run after smoke.sql)';
  end if;
  if has_function_privilege('anon', 'public.admin_wallet_credit_settings()', 'execute') then
    raise exception 'anon may read the wallet credit limits';
  end if;

  -- Nobody but an admin reads them.
  foreach v_who in array array[v_staff, v_support, v_customer] loop
    perform set_config('request.jwt.claim.sub', v_who::text, true);
    begin
      perform public.admin_wallet_credit_settings();
      raise exception 'a non-admin read the wallet credit limits';
    exception when others then
      if sqlerrm <> 'FORBIDDEN' then raise; end if;
    end;
  end loop;

  -- An admin reads what was saved, also without a phone number on the profile.
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.admin_update_wallet_credit_settings(150000, 40000);
  update public.profiles set phone = null where id = v_admin;
  v_s := public.admin_wallet_credit_settings();
  if (v_s->>'max_credit')::bigint <> 150000 or (v_s->>'confirm_above')::bigint <> 40000 then
    raise exception 'the saved limits do not read back: %', v_s;
  end if;
  if v_s ? 'id' or (v_s->>'updated_by')::uuid is distinct from v_admin then
    raise exception 'the limits read is not as expected: %', v_s;
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
  raise notice 'wallet credit limits read OK';
end $$;

rollback;
