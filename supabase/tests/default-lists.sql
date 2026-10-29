-- Runs after the other tests. Default lists: the six lists, copying from listings, editing, new
-- locations starting from the active list, and a location adding what it is missing.
\set ON_ERROR_STOP on
do $$
declare
  v_admin uuid := (select id from public.profiles where phone = '919999900099');
  v_user uuid := (select id from public.profiles where phone = '919999900001');
  v_store uuid := (select id from public.stores where code = 'RC01');
  v_shop uuid := (select id from public.stores where code = 'RT01');
  v_dal uuid := (select id from public.products where slug = 'toor-dal');
  v_milk uuid := (select id from public.products where slug = 'toned-milk');
  v_new uuid;
  v jsonb;
  n integer;
begin
  if (select count(*) from public.default_lists) <> 6 then raise exception 'expected six default lists'; end if;

  -- Only admins
  perform set_config('request.jwt.claim.sub', v_user::text, true);
  begin
    perform public.admin_default_lists();
    raise exception 'a customer read the default lists';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  begin
    perform public.partner_fill_default_list(v_store);
    raise exception 'a customer filled a dark store';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub', v_admin::text, true);

  -- Copy the dark stores' current listings: every catalogue product they have; RC01's own price
  -- on dal is kept only when every dark store agrees.
  update public.inventory set price_override = 1000 where product_id = v_dal and store_id in (select id from public.stores where kind = 'dark_store');
  update public.inventory set listed = false where product_id = v_milk and store_id in (select id from public.stores where kind = 'dark_store');
  n := public.admin_replace_default_list('dark_store', 'backup', 'locations');
  if n <> (select count(distinct i.product_id) from public.inventory i join public.stores s on s.id = i.store_id and s.kind = 'dark_store'
            join public.products p on p.id = i.product_id and p.owner_store_id is null) then
    raise exception 'locations copy has % products', n;
  end if;
  if (select price_override from public.default_list_items where section = 'dark_store' and slot = 'backup' and product_id = v_dal) is distinct from 1000 then
    raise exception 'agreed price not kept';
  end if;
  if (select listed from public.default_list_items where section = 'dark_store' and slot = 'backup' and product_id = v_milk) then
    raise exception 'milk should not be offered on the list';
  end if;
  update public.inventory set price_override = 1100 where product_id = v_dal and store_id = v_store;
  perform public.admin_replace_default_list('dark_store', 'backup', 'locations');
  if (select price_override from public.default_list_items where section = 'dark_store' and slot = 'backup' and product_id = v_dal) is not null then
    raise exception 'prices that differ should fall back to RATION''s price';
  end if;
  update public.inventory set price_override = null, listed = true where product_id in (v_dal, v_milk) and store_id in (select id from public.stores where kind = 'dark_store');

  -- Lists to lists, one location, edits
  if public.admin_replace_default_list('dark_store', 'active', 'list', null, 'dark_store', 'backup')
     <> (select count(*) from public.default_list_items where section = 'dark_store' and slot = 'backup') then
    raise exception 'list copy wrong';
  end if;
  begin
    perform public.admin_replace_default_list('dark_store', 'active', 'list', null, 'dark_store', 'active');
    raise exception 'copied a list onto itself';
  exception when others then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;
  perform public.admin_replace_default_list('godown', 'active', 'location', (select id from public.stores where code = 'GD01'));
  perform public.admin_replace_default_list('retailer', 'active', 'empty');
  perform public.admin_replace_default_list('dark_store', 'active', 'empty');
  v := public.admin_update_default_list('dark_store', 'active', array[v_dal, v_milk], 'add');
  if (v->>'changed')::int <> 2 then raise exception 'add wrong: %', v; end if;
  v := public.admin_update_default_list('dark_store', 'active', array[v_dal], 'price', (select mrp + 1 from public.products where id = v_dal));
  if (v->>'changed')::int <> 0 then raise exception 'price above MRP accepted'; end if;
  perform public.admin_update_default_list('dark_store', 'active', array[v_dal], 'price', 900);
  perform public.admin_update_default_list('dark_store', 'active', array[v_milk], 'stop');
  v := public.admin_default_lists();
  if (select (x->>'products')::int from jsonb_array_elements(v) x where x->>'section' = 'dark_store' and x->>'slot' = 'active') <> 2
     or (select (x->>'offered')::int from jsonb_array_elements(v) x where x->>'section' = 'dark_store' and x->>'slot' = 'active') <> 1 then
    raise exception 'list summary wrong: %', v;
  end if;

  -- A new dark store starts from the active list; a new shop from the whole catalogue (its list is empty).
  insert into public.stores (name, code, address, kind, lat, lng, location)
  select 'Default list test', 'DLT01', address, 'dark_store', lat, lng, location from public.stores where id = v_store
  returning id into v_new;
  if (select count(*) from public.inventory where store_id = v_new) <> 2 then raise exception 'new dark store did not start from the list'; end if;
  if (select price_override from public.inventory where store_id = v_new and product_id = v_dal) is distinct from 900
     or (select listed from public.inventory where store_id = v_new and product_id = v_milk) then
    raise exception 'list price or offered state not copied';
  end if;

  -- Adding what is missing keeps what the location changed.
  update public.inventory set price_override = 950 where store_id = v_new and product_id = v_dal;
  delete from public.inventory where store_id = v_new and product_id = v_milk;
  if (public.location_default_list(v_new)->>'missing')::int <> 1 then raise exception 'missing count wrong'; end if;
  if public.partner_fill_default_list(v_new) <> 1 then raise exception 'fill did not add milk'; end if;
  if (select price_override from public.inventory where store_id = v_new and product_id = v_dal) <> 950 then raise exception 'fill changed the location''s price'; end if;

  update public.stores set kind = 'retailer' where id = v_new;
  if (select count(*) from public.inventory where store_id = v_new) <= 2 then raise exception 'a shop with an empty list should get the catalogue'; end if;
  if public.partner_fill_default_list(v_shop) <> 0 then raise exception 'empty list should add nothing'; end if;
  delete from public.stores where id = v_new;
  raise notice 'default lists OK';
end $$;
