-- Runs after the other tests. Explore from the default list (0098): without a location, visitors
-- read the ACTIVE default list of 10-minute (dark stores) or 2-day (godowns) through the
-- default_list_* functions: only offered products, at the list price (RATION's price without one,
-- or when the list price is above the MRP), never a backup list, never stock, never the B2B list;
-- categories, pages, search, similar items and prices all agree with the list.
-- Everything here is rolled back.
\set ON_ERROR_STOP on
begin;
do $$
declare
  v_dal uuid := (select id from public.products where slug = 'toor-dal');
  v_milk uuid := (select id from public.products where slug = 'toned-milk');
  v_bread uuid := (select id from public.products where slug = 'brown-bread');
  v_backup uuid := (select id from public.products where owner_store_id is null and is_active and not is_basin
                      and slug not in ('toor-dal', 'toned-milk', 'brown-bread') order by slug limit 1);
  v_stopped uuid := (select id from public.products where owner_store_id is null and is_active and not is_basin
                       and slug not in ('toor-dal', 'toned-milk', 'brown-bread') order by slug offset 1 limit 1);
  v_r jsonb;
  v_ids uuid[];
  v_n integer;
  v_fn text;
begin
  if v_dal is null or v_milk is null or v_bread is null or v_backup is null or v_stopped is null then
    raise exception 'test products missing (run after the seeds)';
  end if;

  -- The lists: 10-minute has dal (list price 15000), milk (a list price above its MRP: RATION's
  -- price applies), bread and a stopped product; 2-day has bread only; the backup has another.
  delete from public.default_list_items where section in ('dark_store', 'godown');
  insert into public.default_list_items (section, slot, product_id, price_override, listed) values
    ('dark_store', 'active', v_dal, 15000, true),
    ('dark_store', 'active', v_milk, null, true),
    ('dark_store', 'active', v_bread, null, true),
    ('dark_store', 'active', v_stopped, null, false),
    ('dark_store', 'backup', v_backup, null, true),
    ('godown', 'active', v_bread, 4000, true);
  -- (the admin screen refuses a list price above the MRP; the MRP may drop later)
  update public.default_list_items set price_override = (select mrp + 100 from public.products where id = v_milk)
   where section = 'dark_store' and slot = 'active' and product_id = v_milk;

  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('request.jwt.claim.sub', '', true);
  set local role anon;

  -- Prices: the list's, RATION's when the list has none or it is above the MRP; nothing off the
  -- list, stopped, or only on the backup list.
  select array_agg(product_id order by product_id) into v_ids
    from public.default_list_prices('dark_store', array[v_dal, v_milk, v_bread, v_stopped, v_backup]);
  if v_ids is distinct from (select array_agg(x order by x) from unnest(array[v_dal, v_milk, v_bread]) x) then
    raise exception 'list prices for the wrong products: %', v_ids;
  end if;
  if (select price from public.default_list_prices('dark_store', array[v_dal])) <> 15000 then raise exception 'list price not used'; end if;
  if (select price from public.default_list_prices('dark_store', array[v_milk])) <> (select price from public.products where id = v_milk) then
    raise exception 'a list price above the MRP must fall back to RATION''s price';
  end if;
  if (select price from public.default_list_prices('dark_store', array[v_bread])) <> (select price from public.products where id = v_bread) then
    raise exception 'no list price: RATION''s price';
  end if;
  if (select price from public.default_list_prices('godown', array[v_bread])) <> 4000 then raise exception '2-day reads its own list'; end if;
  if exists (select 1 from public.default_list_prices('godown', array[v_dal, v_milk])) then raise exception '2-day shows the 10-minute list'; end if;

  -- Browsing: the whole list, then one shelf; price order.
  v_r := public.default_list_browse('dark_store', null, 'shelf', null, null, 0, 40);
  if (v_r->>'total')::int <> 3 then raise exception 'whole list: %', v_r; end if;
  v_r := public.default_list_browse('dark_store', null, 'price_asc', null, null, 0, 40);
  if v_r->>'ids' <> jsonb_build_array(v_milk, v_bread, v_dal)::text then raise exception 'price low to high: %', v_r->'ids'; end if;
  v_r := public.default_list_browse('dark_store', array[(select category_id from public.products where id = v_dal)], 'shelf', null, null, 0, 40);
  if not (v_r->'ids') @> jsonb_build_array(v_dal) or (v_r->'ids') @> jsonb_build_array(v_bread) then raise exception 'one shelf: %', v_r; end if;
  if (public.default_list_browse('godown', null, 'popular', null, null, 0, 40)->>'total')::int <> 1 then raise exception '2-day browse'; end if;
  begin
    perform public.default_list_browse('dark_store', null, 'random', null, null, 0, 40);
    raise exception 'an unknown sort accepted';
  exception when others then
    if sqlerrm <> 'BAD_REQUEST' then raise; end if;
  end;

  -- Categories: the shelves of the list's products (and their parents), nothing only the backup has.
  select count(*) into v_n from public.default_list_categories('dark_store') c
   where c.id in (select category_id from public.products where id in (v_dal, v_milk, v_bread));
  if v_n <> 3 then raise exception 'the list''s shelves: %', v_n; end if;
  if exists (select 1 from public.default_list_categories('godown') c where c.id = (select category_id from public.products where id = v_dal)) then
    raise exception '2-day shows a shelf it has nothing on';
  end if;
  if exists (select 1 from public.default_list_categories('dark_store') c where c.id = (select category_id from public.products where id = v_backup)
             and c.id not in (select category_id from public.products where id in (v_dal, v_milk, v_bread))) then
    raise exception 'a backup-only shelf shown';
  end if;

  -- Search and similar items read the list too.
  if not exists (select 1 from public.default_list_search('dark_store', 'toor dal', 10) s where s.id = v_dal and s.price = 15000) then
    raise exception 'search misses the list''s dal';
  end if;
  if exists (select 1 from public.default_list_search('godown', 'toor dal', 10) s where s.id = v_dal) then raise exception '2-day search found dal'; end if;
  if exists (select 1 from public.default_list_search('dark_store', (select name from public.products where id = v_backup), 10) s where s.id = v_backup) then
    raise exception 'search found a backup-only product';
  end if;
  if exists (select 1 from public.default_list_similar('dark_store', v_dal, 12) x where x not in (v_milk, v_bread)) then
    raise exception 'similar items off the list';
  end if;

  -- B2B never: the retailer list (and anything else) is refused by every function.
  foreach v_fn in array array[
    'select public.default_list_categories(''retailer'')',
    'select public.default_list_browse(''retailer'')',
    'select public.default_list_search(''retailer'', ''dal'')',
    'select public.default_list_similar(''retailer'', null)',
    'select public.default_list_prices(''retailer'', null)',
    'select public.default_list_prices(null, null)'] loop
    begin
      execute v_fn;
      raise exception 'not refused: %', v_fn;
    exception when others then
      if sqlerrm <> 'BAD_REQUEST' then raise; end if;
    end;
  end loop;

  -- The lists themselves stay admins-only (the backup above all).
  if exists (select 1 from public.default_list_items) then raise exception 'a visitor read the list rows'; end if;
  begin
    perform public.active_default_list('dark_store');
    raise exception 'a visitor called active_default_list';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.default_list_offer('dark_store');
    raise exception 'a visitor called default_list_offer';
  exception when insufficient_privilege then null;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true);
end $$;
rollback;
