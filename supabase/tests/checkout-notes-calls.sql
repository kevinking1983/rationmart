-- Runs after the other tests (checkout-notes-calls.sql). checkout build (0176), next-level review points 127 and 135:
--   127: the note for the delivery partner and the ticked tiles are saved with the address, only the
--        customer's own, only the four tiles and up to 200 characters; the order keeps its own note.
--   135: no swap without a call; a line found out of stock while packing is flagged for a recount and
--        the executive's record of the call (replaced, refunded, no answer) goes through the existing
--        substitution and refund paths, logged under them. Everything here is rolled back.
\set ON_ERROR_STOP on
begin;
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_staff uuid := (select id from public.profiles where phone = '919999900098');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_store uuid := (select id from public.stores where code = 'RC01');
  v_addr uuid := (select id from public.addresses where user_id = (select id from public.profiles where phone = '919999900001') and saved order by created_at limit 1);
  v_milk uuid := (select id from public.products where slug = 'toned-milk');
  v_alt uuid := (select id from public.products where slug = 'amul-toned-milk-500ml');
  v_price bigint;
  v_o uuid;
  v_line uuid;
  v_total bigint;
  v_res jsonb;
  v_n integer;
  v_cf integer := 0;
begin
  -- ---------------------------------------------------------------- 127: notes kept with the address
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  execute 'set local role authenticated';
  update public.addresses set delivery_note = 'Gate 2, tower B, flat 1204', delivery_tiles = array['Leave at the door', 'Pet at home'] where id = v_addr;
  get diagnostics v_n = row_count;
  if v_n <> 1 then raise exception 'the customer could not save the note with their address'; end if;
  -- Someone else's address: the row rule hides it.
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  update public.addresses set delivery_note = 'Not mine' where id = v_addr;
  get diagnostics v_n = row_count;
  if v_n <> 0 then raise exception 'another person changed the customer''s delivery note'; end if;
  execute 'reset role';
  if (select delivery_note || '|' || array_to_string(delivery_tiles, ',') from public.addresses where id = v_addr) <> 'Gate 2, tower B, flat 1204|Leave at the door,Pet at home' then
    raise exception 'note not kept with the address';
  end if;
  begin
    update public.addresses set delivery_tiles = array['Ring twice'] where id = v_addr;
    raise exception 'expected a refused tile';
  exception when check_violation then null;
  end;
  begin
    update public.addresses set delivery_note = repeat('x', 201) where id = v_addr;
    raise exception 'expected a refused long note';
  exception when check_violation then null;
  end;
  begin
    update public.addresses set delivery_note = '' where id = v_addr;
    raise exception 'expected an empty note refused (null means none)';
  exception when check_violation then null;
  end;
  -- A new address has none.
  if (select count(*) from public.addresses where delivery_tiles <> '{}' and id <> v_addr) <> 0 then raise exception 'tiles appeared on other addresses'; end if;

  -- The order keeps the note sent with it (changed for this order only); the address keeps its own.
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  -- Earlier tests opened nearer dark stores (forecast.sql's FCT1): RC01 serves this address here (rolled back).
  update public.stores set is_open = false where kind = 'dark_store' and id <> v_store;
  update public.stores set is_open = true where id = v_store;
  delete from public.customer_preferences where user_id = v_user;
  perform public.admin_link_products(v_milk, v_alt, 'equivalent');
  perform public.staff_record_stock(v_store, v_milk, 'intake', 20, 'checkout test');
  perform public.staff_record_stock(v_store, v_alt, 'intake', 20, 'checkout test');
  update public.inventory set listed = true where store_id = v_store and product_id in (v_milk, v_alt);
  v_price := (select coalesce(i.price_override, p.price) from public.products p join public.inventory i on i.product_id = p.id and i.store_id = v_store where p.id = v_milk);
  v_o := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_milk, 'quantity', 1)), 'cod',
                             null, 0, 'Leave at the door. Ring once today')->>'order_id')::uuid;
  if (select customer_note from public.orders where id = v_o) <> 'Leave at the door. Ring once today'
     or (select delivery_note from public.addresses where id = v_addr) <> 'Gate 2, tower B, flat 1204' then
    raise exception 'the one-order note and the saved note got mixed';
  end if;

  -- ---------------------------------------------------------------- 135: the choice no longer counts
  -- An old choice still saved ("replace with a similar item") is not copied onto a new order.
  insert into public.customer_preferences (user_id, substitution_mode) values (v_user, 'replace_similar')
  on conflict (user_id) do update set substitution_mode = 'replace_similar';
  v_o := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_milk, 'quantity', 1)), 'cod')->>'order_id')::uuid;
  if (select substitution_pref->>'mode' from public.orders where id = v_o) <> 'call_me' then raise exception 'a new order kept the old choice'; end if;
  v_line := (select id from public.order_items where order_id = v_o);
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  if not exists (select 1 from public.substitution_options(v_line) o where o.product_id = v_alt and o.allowed and o.why like '%agrees on the call') then
    raise exception 'linked item not offered: %', (select jsonb_agg(o) from public.substitution_options(v_line) o);
  end if;
  -- No swap without a call, even with the old "similar item" choice.
  begin
    perform public.staff_substitute_item(v_line, v_alt);
    raise exception 'expected CUSTOMER_CHOICE';
  exception when others then
    if sqlerrm <> 'CUSTOMER_CHOICE:Call the customer first' then raise; end if;
  end;
  if exists (select 1 from public.substitution_events where order_id = v_o) then raise exception 'swapped without a call'; end if;
  delete from public.customer_preferences where user_id = v_user;

  -- Who may record, and what.
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform public.staff_packing_out_of_stock(v_line, 'refunded');
    raise exception 'expected FORBIDDEN';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  foreach v_res in array array['{"o": "replaced"}', '{"o": "refunded", "p": true}', '{"o": "maybe"}']::jsonb[] loop
    begin
      perform public.staff_packing_out_of_stock(v_line, v_res->>'o', case when v_res ? 'p' then v_alt end);
      raise exception 'expected BAD_REQUEST for %', v_res;
    exception when others then
      if sqlerrm <> 'BAD_REQUEST' then raise; end if;
    end;
  end loop;
  if has_function_privilege('anon', 'public.staff_packing_out_of_stock(uuid, text, uuid)', 'execute')
     or has_function_privilege('ai_service', 'public.staff_packing_out_of_stock(uuid, text, uuid)', 'execute')
     or not has_function_privilege('authenticated', 'public.staff_packing_out_of_stock(uuid, text, uuid)', 'execute') then
    raise exception 'staff_packing_out_of_stock: wrong grants';
  end if;
  if has_table_privilege('ai_service', 'public.packing_calls', 'insert') then raise exception 'the AI role can write a packing call'; end if;

  -- (a) Replaced: the customer said yes to the other brand on the call.
  v_res := public.staff_packing_out_of_stock(v_line, 'replaced', v_alt);
  if (select quantity::text || '/' || change from public.order_items where id = v_line) <> '0/removed'
     or not exists (select 1 from public.order_items where order_id = v_o and substitute_for = v_line and product_id = v_alt and quantity = 1)
     or not exists (select 1 from public.substitution_events where order_id = v_o and substitute_product_id = v_alt and agreed_by_call and actor = v_staff and mode = 'call_me') then
    raise exception 'replacement not made: %', v_res;
  end if;
  if not exists (select 1 from public.pick_failures f where f.order_item_id = v_line and f.kind = 'out_of_stock' and f.product_id = v_milk
                    and f.reported_by = v_staff and f.resolved_at is null and f.id = (v_res->>'flag_id')::uuid)
     or not exists (select 1 from public.packing_calls c where c.order_item_id = v_line and c.outcome = 'replaced' and c.replacement_product_id = v_alt
                       and c.recorded_by = v_staff and c.pick_failure_id = (v_res->>'flag_id')::uuid)
     or not exists (select 1 from public.order_events e where e.order_id = v_o and e.actor_id = v_staff and e.note like 'Called the customer about %: they chose %') then
    raise exception 'replacement not flagged, kept or logged under the executive';
  end if;
  -- One answer per line.
  begin
    perform public.staff_packing_out_of_stock(v_line, 'refunded');
    raise exception 'expected INVALID_TRANSITION';
  exception when others then
    if sqlerrm <> 'INVALID_TRANSITION' then raise; end if;
  end;
  -- The recount list shows it as found out of stock (Stock > Stock checks).
  if (select count(*) from public.pick_failures where store_id = v_store and kind = 'out_of_stock' and resolved_at is null) < 1 then raise exception 'not on the recount list'; end if;

  -- (b) Refunded: a prepaid order, the customer chose their money back on the call.
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v_o := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_milk, 'quantity', 2), jsonb_build_object('product_id', v_alt, 'quantity', 1)), 'upi')->>'order_id')::uuid;
  perform public.attach_provider_order(v_o, 'CK_cf_1', 'cashfree');
  perform public.confirm_payment(v_o, 'CK_cf_1', '5176000001', 'upi', null, null, 'cashfree');
  v_line := (select id from public.order_items where order_id = v_o and product_id = v_milk);
  v_total := (select total from public.orders where id = v_o);
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  v_res := public.staff_packing_out_of_stock(v_line, 'refunded');
  if (v_res->>'refunded')::bigint <> 2 * v_price or (select total from public.orders where id = v_o) <> v_total - 2 * v_price
     or (select change from public.order_items where id = v_line) <> 'removed'
     or not exists (select 1 from public.order_adjustments a where a.order_id = v_o and a.kind = 'short_pick' and a.amount = 2 * v_price)
     or not exists (select 1 from public.packing_calls c where c.order_item_id = v_line and c.outcome = 'refunded' and c.refunded = 2 * v_price and c.recorded_by = v_staff)
     or not exists (select 1 from public.order_events e where e.order_id = v_o and e.note like '%they chose their money back') then
    raise exception 'refund on the call not made through the refund path: %', v_res;
  end if;

  -- (c) No answer: a cash order; left out, nothing to pay for it, nothing refunded.
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v_o := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_milk, 'quantity', 1), jsonb_build_object('product_id', v_alt, 'quantity', 1)), 'cod')->>'order_id')::uuid;
  v_line := (select id from public.order_items where order_id = v_o and product_id = v_milk);
  v_total := (select total from public.orders where id = v_o);
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  v_res := public.staff_packing_out_of_stock(v_line, 'no_answer');
  if (v_res->>'refunded')::bigint <> 0 or (select total from public.orders where id = v_o) <> v_total - v_price
     or (select amount from public.payments where order_id = v_o) <> (select total from public.orders where id = v_o)
     or not exists (select 1 from public.packing_calls c where c.order_item_id = v_line and c.outcome = 'no_answer' and c.refunded = 0)
     or not exists (select 1 from public.order_events e where e.order_id = v_o and e.note like '%no answer, so it was left out%') then
    raise exception 'no answer not left out: %', v_res;
  end if;

  -- The calls are for the store's staff and support, not the customer.
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  execute 'set local role authenticated';
  select count(*) into v_cf from public.packing_calls;
  execute 'reset role';
  if v_cf <> 0 then raise exception 'the customer reads the packing calls'; end if;
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  execute 'set local role authenticated';
  select count(*) into v_cf from public.packing_calls;
  execute 'reset role';
  if v_cf <> 3 then raise exception 'the store staff see % packing calls, not 3', v_cf; end if;
  perform set_config('request.jwt.claim.sub', '', true);
  raise notice 'checkout OK';
end $$;
rollback;
