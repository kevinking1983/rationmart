-- Runs after the other tests. Product links, customers' substitution choices, staff substitutions
-- within those limits, and the customer's own view of what RATION remembers.
\set ON_ERROR_STOP on
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_store uuid := (select id from public.stores where code = 'RC01');
  v_addr uuid := (select id from public.addresses where user_id = (select id from public.profiles where phone = '919999900001') order by created_at limit 1);
  v_milk uuid := (select id from public.products where slug = 'toned-milk');
  v_alt uuid := (select id from public.products where slug = 'amul-toned-milk-500ml');
  v_order uuid;
  v_line uuid;
  v_res jsonb;
  v_mem jsonb;
  v_milk_price bigint;
begin
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  -- Link the two toned milks as equivalents (both ways); the candidates list finds it
  if not exists (select 1 from public.admin_link_candidates(v_milk) c where c.product_id = v_alt) then raise exception 'candidate not suggested'; end if;
  perform public.admin_link_products(v_milk, v_alt, 'equivalent');
  if (select count(*) from public.product_links where kind = 'equivalent' and ((product_id = v_milk and related_id = v_alt) or (product_id = v_alt and related_id = v_milk))) <> 2 then
    raise exception 'equivalents should link both ways';
  end if;
  -- the alternative in stock at the same price as our milk
  v_milk_price := (select coalesce(i.price_override, p.price) from public.products p left join public.inventory i on i.product_id = p.id and i.store_id = v_store where p.id = v_milk);
  perform public.staff_record_stock(v_store, v_alt, 'intake', 20, 'test');
  update public.inventory set price_override = v_milk_price, listed = true where store_id = v_store and product_id = v_alt;

  -- The customer's choice: replace with a similar item, up to 10 % more
  insert into public.customer_preferences (user_id, substitution_mode, max_price_increase_pct) values (v_user, 'replace_similar', 10)
  on conflict (user_id) do update set substitution_mode = 'replace_similar', max_price_increase_pct = 10, same_brand_only = false;
  v_order := (public.admin_create_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_milk, 'quantity', 2)), 'cod')->>'order_id')::uuid;
  if (select substitution_pref->>'mode' from public.orders where id = v_order) <> 'replace_similar' then raise exception 'choice not kept on the order'; end if;
  v_line := (select id from public.order_items where order_id = v_order);
  if not (select allowed from public.substitution_options(v_line) o where o.product_id = v_alt) then raise exception 'the equivalent should be allowed'; end if;

  v_res := public.staff_substitute_item(v_line, v_alt);
  if (select quantity::text || '/' || change from public.order_items where id = v_line) <> '0/removed'
     or (select quantity from public.order_items where order_id = v_order and substitute_for = v_line and product_id = v_alt) <> 2
     or (select subtotal from public.orders where id = v_order) <> v_milk_price * 2 then
    raise exception 'substitution not made: %', v_res;
  end if;
  if not exists (select 1 from public.substitution_events where order_id = v_order and substitute_product_id = v_alt and mode = 'replace_similar') then raise exception 'substitution not logged'; end if;
  begin
    perform public.staff_substitute_item(v_line, v_alt);
    raise exception 'expected INVALID_TRANSITION';
  exception when others then
    if sqlerrm <> 'INVALID_TRANSITION' then raise; end if;
  end;

  -- "Call me": not without the customer's agreement; "never replace": not allowed at all
  update public.customer_preferences set substitution_mode = 'call_me' where user_id = v_user;
  v_order := (public.admin_create_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_milk, 'quantity', 1)), 'cod')->>'order_id')::uuid;
  v_line := (select id from public.order_items where order_id = v_order);
  begin
    perform public.staff_substitute_item(v_line, v_alt);
    raise exception 'expected CUSTOMER_CHOICE';
  exception when others then
    if sqlerrm not like 'CUSTOMER_CHOICE:%' then raise; end if;
  end;
  perform public.staff_substitute_item(v_line, v_alt, true);
  if not exists (select 1 from public.substitution_events where order_id = v_order and agreed_by_call) then raise exception 'agreed substitution not logged'; end if;
  insert into public.customer_product_prefs (user_id, product_id) values (v_user, v_milk);
  update public.customer_preferences set substitution_mode = 'replace_similar' where user_id = v_user;
  v_order := (public.admin_create_order(v_user, v_store, v_addr, jsonb_build_array(jsonb_build_object('product_id', v_milk, 'quantity', 1)), 'cod')->>'order_id')::uuid;
  if (select allowed from public.substitution_options((select id from public.order_items where order_id = v_order)) o where o.product_id = v_alt) then
    raise exception 'never-replace should block substitution';
  end if;

  -- What RATION remembers: the customer sees and deletes it
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  v_mem := public.customer_memory();
  if v_mem->'preferences'->>'substitution_mode' <> 'replace_similar' or jsonb_array_length(v_mem->'never_substitute') <> 1 or (v_mem->'history'->>'searches')::int < 1 then
    raise exception 'memory view wrong: %', v_mem;
  end if;
  if public.customer_clear_shopping_history() < 1 then raise exception 'history not cleared'; end if;
  if exists (select 1 from public.analytics_events where user_id = v_user) then raise exception 'history left behind'; end if;
  perform public.customer_forget_preferences();
  if exists (select 1 from public.customer_preferences where user_id = v_user) or exists (select 1 from public.customer_product_prefs where user_id = v_user) then
    raise exception 'preferences not forgotten';
  end if;
  begin
    perform public.staff_substitute_item(v_line, v_alt);
    raise exception 'expected FORBIDDEN';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', '', true);
  raise notice 'substitutions OK';
end $$;
