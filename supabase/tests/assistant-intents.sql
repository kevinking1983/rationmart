-- Runs after the other tests. 0054: "once ordered is ordered" (a customer cannot cancel a placed
-- order; only an unpaid online order is closed when its payment never completed), support no longer
-- cancels orders, "tell me when it is back" (only the customer saves it; it comes back once), and
-- order ratings. The AI role can do none of these.
\set ON_ERROR_STOP on
insert into auth.users (phone) select '919999900072' where not exists (select 1 from auth.users where phone = '919999900072');
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_other uuid := (select id from public.profiles where phone = '919999900072');
  v_store uuid := (select id from public.stores where code = 'RC01');
  v_addr uuid := (select id from public.addresses where user_id = (select id from public.profiles where phone = '919999900001') order by created_at limit 1);
  v_product uuid;
  v_out uuid;
  v_order uuid;
  v_status text;
  v jsonb;
  n integer;
begin
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  v_product := (select p.id from public.products p join public.inventory i on i.product_id = p.id and i.store_id = v_store
                 where p.orderable and p.is_active and i.listed and i.quantity - i.reserved > 10 order by p.name limit 1);

  -- 1. Once ordered is ordered ---------------------------------------------------------------
  -- A placed cash-on-delivery order, in every status a customer could once cancel in: refused.
  v_order := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_product, 'quantity', 1)), 'cod')->>'order_id')::uuid;
  foreach v_status in array array['placed', 'accepted', 'awaiting_confirmation', 'awaiting_customer'] loop
    update public.orders set status = v_status::public.order_status where id = v_order;
    begin
      perform public.cancel_order(v_order, v_user, 'Cancelled by customer', true);
      raise exception 'expected ORDER_CANNOT_BE_CANCELLED for %', v_status;
    exception when others then
      if sqlerrm <> 'ORDER_CANNOT_BE_CANCELLED' then raise; end if;
    end;
  end loop;
  -- A B2B order waiting for payment after the shop confirmed it: the buyer cannot drop it either.
  update public.orders set status = 'pending_payment', channel = 'b2b' where id = v_order;
  begin
    perform public.cancel_order(v_order, v_user, 'Payment cancelled', true);
    raise exception 'expected ORDER_CANNOT_BE_CANCELLED (confirmed B2B order)';
  exception when others then
    if sqlerrm <> 'ORDER_CANNOT_BE_CANCELLED' then raise; end if;
  end;
  update public.orders set status = 'placed', channel = 'ten_min' where id = v_order;
  if (select status from public.orders where id = v_order) <> 'placed' then raise exception 'refused cancel changed the order'; end if;
  -- Another customer: still FORBIDDEN first.
  begin
    perform public.cancel_order(v_order, v_other, 'x', true);
    raise exception 'expected FORBIDDEN';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  -- The store's tools still cancel (admin/owner tools stay).
  perform public.staff_cancel_order(v_order, 'Store could not deliver');
  if (select status from public.orders where id = v_order) <> 'cancelled' then raise exception 'staff cancel should still work'; end if;

  -- An online order whose payment never completed: the customer's app closes it, stock comes back.
  n := (select reserved from public.inventory where store_id = v_store and product_id = v_product);
  v_order := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_product, 'quantity', 2)), 'upi')->>'order_id')::uuid;
  perform public.attach_provider_order(v_order, 'order_unpaid_0054');
  perform public.cancel_order(v_order, v_user, 'Payment cancelled', true);
  if (select status from public.orders where id = v_order) <> 'cancelled' or (select reserved from public.inventory where store_id = v_store and product_id = v_product) <> n then
    raise exception 'an unpaid order should close and free its stock';
  end if;
  -- Once paid, it is a placed order: refused.
  v_order := (public.place_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_product, 'quantity', 1)), 'upi')->>'order_id')::uuid;
  perform public.attach_provider_order(v_order, 'order_paid_0054');
  perform public.confirm_payment(v_order, 'order_paid_0054', 'pay_paid_0054', 'upi', null);
  update public.orders set status = 'pending_payment' where id = v_order;  -- even if a status lagged behind the payment
  begin
    perform public.cancel_order(v_order, v_user, 'Payment cancelled', true);
    raise exception 'expected ORDER_CANNOT_BE_CANCELLED (paid)';
  exception when others then
    if sqlerrm <> 'ORDER_CANNOT_BE_CANCELLED' then raise; end if;
  end;
  update public.orders set status = 'placed' where id = v_order;

  -- Support's plain "cancel the ticket's order" is gone; failed deliveries go through approval (0052).
  if to_regprocedure('public.support_cancel_order(uuid, text)') is not null then raise exception 'support_cancel_order should be dropped'; end if;
  if to_regprocedure('public.support_request_failed_delivery(uuid, text, text, text)') is null then raise exception 'failed-delivery request missing'; end if;
  -- Customers cannot call cancel_order directly at all.
  if has_function_privilege('authenticated', 'public.cancel_order(uuid, uuid, text, boolean)', 'execute') then raise exception 'cancel_order must not be callable by authenticated'; end if;

  -- 2. "Tell me when it is back" ---------------------------------------------------------------
  v_out := (select p.id from public.products p join public.inventory i on i.product_id = p.id and i.store_id = v_store
             where p.is_active and i.listed and p.id <> v_product order by p.name offset 3 limit 1);
  update public.inventory set quantity = reserved where store_id = v_store and product_id = v_out;

  perform set_config('request.jwt.claim.sub', v_user::text, true);
  execute 'set local role authenticated';
  begin
    perform public.customer_stock_alert(v_store, v_product);
    raise exception 'expected IN_STOCK';
  exception when others then
    if sqlerrm <> 'IN_STOCK' then raise; end if;
  end;
  perform public.customer_stock_alert(v_store, v_out);
  perform public.customer_stock_alert(v_store, v_out);  -- twice is once
  v := public.customer_stock_alerts();
  if jsonb_array_length(v) <> 1 or v->0->>'product_id' <> v_out::text or (v->0->>'back')::boolean or v->0->>'back_at' is not null or v->0->>'store_name' is null then
    raise exception 'stock alert list wrong: %', v;
  end if;
  if jsonb_array_length(public.customer_memory()->'stock_alerts') <> 1 then raise exception 'What RATION remembers should list the alert'; end if;
  -- Customers write only through the function.
  begin
    insert into public.stock_alerts (user_id, store_id, product_id) values (v_user, v_store, v_product);
    raise exception 'expected permission denied (stock_alerts insert)';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';
  -- Another customer sees none of it.
  perform set_config('request.jwt.claim.sub', v_other::text, true);
  execute 'set local role authenticated';
  if jsonb_array_length(public.customer_stock_alerts()) <> 0 or exists (select 1 from public.stock_alerts) then raise exception 'another customer saw the alert'; end if;
  execute 'reset role';

  -- The AI role can save nothing here.
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  execute 'set local role ai_service';
  begin
    perform public.customer_stock_alert(v_store, v_out);
    raise exception 'expected permission denied (customer_stock_alert for the AI role)';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.customer_rate_order(v_order, 5);
    raise exception 'expected permission denied (customer_rate_order for the AI role)';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';

  -- Stock comes back: marked once (the push goes through notify-order where notifications are set up).
  update public.inventory set quantity = reserved + 5 where store_id = v_store and product_id = v_out;
  if (select back_at from public.stock_alerts where user_id = v_user and product_id = v_out) is null then raise exception 'alert not marked back'; end if;
  v := public.customer_stock_alerts();
  if not (v->0->>'back')::boolean then raise exception 'alert should show back: %', v; end if;
  -- Asking again while in stock is refused; removing works; forgetting preferences deletes all.
  begin
    perform public.customer_stock_alert(v_store, v_out);
    raise exception 'expected IN_STOCK (back)';
  exception when others then
    if sqlerrm <> 'IN_STOCK' then raise; end if;
  end;
  perform public.customer_stock_alert(v_store, v_out, false);
  if exists (select 1 from public.stock_alerts where user_id = v_user) then raise exception 'alert not removed'; end if;
  update public.inventory set quantity = reserved where store_id = v_store and product_id = v_out;
  perform public.customer_stock_alert(v_store, v_out);
  perform public.customer_forget_preferences();
  if exists (select 1 from public.stock_alerts where user_id = v_user) then raise exception 'forget should delete alerts'; end if;
  update public.inventory set quantity = reserved + 5 where store_id = v_store and product_id = v_out;

  -- 3. Rating a delivered order -----------------------------------------------------------------
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform public.customer_rate_order(v_order, 4);
    raise exception 'expected ORDER_NOT_DELIVERED';
  exception when others then
    if sqlerrm <> 'ORDER_NOT_DELIVERED' then raise; end if;
  end;
  update public.orders set status = 'delivered', delivered_at = now() - interval '1 day' where id = v_order;
  begin
    perform public.customer_rate_order(v_order, 6);
    raise exception 'expected BAD_REQUEST';
  exception when others then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;
  execute 'set local role authenticated';
  perform public.customer_rate_order(v_order, 4, 'Quick');
  perform public.customer_rate_order(v_order, 5);
  if public.customer_order_rating(v_order) <> 5 or (select count(*) from public.order_ratings where order_id = v_order) <> 1 then raise exception 'rating not saved once'; end if;
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', v_other::text, true);
  begin
    perform public.customer_rate_order(v_order, 1);
    raise exception 'expected ORDER_NOT_FOUND';
  exception when others then
    if sqlerrm <> 'ORDER_NOT_FOUND' then raise; end if;
  end;
  if public.customer_order_rating(v_order) is not null then raise exception 'another customer read the rating'; end if;
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  update public.orders set delivered_at = now() - interval '15 days' where id = v_order;
  begin
    perform public.customer_rate_order(v_order, 3);
    raise exception 'expected RATING_CLOSED';
  exception when others then
    if sqlerrm <> 'RATING_CLOSED' then raise; end if;
  end;

  -- Grants: the customer functions are not open to anon or PUBLIC.
  if has_function_privilege('anon', 'public.customer_stock_alert(uuid, uuid, boolean)', 'execute')
     or has_function_privilege('anon', 'public.customer_rate_order(uuid, integer, text)', 'execute')
     or has_function_privilege('authenticated', 'public.stock_alerts_back()', 'execute') then
    raise exception '0054 grants too wide';
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
  raise notice 'once ordered is ordered, stock alerts and order ratings OK';
end $$;
