-- Standing orders seen ahead (0173, standing build; next-level review point 130): the Console's board of every
-- standing order and the coming 8 weeks (admins: every shop; a shop's people: their own), amounts as estimates at
-- today's prices until the bill is made; the bill made just before dispatch at the price live then (normal orders
-- stay billed when ordered); a prepaid standing order paid online when billed (nothing then at the door) or at the
-- door; the delivery day's first job no longer re-prices; and the Settings switch: off pauses every standing order
-- (no new ones, no message, nothing made), on resumes them without making a date whose cut-off passed while off.
-- Everything is rolled back.
\set ON_ERROR_STOP on
begin;

create function pg_temp.act(p_sub uuid, p_role text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', case when p_role is null then '' else json_build_object('role', p_role)::text end, true);
  perform set_config('request.jwt.claim.role', coalesce(p_role, ''), true);
  perform set_config('request.jwt.claim.sub', coalesce(p_sub::text, ''), true);
end;
$$;

create function pg_temp.refusal(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'ok';
exception when others then
  return sqlerrm;
end;
$$;

create function pg_temp.ist(p text) returns timestamptz language sql immutable as $$
  select (p::timestamp) at time zone 'Asia/Kolkata';
$$;

do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_cat uuid := (select category_id from public.products where owner_store_id is null and is_active and category_id is not null limit 1);
  v_a uuid; v_b uuid;
  v_rava uuid; v_oil uuid;
  v_biz uuid; v_addr uuid; v_pa uuid; v_pb uuid;
  v_so uuid; v_pre uuid; v_sob uuid; v_preb uuid; v_today_so uuid;
  v_d date; v_t date := (now() at time zone 'Asia/Kolkata')::date;
  v_list jsonb;
  v_res jsonb; v_x jsonb; v_msg text;
  v_order public.orders%rowtype;
  v_normal uuid; v_o uuid;
  v_due bigint;
begin
  if v_admin is null or v_cat is null then
    raise exception 'test people or the catalogue missing (run after smoke.sql and the seeds)';
  end if;
  update public.sections set is_enabled = true, invite_only = false where channel = 'b2b';

  -- ============================================================ Setup: two shops that accept at once, a business, each shop's partner
  insert into public.stores (name, code, address, lat, lng, service_radius_m, kind, delivery_mode, order_mode, min_order_amount, delivery_fee, free_delivery_above, opens_at, closes_at, gstin)
  values ('Standing Shop A', 'STA1', 'Market', 23.5, 88.5, 10000, 'retailer', 'ration', 'auto', 10000, 0, 0, '00:00', '00:00', '29AAACR1234A1Z5') returning id into v_a;
  insert into public.stores (name, code, address, lat, lng, service_radius_m, kind, delivery_mode, order_mode, min_order_amount, delivery_fee, free_delivery_above, opens_at, closes_at, gstin)
  values ('Standing Shop B', 'STB1', 'Market', 23.5, 88.5, 10000, 'retailer', 'ration', 'auto', 10000, 0, 0, '00:00', '00:00', '29AAACR1234A1Z5') returning id into v_b;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, is_active, images, hsn_code, tax_rate)
  values (v_cat, 'ST Idli Rava', 'st-idli-rava', '25 kg', 130000, 115000, true, array['https://img.test/st-rava.jpg'], '1103', 5) returning id into v_rava;
  insert into public.products (category_id, name, slug, unit_label, mrp, price, is_active, images, hsn_code, tax_rate)
  values (v_cat, 'ST Sunflower Oil', 'st-oil', '15 L tin', 220000, 195000, true, array['https://img.test/st-oil.jpg'], '1512', 5) returning id into v_oil;
  insert into public.inventory (store_id, product_id, quantity, listed) values
    (v_a, v_rava, 100, true), (v_a, v_oil, 100, true), (v_b, v_rava, 100, true), (v_b, v_oil, 100, true);
  insert into auth.users (phone) values ('919999917301') returning id into v_biz;
  insert into auth.users (phone) values ('919999917302') returning id into v_pa;
  insert into auth.users (phone) values ('919999917303') returning id into v_pb;
  insert into public.store_members (store_id, user_id, role) values (v_a, v_pa, 'owner'), (v_b, v_pb, 'owner');
  insert into public.addresses (user_id, line1, city, state, pincode, lat, lng)
  values (v_biz, 'Shop 9, Main Road', 'Bengaluru', 'Karnataka', '560034', 23.5, 88.501) returning id into v_addr;
  perform pg_temp.act(v_biz, 'authenticated');
  perform public.save_business_details(jsonb_build_object('business_name', 'Hotel Saravana', 'gstin', '29ABCDE1234F1ZW', 'legal_name', 'Saravana Foods',
    'business_type', 'restaurant', 'billing_same', true, 'billing_state', '29', 'receiving_days', jsonb_build_array(1, 2, 3, 4, 5, 6, 7),
    'receiving_times', jsonb_build_array(jsonb_build_object('from', '06:00', 'to', '09:30'), jsonb_build_object('from', '10:00', 'to', '23:30'))));
  -- A Monday well ahead, open to changes; four standing orders: pay at delivery and prepaid, at each shop.
  v_d := core.b2b_open_from(now()) + 7;
  v_d := v_d + ((8 - extract(isodow from v_d)::int) % 7);
  v_list := jsonb_build_object('0', jsonb_build_array(jsonb_build_object('product_id', v_rava, 'quantity', 2), jsonb_build_object('product_id', v_oil, 'quantity', 1)));
  v_so := (public.b2b_standing_save(null, jsonb_build_object('store_id', v_a, 'address_id', v_addr, 'frequency', 'weekly', 'days', jsonb_build_array(1),
            'window_from', '07:00', 'window_to', '08:00', 'payment', 'cod', 'starts_on', v_d, 'lists', v_list))->>'id')::uuid;
  v_pre := (public.b2b_standing_save(null, jsonb_build_object('store_id', v_a, 'address_id', v_addr, 'frequency', 'weekly', 'days', jsonb_build_array(1),
            'window_from', '08:00', 'window_to', '09:00', 'payment', 'prepaid', 'starts_on', v_d, 'lists', v_list))->>'id')::uuid;
  v_sob := (public.b2b_standing_save(null, jsonb_build_object('store_id', v_b, 'address_id', v_addr, 'frequency', 'weekly', 'days', jsonb_build_array(1),
            'window_from', '07:00', 'window_to', '08:00', 'payment', 'cod', 'starts_on', v_d, 'lists', v_list))->>'id')::uuid;
  v_preb := (public.b2b_standing_save(null, jsonb_build_object('store_id', v_b, 'address_id', v_addr, 'frequency', 'weekly', 'days', jsonb_build_array(1),
            'window_from', '08:00', 'window_to', '09:00', 'payment', 'prepaid', 'starts_on', v_d, 'lists', v_list))->>'id')::uuid;
  if (public.b2b_standing_mine()->>'standing_on')::boolean is distinct from true then raise exception 'the business sees standing orders are on'; end if;
  perform pg_temp.act(null, null);

  -- ============================================================ 1. Seen ahead: the board (admins: every shop; a shop: its own)
  perform pg_temp.act(v_admin, 'authenticated');
  v_res := public.standing_orders_board(null, 56);
  if (select count(*) from jsonb_array_elements(v_res->'standing') s where (s->>'id')::uuid in (v_so, v_pre, v_sob, v_preb) and s->>'state' = 'running') <> 4 then
    raise exception 'the admin sees every standing order, running: %', v_res->'standing';
  end if;
  select x into v_x from jsonb_array_elements(v_res->'standing') x where (x->>'id')::uuid = v_so;
  if v_x->>'business_name' <> 'Hotel Saravana' or v_x->>'store_name' <> 'Standing Shop A' or (v_x->>'next_date')::date <> v_d
     or (v_x->>'next_amount')::bigint <> 2 * 115000 + 195000 or v_x ? 'phone' or v_x ? 'address_line' then
    raise exception 'a standing order on the board: the business, the shop, the next day and its estimate (no phone or address): %', v_x;
  end if;
  -- The coming days: 8 weeks, each an estimate at today's prices.
  if (select count(*) from jsonb_array_elements(v_res->'days') x where (x->>'standing_order_id')::uuid = v_so) < 6
     or exists (select 1 from jsonb_array_elements(v_res->'days') x where (x->>'date')::date > v_t + 56 or (x->>'date')::date < v_t) then
    raise exception 'the coming days, 8 weeks ahead: %', (select jsonb_agg(x->>'date') from jsonb_array_elements(v_res->'days') x where (x->>'standing_order_id')::uuid = v_so);
  end if;
  select x into v_x from jsonb_array_elements(v_res->'days') x where (x->>'standing_order_id')::uuid = v_so and (x->>'date')::date = v_d;
  if v_x->>'state' <> 'comes' or not (v_x->>'estimate')::boolean or (v_x->>'amount')::bigint <> 2 * 115000 + 195000 then
    raise exception 'a coming day: an estimate at today''s prices: %', v_x;
  end if;
  -- One shop: only its own.
  v_res := public.standing_orders_board(v_a, 56);
  if exists (select 1 from jsonb_array_elements(v_res->'standing') s where (s->>'store_id')::uuid <> v_a)
     or exists (select 1 from jsonb_array_elements(v_res->'days') s where (s->>'store_id')::uuid <> v_a) then
    raise exception 'one shop''s board shows that shop only';
  end if;
  perform pg_temp.act(v_pa, 'authenticated');
  v_res := public.standing_orders_board(v_a, 56);
  if (select count(*) from jsonb_array_elements(v_res->'standing')) <> 2 or exists (select 1 from jsonb_array_elements(v_res->'days') s where (s->>'store_id')::uuid <> v_a) then
    raise exception 'the shop sees its own standing orders: %', v_res->'standing';
  end if;
  if pg_temp.refusal(format('select public.standing_orders_board(%L, 56)', v_b)) <> 'FORBIDDEN' then raise exception 'another shop''s standing orders are closed'; end if;
  if pg_temp.refusal('select public.standing_orders_board(null, 56)') <> 'FORBIDDEN' then raise exception 'every shop is for admins'; end if;
  perform pg_temp.act(v_biz, 'authenticated');
  if pg_temp.refusal(format('select public.standing_orders_board(%L, 56)', v_a)) <> 'FORBIDDEN' then raise exception 'the board is not for businesses'; end if;
  perform pg_temp.act(null, null);

  -- ============================================================ 2. The evening estimate and the order made at the cut-off
  perform core.standing_messages(pg_temp.ist((v_d - 1)::text || ' 19:00'));
  if (select quoted_amount from public.standing_order_days where standing_order_id = v_so and on_date = v_d) <> 2 * 115000 + 195000 then
    raise exception 'the evening estimate';
  end if;
  update public.products set price = 116000 where id = v_rava;
  if (core.run_b2b_jobs(pg_temp.ist((v_d - 1)::text || ' 21:00'))->>'made')::int <> 4 then raise exception 'four orders made at the cut-off'; end if;
  select o.* into v_order from public.orders o join public.standing_order_days d on d.order_id = o.id where d.standing_order_id = v_so and d.on_date = v_d;
  if v_order.status <> 'placed' or v_order.payment_method <> 'cod' or v_order.standing_estimate <> 2 * 116000 + 195000 or v_order.standing_billed_at is not null
     or coalesce(v_order.standing_prepaid, false) then
    raise exception 'made at the cut-off, its total kept as the estimate: %', to_jsonb(v_order);
  end if;
  select o.* into v_order from public.orders o join public.standing_order_days d on d.order_id = o.id where d.standing_order_id = v_pre and d.on_date = v_d;
  if v_order.status <> 'placed' or v_order.payment_method <> 'cod' or not v_order.standing_prepaid
     or exists (select 1 from public.payments where order_id = v_order.id and public.is_gateway(provider)) then
    raise exception 'prepaid: to the shop at once, nothing to pay online before the bill: %', to_jsonb(v_order);
  end if;
  -- The delivery day's first job does not re-price: the estimate stays until the order leaves.
  update public.products set price = 121000 where id = v_rava;
  update public.products set price = 201000 where id = v_oil;
  perform core.run_b2b_jobs(pg_temp.ist(v_d::text || ' 00:05'));
  select o.* into v_order from public.orders o join public.standing_order_days d on d.order_id = o.id where d.standing_order_id = v_so and d.on_date = v_d;
  if v_order.subtotal <> 2 * 116000 + 195000 then raise exception 'no re-pricing on the delivery day''s first job: %', v_order.subtotal; end if;
  perform pg_temp.act(v_admin, 'authenticated');
  select x into v_x from jsonb_array_elements(public.standing_orders_board(v_a, 56)->'days') x where (x->>'standing_order_id')::uuid = v_so and (x->>'date')::date = v_d;
  perform pg_temp.act(null, null);
  if v_x->>'state' <> 'sent' or not (v_x->>'estimate')::boolean or (v_x->>'amount')::bigint <> v_order.total or (v_x->>'order_id')::uuid <> v_order.id then
    raise exception 'sent to the shop: still an estimate: %', v_x;
  end if;

  -- ============================================================ 3. The bill just before dispatch, at the price live then
  -- A normal B2B order placed now (at 121000 and 201000), then the prices change again: it stays billed as ordered.
  v_normal := (public.b2b_place_order(v_biz, v_a, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_rava, 'quantity', 2)), 'cod')->>'order_id')::uuid;
  update public.products set price = 125000 where id = v_rava;
  update public.inventory set price_override = 205000 where store_id = v_a and product_id = v_oil;
  perform public.advance_order(v_normal, 'accepted', v_admin, null);
  perform public.advance_order(v_normal, 'picked_up', v_admin, null);
  if (select subtotal from public.orders where id = v_normal) <> 2 * 121000 then raise exception 'a normal order stays billed when ordered'; end if;
  -- Packed (no bill yet), then it leaves: the bill at the shop's price now.
  perform public.advance_order(v_order.id, 'packing', v_admin, null);
  if (select standing_billed_at from public.orders where id = v_order.id) is not null then raise exception 'no bill before it leaves'; end if;
  perform public.advance_order(v_order.id, 'picked_up', v_admin, null);
  select * into v_order from public.orders where id = v_order.id;
  if v_order.subtotal <> 2 * 125000 + 205000 or v_order.standing_billed_at is null or v_order.standing_estimate <> 2 * 116000 + 195000
     or (select amount from public.payments where order_id = v_order.id and provider = 'cod' and status = 'created') <> v_order.total then
    raise exception 'the bill at the price as it leaves, the estimate kept: %', to_jsonb(v_order);
  end if;
  if exists (select 1 from public.order_items i where i.order_id = v_order.id and (i.taxable_value + i.tax_amount <> i.line_total)) then
    raise exception 'each line''s tax split follows the bill';
  end if;
  if (select billed_amount from public.standing_order_days where order_id = v_order.id) <> v_order.total
     or (select quoted_amount from public.standing_order_days where order_id = v_order.id) <> 2 * 115000 + 195000 then
    raise exception 'the day keeps the evening estimate and the bill';
  end if;
  -- Once: out for delivery does not bill again.
  update public.products set price = 130000 where id = v_rava;
  perform public.advance_order(v_order.id, 'out_for_delivery', v_admin, null);
  if (select subtotal from public.orders where id = v_order.id) <> v_order.subtotal then raise exception 'billed once'; end if;
  perform pg_temp.act(v_admin, 'authenticated');
  select x into v_x from jsonb_array_elements(public.standing_orders_board(v_a, 56)->'days') x where (x->>'standing_order_id')::uuid = v_so and (x->>'date')::date = v_d;
  perform pg_temp.act(v_biz, 'authenticated');
  if (select (x->>'billed')::boolean and (x->>'amount')::bigint = v_order.total from jsonb_array_elements(core.standing_json((select s from public.standing_orders s where s.id = v_so))->'dates') x
       where (x->>'date')::date = v_d) is distinct from true then
    raise exception 'the business sees the bill';
  end if;
  perform pg_temp.act(null, null);
  if v_x->>'state' <> 'billed' or (v_x->>'estimate')::boolean or (v_x->>'amount')::bigint <> v_order.total then
    raise exception 'billed: the bill, not an estimate: %', v_x;
  end if;
  update public.products set price = 125000 where id = v_rava;

  -- ============================================================ 4. Prepaid: paid online when billed, or at the door
  select o.* into v_order from public.orders o join public.standing_order_days d on d.order_id = o.id where d.standing_order_id = v_pre and d.on_date = v_d;
  perform public.advance_order(v_order.id, 'picked_up', v_admin, null);
  select * into v_order from public.orders where id = v_order.id;
  v_due := public.order_amount_due(v_order.id);
  if v_order.subtotal <> 2 * 125000 + 205000 or v_due <> v_order.total
     or (select amount from public.payments where order_id = v_order.id and public.is_gateway(provider) and status = 'created') <> v_due
     or (select amount from public.payments where order_id = v_order.id and provider = 'cod' and status = 'created') <> v_due then
    raise exception 'prepaid billed: online open for the bill, or at the door: %',
      (select jsonb_agg(jsonb_build_object('provider', provider, 'status', status, 'amount', amount)) from public.payments where order_id = v_order.id);
  end if;
  -- Paid online on its way (as the webhook records it): nothing left at the door, nothing refunded.
  perform public.attach_provider_order(v_order.id, 'order_st_prepaid', 'razorpay');
  if public.confirm_payment(v_order.id, 'order_st_prepaid', 'pay_st_prepaid', 'upi', null, v_due, 'razorpay') <> 'picked_up' then
    raise exception 'the order stays on its way';
  end if;
  if public.order_amount_due(v_order.id) <> 0 or (select payment_method from public.orders where id = v_order.id) <> 'upi'
     or exists (select 1 from public.payments where order_id = v_order.id and provider = 'cod')
     or exists (select 1 from public.refunds r join public.payments p on p.id = r.payment_id where p.order_id = v_order.id) then
    raise exception 'the bill paid online: nothing at the door, no refund: %',
      (select jsonb_agg(jsonb_build_object('provider', provider, 'status', status, 'amount', amount)) from public.payments where order_id = v_order.id);
  end if;
  perform public.advance_order(v_order.id, 'out_for_delivery', v_admin, null);
  perform public.advance_order(v_order.id, 'delivered', v_admin, null);
  if (select status from public.payments where order_id = v_order.id and provider_payment_id = 'pay_st_prepaid') <> 'captured' then raise exception 'the online payment stays'; end if;
  -- The other prepaid one is paid at the door: the online payment opened for its bill closes on delivery.
  select o.* into v_order from public.orders o join public.standing_order_days d on d.order_id = o.id where d.standing_order_id = v_preb and d.on_date = v_d;
  perform public.advance_order(v_order.id, 'picked_up', v_admin, null);
  perform public.advance_order(v_order.id, 'delivered', v_admin, null);
  if (select status from public.payments where order_id = v_order.id and provider = 'cod') <> 'captured'
     or exists (select 1 from public.payments where order_id = v_order.id and public.is_gateway(provider) and status = 'created') then
    raise exception 'paid at the door: the online payment closes';
  end if;

  -- ============================================================ 5. The switch: off pauses every standing order, on resumes them
  perform pg_temp.act(v_biz, 'authenticated');
  if pg_temp.refusal('select public.admin_set_standing_on(false)') <> 'FORBIDDEN' then raise exception 'the switch is for admins'; end if;
  perform pg_temp.act(v_admin, 'authenticated');
  if pg_temp.refusal('select public.admin_set_standing_on(null)') <> 'BAD_REQUEST' then raise exception 'on or off'; end if;
  -- A standing order that comes today, still to be made (its cut-off passed while it was off).
  insert into public.standing_orders (user_id, store_id, address_id, frequency, days, same_list, window_from, window_to, payment, starts_on)
  values (v_biz, v_b, v_addr, 'weekly', array[extract(isodow from v_t)::smallint], true, '23:00', '23:30', 'cod', v_t - 14) returning id into v_today_so;
  insert into public.standing_order_items (standing_order_id, day, product_id, quantity) values (v_today_so, 0, v_rava, 2);
  v_res := public.admin_set_standing_on(false);
  if (v_res->>'is_on')::boolean or v_res->>'changed_at' is null or (v_res->>'businesses')::int < 1 then raise exception 'off: %', v_res; end if;
  if not exists (select 1 from public.admin_settings_log where setting = 'standing_orders') then raise exception 'the change is logged as Standing orders'; end if;
  v_res := public.standing_orders_board(null, 56);
  if (v_res->>'standing_on')::boolean or exists (select 1 from jsonb_array_elements(v_res->'standing') s where (s->>'id')::uuid = v_so and s->>'state' <> 'off')
     or (select x->>'state' from jsonb_array_elements(v_res->'days') x where (x->>'standing_order_id')::uuid = v_so and (x->>'date')::date = v_d + 7) <> 'off' then
    raise exception 'off on the board: %', v_res->'standing';
  end if;
  perform pg_temp.act(v_biz, 'authenticated');
  if (public.b2b_standing_mine()->>'standing_on')::boolean then raise exception 'the business sees standing orders are off'; end if;
  v_msg := pg_temp.refusal(format('select public.b2b_standing_save(null, %L)', jsonb_build_object('store_id', v_a, 'address_id', v_addr, 'frequency', 'weekly',
    'days', jsonb_build_array(2), 'window_from', '07:00', 'window_to', '08:00', 'payment', 'cod', 'starts_on', v_d, 'lists', v_list)));
  if v_msg <> 'STANDING_OFF' then raise exception 'no new standing orders while off: %', v_msg; end if;
  perform pg_temp.act(null, null);
  if core.standing_messages(pg_temp.ist((v_d + 6)::text || ' 19:00')) <> 0 then raise exception 'no evening message while off'; end if;
  if (core.run_b2b_jobs(pg_temp.ist((v_d + 6)::text || ' 21:00'))->>'made')::int <> 0 then raise exception 'nothing made while off'; end if;
  if (core.run_b2b_jobs(now())->>'made')::int <> 0 or exists (select 1 from public.orders where standing_order_id = v_today_so) then
    raise exception 'today''s is not made while off';
  end if;
  -- On again: today's (its cut-off passed while off) is kept as not coming; the next ones come as usual.
  perform pg_temp.act(v_admin, 'authenticated');
  v_res := public.admin_set_standing_on(true);
  if not (v_res->>'is_on')::boolean then raise exception 'on: %', v_res; end if;
  perform pg_temp.act(null, null);
  if (select skipped from public.standing_order_days where standing_order_id = v_today_so and on_date = v_t) is distinct from true then
    raise exception 'a date whose cut-off passed while off is kept as not coming';
  end if;
  perform core.run_b2b_jobs(now());
  if exists (select 1 from public.orders where standing_order_id = v_today_so) then raise exception 'no order for it'; end if;
  if not core.standing_comes((select s from public.standing_orders s where s.id = v_today_so), v_t + 7)
     or exists (select 1 from public.standing_order_days where standing_order_id = v_today_so and on_date = v_t + 7) then
    raise exception 'next week comes as usual';
  end if;
  if core.standing_messages(pg_temp.ist((v_d + 6)::text || ' 19:00')) < 1 then raise exception 'the evening message again once on'; end if;
  if (core.run_b2b_jobs(pg_temp.ist((v_d + 6)::text || ' 21:00'))->>'made')::int < 4 then raise exception 'made again once on'; end if;
  perform pg_temp.act(v_biz, 'authenticated');
  if pg_temp.refusal(format('select public.b2b_standing_save(null, %L)', jsonb_build_object('store_id', v_a, 'address_id', v_addr, 'frequency', 'weekly',
    'days', jsonb_build_array(2), 'window_from', '07:00', 'window_to', '08:00', 'payment', 'cod', 'starts_on', v_d, 'lists', v_list))) <> 'ok' then
    raise exception 'new standing orders again once on';
  end if;
  perform pg_temp.act(null, null);

  -- ============================================================ 6. Who may call what
  foreach v_msg in array array['public.standing_orders_board(uuid, integer)', 'public.admin_standing_settings()', 'public.admin_set_standing_on(boolean)'] loop
    if has_function_privilege('anon', v_msg, 'execute') then raise exception '% is open without a login', v_msg; end if;
  end loop;
  foreach v_msg in array array['core.standing_bill(uuid)', 'core.standing_resume_dates(timestamptz)', 'core.standing_switch_notify(boolean, timestamptz)', 'core.standing_on()'] loop
    if has_function_privilege('authenticated', v_msg, 'execute') then raise exception '% is open to callers', v_msg; end if;
  end loop;
  raise notice 'standing: all checks passed';
end $$;
rollback;
