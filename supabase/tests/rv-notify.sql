-- Review rv-notify (0146): fixes to the notifier (0143) and the waitlist without a login (0139).
-- Runs after the other tests; everything here is rolled back.
-- A. An admin message with a price or an offer reaches only customers who said yes to offers
--    (core.offers_due: weekly means one such message a week); one without reaches everyone.
-- B. "Leave out customers who set Offers to Off": a customer with no saved choice has Offers off.
-- C. An admin message needs its audience's store (else BAD_AUDIENCE), and is sent as written (no {items}).
-- D. Learning: hourly only customers with a new delivery (others keep their estimate; windows that
--    opened are brought up to date); saving the window rules learns at the next run, not in the request.
-- E. Deleting an account deletes that number's sign-ups on the waitlist without a login.
\set ON_ERROR_STOP on
begin;

create function pg_temp.rv_order(p_user uuid, p_store uuid, p_at timestamptz, p_product uuid)
returns uuid language plpgsql as $$
declare
  v_id uuid;
begin
  insert into public.orders (user_id, store_id, address_snapshot, status, payment_method, subtotal, discount, total, created_at, delivered_at, channel)
  values (p_user, p_store, '{"city": "Test"}', 'delivered', 'cod', 1000, 0, 1000, p_at, p_at + interval '9 minutes', 'ten_min')
  returning id into v_id;
  insert into public.order_items (order_id, product_id, name, unit_label, quantity, unit_price, mrp, line_total)
  values (v_id, p_product, 'Item', '1 pc', 1, 1000, 1000, 1000);
  return v_id;
end;
$$;

do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  c1 uuid;
  c2 uuid;
  c3 uuid;
  c4 uuid;
  v_store uuid;
  milk uuid;
  v_msg uuid;
  v_msg2 uuid;
  v_msg3 uuid;
  v_r jsonb;
  h public.notify_habits%rowtype;
begin
  if v_admin is null then
    raise exception 'test admin missing (run after smoke.sql)';
  end if;
  insert into auth.users (phone) select x from unnest(array['919999901461', '919999901462', '919999901463', '919999901464']) x
   where not exists (select 1 from auth.users where phone = x);
  c1 := (select id from public.profiles where phone = '919999901461');
  c2 := (select id from public.profiles where phone = '919999901462');
  c3 := (select id from public.profiles where phone = '919999901463');
  c4 := (select id from public.profiles where phone = '919999901464');
  update public.profiles set role = 'customer' where id in (c1, c2, c3, c4);
  update public.festivals set active = false;
  delete from public.push_tokens;
  delete from public.notify_sends;
  update public.notify_settings set is_on = true, store_hours_only = false, skip_offers_off = false;

  insert into public.stores (name, code, address, lat, lng, service_radius_m, opens_at, closes_at)
  values ('Review notify', 'RVNTF', 'A', -33.8, 18.7, 3000, '00:00', '00:00') returning id into v_store;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, images)
  values ((select id from public.categories where slug = 'dairy-bread-eggs-milk'), 'Review Milk', 'rv-notify-milk', '500 ml', 3000, 2900, array['https://img.test/rvm.jpg'])
  returning id into milk;
  insert into public.inventory (store_id, product_id, quantity, listed) values (v_store, milk, 50, true);
  insert into public.push_tokens (user_id, token, platform)
  values (c1, 'ExponentPushToken[rv-1]', 'android'), (c2, 'ExponentPushToken[rv-2]', 'android'), (c3, 'ExponentPushToken[rv-3]', 'android');
  -- c1 buys milk every 4 days (the window is open now); c2 and c3 once each, long ago; c2's last delivery is new.
  perform pg_temp.rv_order(c1, v_store, now() - interval '12 days', milk);
  perform pg_temp.rv_order(c1, v_store, now() - interval '8 days', milk);
  perform pg_temp.rv_order(c1, v_store, now() - interval '4 days', milk);
  perform pg_temp.rv_order(c2, v_store, now() - interval '9 days', milk);
  perform pg_temp.rv_order(c2, v_store, now() - interval '5 days', milk);
  perform pg_temp.rv_order(c3, v_store, now() - interval '30 days', milk);
  -- c1 said yes to weekly offers; c2 never chose (Off since 0133); c3 chose Off.
  insert into public.notification_prefs (user_id, offers) values (c1, 'weekly'), (c3, 'off')
  on conflict (user_id) do update set offers = excluded.offers;

  -- A. Offers in admin messages ---------------------------------------------------------------------
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v_msg := public.admin_notifier_send_message(jsonb_build_object('body', 'Fresh paneer at 10% off this weekend.', 'audience', 'store', 'store_id', v_store,
                                                                 'opens', jsonb_build_object('kind', 'search', 'q', 'paneer')));
  perform set_config('request.jwt.claim.sub', '', true);
  perform core.notify_plan(now());
  if exists (select 1 from public.notify_sends where admin_message_id = v_msg and user_id in (c2, c3)) then
    raise exception 'an offer reached a customer who did not say yes to offers';
  end if;
  if not exists (select 1 from public.notify_sends where admin_message_id = v_msg and user_id = c1) then
    raise exception 'the offer did not reach the customer who said yes';
  end if;
  if (select reach from public.notify_admin_messages where id = v_msg) <> 1 then
    raise exception 'reach of an offer: %', (select reach from public.notify_admin_messages where id = v_msg);
  end if;
  if (select status from public.notify_admin_messages where id = v_msg) <> 'sent' then
    raise exception 'the offer message is not finished once everyone it may reach has it';
  end if;
  -- A second offer the same week: weekly means one.
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v_msg2 := public.admin_notifier_send_message(jsonb_build_object('body', 'Free delivery on ghee today.', 'audience', 'all',
                                                                  'opens', jsonb_build_object('kind', 'home')));
  v_msg3 := public.admin_notifier_send_message(jsonb_build_object('body', 'New filter coffee is in.', 'audience', 'all',
                                                                  'opens', jsonb_build_object('kind', 'home')));
  perform set_config('request.jwt.claim.sub', '', true);
  perform core.notify_plan(now());
  if exists (select 1 from public.notify_sends where admin_message_id = v_msg2) then
    raise exception 'a second offer in the week reached a weekly customer';
  end if;
  if (select count(*) from public.notify_sends where admin_message_id = v_msg3) <> 3 then
    raise exception 'a message without an offer should reach everyone: %', (select count(*) from public.notify_sends where admin_message_id = v_msg3);
  end if;

  -- B. Leave out customers with Offers off ----------------------------------------------------------
  update public.notify_settings set skip_offers_off = true;
  if (select count(*) from core.notify_audience(v_store, null, null)) <> 1
     or not exists (select 1 from core.notify_audience(v_store, null, null) a where a.user_id = c1) then
    raise exception 'Offers off left out: % reached', (select count(*) from core.notify_audience(v_store, null, null));
  end if;
  update public.notify_settings set skip_offers_off = false;

  -- C. Audience and words of an admin message --------------------------------------------------------
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  begin
    perform public.admin_notifier_send_message(jsonb_build_object('body', 'New filter coffee is in.', 'audience', 'store',
                                                                  'opens', jsonb_build_object('kind', 'home')));
    raise exception 'a store message without its store was accepted';
  exception when others then
    if sqlerrm <> 'BAD_AUDIENCE' then raise; end if;
  end;
  begin
    perform public.admin_notifier_send_message(jsonb_build_object('body', 'Fresh {items} are in.', 'audience', 'all',
                                                                  'opens', jsonb_build_object('kind', 'home')));
    raise exception 'an admin message with {items} was accepted';
  exception when others then
    if sqlerrm <> 'PHRASE_FAILS_CHECK' then raise; end if;
  end;
  if (public.notify_phrase_check('Fresh {items} are in.', true)->>'ok')::boolean
     or not (public.notify_phrase_check('Fresh {items} are in.', false)->>'ok')::boolean then
    raise exception 'the check as the Console runs it for admin messages and phrases';
  end if;
  perform set_config('request.jwt.claim.sub', '', true);

  -- D. Learning -------------------------------------------------------------------------------------
  perform core.notify_learn(null, now());
  -- c2's latest delivery is new (after the last learning).
  perform pg_temp.rv_order(c2, v_store, now() - interval '20 minutes', milk);
  update public.notify_state set learned_at = now() - interval '2 hours', full_learned_at = now() - interval '3 hours';
  update public.notify_habits set learned_at = '2001-01-01' where user_id in (c1, c2);
  -- c1's window opened: shown as waiting until the status is brought up to date.
  update public.notify_habits set status = 'waiting' where user_id = c1;
  v_r := public.run_notifier(now());
  select * into h from public.notify_habits where user_id = c1;
  if h.learned_at <> '2001-01-01' then
    raise exception 'the hourly learning read every customer''s orders again (c1 had no new delivery)';
  end if;
  if h.status <> 'open' then
    raise exception 'the hourly learning left c1''s open window as %', h.status;
  end if;
  if (select learned_at from public.notify_habits where user_id = c2) = '2001-01-01' or (select buys from public.notify_habits where user_id = c2) <> 3 then
    raise exception 'the customer with a new delivery was not learnt again';
  end if;
  -- Saving the window rules: learnt at the next run, not inside the admin's request.
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform public.admin_notifier_save_rules('{"window_days": 3}');
  perform set_config('request.jwt.claim.sub', '', true);
  if (select learned_at from public.notify_habits where user_id = c1) <> '2001-01-01' or (select learned_at from public.notify_state) is not null then
    raise exception 'saving the rules learnt everyone inside the request';
  end if;
  perform public.run_notifier(now());
  if (select learned_at from public.notify_habits where user_id = c1) = '2001-01-01' or (select full_learned_at from public.notify_state) is null then
    raise exception 'the next run did not learn everyone after the rules changed';
  end if;

  -- E. Deleting an account and the waitlist without a login -----------------------------------------
  insert into public.open_waitlist (name, phone, area, source) values ('Asha', '919999901464', 'Kondapur', 'web'), ('Ravi', '919999901465', 'Kondapur', 'web');
  insert into public.open_waitlist_tries (device, network, phone_hash, outcome)
  values ('device-rv-notify', null, core.phone_one_way('919999901464'), 'joined');
  perform core.account_erase(c4, null);
  if exists (select 1 from public.open_waitlist where phone = '919999901464')
     or exists (select 1 from public.open_waitlist_tries where phone_hash = core.phone_one_way('919999901464')) then
    raise exception 'the deleted account''s number is still on the waitlist';
  end if;
  if not exists (select 1 from public.open_waitlist where phone = '919999901465') then
    raise exception 'another number was taken off the waitlist';
  end if;
end $$;

rollback;
