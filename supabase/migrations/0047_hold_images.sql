-- Products on hold: the 32 loose-list products with no photo good enough yet (listed in
-- supabase/catalog/photo-wanted.txt and the owner's "Hold images" document) come off every active
-- default list. They stay in the catalogue, and stores that already list them keep them.
-- The 10-minute section's active list gets the same loose list as the 2-day and B2B sections.
-- The backup lists are not touched. A fresh database (lists not filled yet) is left alone.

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
begin
  if not exists (select 1 from public.default_list_items where section = 'godown' and slot = 'active') then
    return;
  end if;

  delete from public.default_list_items d
   using public.products p
   where p.id = d.product_id and d.slot = 'active' and p.slug = any (v_hold);

  insert into public.default_list_items (section, slot, product_id, price_override, listed)
  select 'dark_store', 'active', product_id, price_override, listed
    from public.default_list_items
   where section = 'godown' and slot = 'active'
  on conflict do nothing;

  update public.default_lists
     set note = case when section = 'dark_store'
                     then 'Loose / unbranded list (same as 2-day and B2B), without the products on hold'
                     else 'Loose / unbranded list from the owner''s document, without the products on hold' end,
         updated_at = now(), updated_by = null
   where slot = 'active';
end $$;
