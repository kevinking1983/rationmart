-- Runs after the other tests. The loose list on the three active default lists without the products
-- on hold (migrations 0045 and 0047, run again here on the seeded catalogue), backups untouched,
-- and a new 10-minute store starting from that list.
\set ON_ERROR_STOP on
create temp table backup_before as
  select section, product_id, price_override, listed from public.default_list_items where slot = 'backup';
-- As on the server: the 10-minute active list is empty before the loose list is added to it.
delete from public.default_list_items where section = 'dark_store' and slot = 'active';
\ir ../migrations/0045_loose_default_lists.sql
\ir ../migrations/0047_hold_images.sql
do $$
declare
  v_hold text[] := array[
    'local-multigrain-atta-1kg',
    'roasted-rava-loose-1kg',
    'moth-beans-500g',
    'jowar-flour-loose-1kg',
    'local-millet-idli-dosa-mix-1kg',
    'ragi-flour-loose-1kg',
    'singhara-atta-500g',
    'organic-multigrain-atta-loose-1kg',
    'ragi-flakes-loose-1kg',
    'red-poha-loose-1kg',
    'soya-granules-loose-1kg',
    'white-peas-loose-1kg',
    'sabja-seeds-loose-250g',
    'sattu-loose-1kg',
    'sprouted-ragi-flour-loose-1kg',
    'local-ragi-dosa-batter-1kg',
    'caster-sugar-loose-1kg',
    'lemongrass-1-bunch',
    'amaranth-leaves-1-bunch',
    'matki-sprouts-200g',
    'multipurpose-washing-bar-unbranded-1pc',
    'bottle-brush-unbranded-1pc',
    'floral-fabric-softener-unbranded-1l',
    'light-scent-fabric-softener-unbranded-1l',
    'baby-garment-wash-unbranded-500ml',
    'delicate-wash-liquid-unbranded-500ml',
    'front-load-liquid-detergent-unbranded-1l',
    'top-load-liquid-detergent-unbranded-1l',
    'wool-wash-liquid-unbranded-500ml',
    'local-jowar-puffs-100g',
    'local-ragi-chips-250g',
    'roasted-seed-mix-loose-250g'
  ];
  v_section text;
  v_store uuid := (select id from public.stores where code = 'RC01');
  v_new uuid;
begin
  foreach v_section in array array['dark_store', 'godown', 'retailer'] loop
    if (select count(*) from public.default_list_items where section = v_section and slot = 'active') <> 409 then
      raise exception '% active list has % products, expected 409', v_section,
        (select count(*) from public.default_list_items where section = v_section and slot = 'active');
    end if;
  end loop;
  if exists (select 1 from public.default_list_items d join public.products p on p.id = d.product_id
              where d.slot = 'active' and p.slug = any (v_hold)) then
    raise exception 'a product on hold is on an active list';
  end if;
  if exists (select product_id from public.default_list_items where section = 'dark_store' and slot = 'active'
             except select product_id from public.default_list_items where section = 'godown' and slot = 'active') then
    raise exception '10-minute active list differs from the 2-day one';
  end if;
  if exists (select * from backup_before except select section, product_id, price_override, listed from public.default_list_items where slot = 'backup')
     or exists (select section, product_id, price_override, listed from public.default_list_items where slot = 'backup' except select * from backup_before) then
    raise exception 'backup lists changed';
  end if;

  insert into public.stores (name, code, address, kind, lat, lng, location)
  select 'Hold list test', 'HLT01', address, 'dark_store', lat, lng, location from public.stores where id = v_store
  returning id into v_new;
  if (select count(*) from public.inventory where store_id = v_new) <> 409 then
    raise exception 'new 10-minute store has % products, expected the 409 on the list', (select count(*) from public.inventory where store_id = v_new);
  end if;
  if exists (select 1 from public.inventory i join public.products p on p.id = i.product_id where i.store_id = v_new and p.slug = any (v_hold)) then
    raise exception 'new 10-minute store got a product on hold';
  end if;
  raise notice 'hold list OK';
end $$;
