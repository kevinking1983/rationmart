-- 0126: Deleting an account also clears the handwritten-list call's words (m-account build, wave 2
-- of the customer redesign; the photocall build's follow-up).
--
-- 0121 added what was agreed on the store's confirmation call (photo_requests.agreed_note) and the
-- calls and messages on a photo order (photo_request_events: messages both ways, call outcomes with a
-- note). A photo order that became an order is kept on erasure (its photos stay with the bill), so
-- its agreed_note stayed. Now core.account_erase (latest: 0112) also:
-- * clears photo_requests.note and agreed_note on the person's kept photo orders;
-- * removes the events of the person's photo orders (the calls, messages and outcome notes);
-- * clears the text of anything the person wrote on another customer's photo order (by_user), keeping
--   the row (who called, when) for that order.
--
-- Replaced (from its latest definition, 0112): core.account_erase.

create or replace function core.account_erase(p_user uuid, p_by uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_profile public.profiles%rowtype;
  v_kind text;
  v_erased jsonb := '{}'::jsonb;
  v_kept jsonb;
  v_n integer;
  v_auth boolean := true;
  v_set text;
  r record;
  -- Kept: money, orders, the B2B buyer's tax details, ratings, staff tables, and tables handled below.
  v_keep text[] := array['profiles', 'customer_dues', 'business_profiles', 'coupons', 'order_ratings', 'delivery_ratings',
                         'owners', 'store_members', 'support_agents', 'admin_auto_work', 'two_step_resets', 'photo_requests'];
begin
  select * into v_profile from public.profiles where id = p_user for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001';
  end if;
  v_kind := coalesce(core.account_kind(p_user), 'customer');

  if v_kind = 'customer' then
    -- Photo orders that never became an order go; those that did keep their photos with the bill.
    delete from public.photo_requests pr where pr.user_id = p_user and not exists (select 1 from public.orders o where o.photo_request_id = pr.id);
    get diagnostics v_n = row_count;
    if v_n > 0 then v_erased := v_erased || jsonb_build_object('photo_requests', v_n); end if;
    -- Kept photo orders (they became orders): the customer's note and what was agreed on the
    -- store's confirmation call (0121) are the person's own words, so they go.
    update public.photo_requests set note = null, agreed_note = null
     where user_id = p_user and (note is not null or agreed_note is not null);
    get diagnostics v_n = row_count;
    if v_n > 0 then v_erased := v_erased || jsonb_build_object('photo_request_notes', v_n); end if;
    -- The calls and messages on the person's photo orders (0121): the messages both ways and the
    -- call outcomes' notes hold the person's words, so the rows go (the loop below would remove them
    -- by user_id too; doing it here keeps it true if that column ever changes).
    delete from public.photo_request_events where user_id = p_user;
    get diagnostics v_n = row_count;
    if v_n > 0 then v_erased := v_erased || jsonb_build_object('photo_request_events', v_n); end if;
    -- Shopping history (views, searches, cart changes).
    delete from public.analytics_events where user_id = p_user;
    get diagnostics v_n = row_count;
    if v_n > 0 then v_erased := v_erased || jsonb_build_object('analytics_events', v_n); end if;
    -- Everything else that belongs only to the person (it would go with the profile): addresses, cart,
    -- preferences, pairings, stock alerts, plans, reviews, push tokens, waitlists, sign-ups, and tables
    -- added later that point to the person the same way.
    for r in
      select c.conrelid::regclass::text as tbl, a.attname::text as col
        from pg_constraint c
        join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
       where c.contype = 'f' and c.confdeltype = 'c' and array_length(c.conkey, 1) = 1
         and c.confrelid in ('public.profiles'::regclass, 'auth.users'::regclass)
         and a.attname = 'user_id'
         and c.conrelid::regclass::text <> all (v_keep)
       order by 1
    loop
      execute format('delete from %s where %I = $1', r.tbl, r.col) using p_user;
      get diagnostics v_n = row_count;
      if v_n > 0 then v_erased := v_erased || jsonb_build_object(r.tbl, v_n); end if;
    end loop;
    -- Past orders: the street address goes, the area and pincode stay. The delivery point stays only
    -- where a rider was paid by the distance to it. A B2B order's buyer details stay (the invoice).
    update public.orders o
       set address_snapshot = jsonb_strip_nulls(jsonb_build_object(
             'label', o.address_snapshot->'label', 'area', o.address_snapshot->'area', 'city', o.address_snapshot->'city',
             'state', o.address_snapshot->'state', 'pincode', o.address_snapshot->'pincode', 'erased', true)
             || case when o.rider_id is not null
                       or exists (select 1 from public.rider_tab_lines l where l.order_id = o.id)
                       or exists (select 1 from public.failed_deliveries f where f.order_id = o.id)
                     then jsonb_strip_nulls(jsonb_build_object('lat', o.address_snapshot->'lat', 'lng', o.address_snapshot->'lng'))
                     else '{}'::jsonb end),
           customer_note = null
     where o.user_id = p_user and o.business_snapshot is null and o.address_snapshot is not null
       and not (o.address_snapshot ? 'erased');
    get diagnostics v_n = row_count;
    if v_n > 0 then v_erased := v_erased || jsonb_build_object('order_addresses', v_n); end if;
    update public.orders set customer_note = null where user_id = p_user and customer_note is not null;
    update public.order_ratings set note = null where user_id = p_user and note is not null;
    -- Help requests stay (refund approvals hang on them); the customer's own words go.
    update public.support_messages set body = '(Removed when the account was deleted)', attachments = '{}'
     where author_id = p_user and body is distinct from '(Removed when the account was deleted)';
    get diagnostics v_n = row_count;
    if v_n > 0 then v_erased := v_erased || jsonb_build_object('support_messages', v_n); end if;
  else
    -- A delivery partner: offline at once, live position and phones gone; pay records stay.
    delete from public.rider_locations where rider_id = p_user;
    delete from public.push_tokens where user_id = p_user;
    update public.rider_offers set status = 'cancelled', closed_at = now() where rider_id = p_user and status = 'offered';
  end if;

  -- Anything the person wrote on another customer's photo order (a store message, a call note): the
  -- words go, the record of the call stays for that order.
  update public.photo_request_events set body = null where by_user = p_user and body is not null;
  get diagnostics v_n = row_count;
  if v_n > 0 then v_erased := v_erased || jsonb_build_object('photo_request_texts', v_n); end if;

  -- What was asked of the AI (the text); the counts stay for the AI scorecard.
  update public.ai_recommendations
     set input_summary = null, output = null, final_output = null, text_deleted_at = coalesce(text_deleted_at, now())
   where requested_by = p_user and (input_summary is not null or output is not null or final_output is not null);
  get diagnostics v_n = row_count;
  if v_n > 0 then v_erased := v_erased || jsonb_build_object('ai_texts', v_n); end if;

  update public.profiles
     set full_name = case when v_kind = 'rider' then 'Deleted delivery partner' else 'Deleted customer' end,
         phone = null, email = null, avatar_url = null, referral_code = null
   where id = p_user;

  -- The login: no phone, no e-mail, no way back in. Columns and tables are checked first (the test
  -- database has a small copy of auth.users). Without the rights, the rest still counts and the
  -- Console shows that the login needs removing by hand.
  begin
    select string_agg(format('%I = %s', c.column_name, case c.column_name when 'raw_user_meta_data' then '''{}''::jsonb'
                                                                          when 'phone_change' then ''''''
                                                                          when 'email_change' then ''''''
                                                                          else 'null' end), ', ')
      into v_set
      from information_schema.columns c
     where c.table_schema = 'auth' and c.table_name = 'users'
       and c.column_name in ('phone', 'email', 'phone_change', 'email_change', 'raw_user_meta_data');
    if v_set is not null then
      execute format('update auth.users set %s where id = $1', v_set) using p_user;
    end if;
    if to_regclass('auth.identities') is not null then execute 'delete from auth.identities where user_id = $1' using p_user; end if;
    if to_regclass('auth.sessions') is not null then execute 'delete from auth.sessions where user_id = $1' using p_user; end if;
    if to_regclass('auth.refresh_tokens') is not null then execute 'delete from auth.refresh_tokens where user_id::text = $1::text' using p_user; end if;
    if to_regclass('auth.mfa_factors') is not null then execute 'delete from auth.mfa_factors where user_id = $1' using p_user; end if;
  exception when insufficient_privilege then
    v_auth := false;
  end;

  v_kept := jsonb_strip_nulls(jsonb_build_object(
    'orders', (select count(*) from public.orders where user_id = p_user or rider_id = p_user),
    'wallet_balance', v_profile.wallet_balance,
    'wallet_entries', (select count(*) from public.wallet_transactions where user_id = p_user),
    'dues', (select count(*) from public.customer_dues where user_id = p_user),
    'help_requests', (select count(*) from public.support_tickets where user_id = p_user),
    'business_details', (select count(*) from public.business_profiles where user_id = p_user)));
  return jsonb_build_object('kind', v_kind, 'erased', v_erased, 'kept', v_kept, 'login_removed', v_auth, 'by', p_by);
end;
$$;
revoke execute on function core.account_erase(uuid, uuid) from public, anon, authenticated, service_role;
