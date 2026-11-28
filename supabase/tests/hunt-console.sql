-- Runs after the other tests (smoke.sql's people). The Console bug hunt (0135, build "hunt-console"):
-- A. Settings > Wallet credit by admins reads its saved limits with its own read
--    (admin_wallet_credit_settings), for admins only, and sees what a save wrote; an admin whose
--    profile has no phone number (the old workaround read the limits through a lookup on the
--    admin's own number) reads them too.
-- B. A help request's refund (support_refund, 0136) locks its ticket and its order before it reads
--    what was paid or asked for, so a second refund at the same moment waits and is counted against
--    the ticket and goodwill limits. One session cannot run two at once: the test checks that the
--    function reads both rows FOR UPDATE before it sums anything, and that a second refund on the
--    ticket counts what the first one asked for.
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

do $$
declare
  v_agent uuid := (select id from public.profiles where phone = '919999900096');
  v_order public.orders%rowtype;
  v_ticket uuid;
  v jsonb;
  v_src text;
begin
  select * into v_order from public.orders where total >= 20000 and status = 'delivered' order by created_at limit 1;
  if v_order.id is null then
    select * into v_order from public.orders where total >= 20000 order by created_at limit 1;
  end if;
  if v_agent is null or v_order.id is null then
    raise exception 'test data missing (run after smoke.sql)';
  end if;
  update public.support_settings set approval_above = 20000, goodwill_limit = 5000;
  insert into public.support_tickets (ticket_number, user_id, order_id, category, first_response_due)
  values ('HC-LOCK1', v_order.user_id, v_order.id, 'other', now()) returning id into v_ticket;

  perform set_config('request.jwt.claim.sub', v_agent::text, true);
  -- ₹60 goodwill is above the ₹50 goodwill limit: it waits for an admin and touches nothing on the order.
  v := public.support_refund(v_ticket, 6000, 'manual', '[]', false, 'late delivery', 'UPI-REF-1');
  if v->>'status' <> 'approval_required' or not (v->'rules') ? 'goodwill_limit' then
    raise exception 'the first refund should wait for an admin: %', v;
  end if;
  -- The ticket and the order are read FOR UPDATE before anything is summed. (One session cannot
  -- race itself, and the ticket's own foreign key already share-locks the order row here, so the
  -- function's text is what is checked.)
  v_src := pg_get_functiondef('public.support_refund(uuid, bigint, text, jsonb, boolean, text, text)'::regprocedure);
  if position('from public.support_tickets where id = p_ticket_id for update' in v_src) = 0
     or position('from public.orders where id = v_ticket.order_id for update' in v_src) = 0
     or position('from public.orders where id = v_ticket.order_id for update' in v_src) > position('sum(amount)' in v_src) then
    raise exception 'support_refund does not lock its ticket and order before it reads what was paid';
  end if;
  -- A second refund counts what the first asked for: ₹150 more on the ticket passes the ₹200 limit.
  v := public.support_refund(v_ticket, 15000, 'manual', '[]', false, 'more goodwill', 'UPI-REF-2');
  if v->>'status' <> 'approval_required' or not (v->'rules') ? 'above_amount' then
    raise exception 'the second refund did not count the first: %', v;
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
  raise notice 'support refund locks OK';
end $$;

rollback;
