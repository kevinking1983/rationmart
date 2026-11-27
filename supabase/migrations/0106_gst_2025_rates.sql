-- 0106: the GST rates since 22 Sep 2025 (catalogdata build, 26 Nov 2026).
--
-- Since 22 Sep 2025 GST has four rates for goods: 0%, 5%, 18% and 40%. 12% and 28% are gone.
--
-- 1. The catalogue (supabase/catalog/products) moved onto them: 500 products change rate, by slug,
--    only where the product still has the catalogue's old rate (a rate someone set by hand is left
--    alone). Every rate is from memory and marked so on the sheet for the CA (docs/gst-rates-sheet.md).
-- 2. Electral ORS: one product with two sizes (0072), "1 sachet" and "Pack of 10", each with its own
--    MRP. The box of 10 had the price of one sachet (Rs 24). Sample prices from memory; real prices
--    at launch. Sizes > Find groups makes them one product, as for every product with sizes.
-- 3. Anything still at 12% or 28% (a shop's own item, a product made outside the catalogue) moves by
--    the owner's rule of 26 Nov 2026: 12% to 5%, 28% to 40%.
-- 4. products.tax_rate takes only 0, 5, 18 or 40 from now on (check products_tax_rate_gst), so 12%
--    and 28% can never come back. The functions that checked the old list take the new one:
--    partner_add_item (from 0029), partner_update_item (from 0022) and admin_add_product (from 0103,
--    a store's own new product): 40% was refused there.
-- Old orders keep the rate they were billed at (order_items.gst_rate is not touched).

-- ---------------------------------------------------------------------------------------------
-- 1. The catalogue's new rates
-- ---------------------------------------------------------------------------------------------
update public.products p
   set tax_rate = v.new_rate, updated_at = now()
  from (values
    ('weikfield-corn-flour-500g', 12, 5),
    ('brown-and-polson-corn-flour-200g', 12, 5),
    ('manna-multimillet-mix-500g', 12, 5),
    ('tata-soulfull-multimillet-mix-500g', 12, 5),
    ('manna-ragi-drink-mix-200g', 18, 5),
    ('slurrp-farm-ragi-drink-mix-200g', 18, 5),
    ('britannia-good-day-butter-cookies-200g', 18, 5),
    ('unibic-butter-cookies-150g', 18, 5),
    ('parle-hide-seek-chocolate-cookies-200g', 18, 5),
    ('britannia-chocolate-cookies-200g', 18, 5),
    ('britannia-nutrichoice-oat-cookies-150g', 18, 5),
    ('tata-soulfull-millet-cookies-150g', 18, 5),
    ('britannia-treat-cream-biscuits-150g', 18, 5),
    ('parle-sandwich-cream-biscuits-150g', 18, 5),
    ('britannia-bourbon-cream-biscuits-150g', 18, 5),
    ('sunfeast-dark-fantasy-filled-biscuits-75g', 18, 5),
    ('britannia-nutrichoice-digestive-biscuits-250g', 18, 5),
    ('mcvities-digestive-biscuits-250g', 18, 5),
    ('tata-soulfull-millet-biscuits-150g', 18, 5),
    ('britannia-multigrain-biscuits-200g', 18, 5),
    ('britannia-50-50-salted-crackers-150g', 18, 5),
    ('parle-krackjack-crackers-200g', 18, 5),
    ('britannia-50-50-sweet-salty-biscuits-120g', 18, 5),
    ('parle-sweet-salty-biscuits-150g', 18, 5),
    ('parle-g-glucose-biscuits-800g', 18, 5),
    ('britannia-tiger-glucose-biscuits-500g', 18, 5),
    ('britannia-marie-gold-biscuits-250g', 18, 5),
    ('parle-marie-biscuits-250g', 18, 5),
    ('nestle-munch-wafer-biscuits-pack-of-5', 18, 5),
    ('kitkat-wafer-biscuits-pack-of-4', 18, 5),
    ('britannia-fruit-cake-250g', 18, 5),
    ('monginis-chocolate-cake-200g', 18, 5),
    ('britannia-swiss-roll-150g', 18, 5),
    ('monginis-swiss-roll-200g', 18, 5),
    ('monginis-chocolate-muffins-pack-of-4', 18, 5),
    ('britannia-chocolate-muffins-pack-of-6', 18, 5),
    ('weikfield-baking-powder-100g', 18, 5),
    ('blue-bird-baking-powder-100g', 18, 5),
    ('weikfield-cocoa-powder-50g', 18, 5),
    ('hersheys-cocoa-powder-225g', 18, 5),
    ('urban-platter-sprinkles-100g', 18, 5),
    ('weikfield-icing-sugar-100g', 18, 5),
    ('pillsbury-cake-mix-285g', 18, 5),
    ('betty-crocker-brownie-mix-500g', 18, 5),
    ('theobroma-croissant-pack-of-2', 18, 5),
    ('unibic-choco-chip-cookies-150g', 18, 5),
    ('theobroma-chocolate-chip-cookies-250g', 18, 5),
    ('britannia-assorted-biscuits-gift-pack-400g', 18, 5),
    ('parle-assorted-biscuits-gift-pack-400g', 18, 5),
    ('unibic-cookie-hamper-500g', 18, 5),
    ('theobroma-cookie-hamper-500g', 18, 5),
    ('lux-soap-4x100g', 18, 5),
    ('lifebuoy-soap-4x100g', 18, 5),
    ('dove-beauty-bar-3x100g', 18, 5),
    ('pears-soap-3x125g', 18, 5),
    ('medimix-soap-3x125g', 18, 5),
    ('mysore-sandal-soap-3x125g', 18, 5),
    ('dettol-soap-3x125g', 18, 5),
    ('savlon-soap-3x125g', 18, 5),
    ('colgate-toothpaste-200g', 18, 5),
    ('pepsodent-toothpaste-150g', 18, 5),
    ('oral-b-toothbrush-pack-of-3', 18, 5),
    ('colgate-toothbrush-pack-of-4', 18, 5),
    ('oral-b-dental-floss-50m', 18, 5),
    ('colgate-dental-floss-25m', 18, 5),
    ('ponds-talcum-powder-200g', 18, 5),
    ('cinthol-talcum-powder-100g', 18, 5),
    ('bombay-dyeing-bath-towel-1pc', 18, 5),
    ('trident-bath-towel-1pc', 18, 5),
    ('lakme-compact-powder-9g', 18, 5),
    ('maybelline-compact-powder-8g', 18, 5),
    ('shilpa-bindi-10sheets', 18, 0),
    ('glass-bangles-1dozen', 18, 0),
    ('plastic-bangles-1dozen', 18, 0),
    ('yummiez-chicken-nuggets-400g', 12, 5),
    ('itc-master-chef-chicken-nuggets-400g', 12, 5),
    ('licious-chicken-seekh-kebab-250g', 12, 5),
    ('itc-master-chef-chicken-seekh-kebab-300g', 12, 5),
    ('itc-master-chef-fish-fingers-300g', 12, 5),
    ('sumeru-fish-fingers-300g', 12, 5),
    ('prasuma-chicken-sausages-250g', 12, 5),
    ('meatzza-chicken-sausages-250g', 12, 5),
    ('prasuma-chicken-salami-200g', 12, 5),
    ('meatzza-chicken-salami-200g', 12, 5),
    ('prasuma-ham-200g', 12, 5),
    ('meatzza-ham-200g', 12, 5),
    ('lays-salted-potato-chips-52g', 12, 5),
    ('bingo-salted-potato-chips-52g', 12, 5),
    ('haldirams-banana-chips-200g', 12, 5),
    ('a1-chips-banana-chips-200g', 12, 5),
    ('kurkure-masala-corn-snack-90g', 12, 5),
    ('bingo-masala-corn-snack-90g', 12, 5),
    ('haldirams-aloo-bhujia-400g', 12, 5),
    ('bikaji-bikaneri-bhujia-400g', 12, 5),
    ('haldirams-navratan-mixture-400g', 12, 5),
    ('bikaji-navratan-mixture-400g', 12, 5),
    ('haldirams-ratlami-sev-200g', 12, 5),
    ('bikaji-ratlami-sev-200g', 12, 5),
    ('haldirams-moong-dal-200g', 12, 5),
    ('bikaji-moong-dal-200g', 12, 5),
    ('mtr-murukku-200g', 12, 5),
    ('a1-chips-murukku-200g', 12, 5),
    ('doritos-cheese-tortilla-chips-80g', 12, 5),
    ('cornitos-salted-tortilla-chips-150g', 12, 5),
    ('cornitos-nacho-chips-with-salsa-dip-pack-of-2', 12, 5),
    ('doritos-nacho-chips-with-cheese-dip-pack-of-2', 12, 5),
    ('farmley-roasted-makhana-80g', 12, 5),
    ('happilo-roasted-makhana-75g', 12, 5),
    ('ritebite-max-protein-chips-60g', 12, 5),
    ('tata-soulfull-millet-puffs-60g', 12, 5),
    ('farmley-trail-mix-200g', 12, 5),
    ('yoga-bar-trail-mix-150g', 12, 5),
    ('4700bc-caramel-popcorn-60g', 18, 5),
    ('act-ii-salted-ready-to-eat-popcorn-60g', 18, 5),
    ('act-ii-butter-microwave-popcorn-90g', 18, 5),
    ('4700bc-butter-microwave-popcorn-85g', 18, 5),
    ('pringles-potato-crisps-107g', 12, 5),
    ('cornitos-kettle-cooked-potato-chips-125g', 12, 5),
    ('happilo-chilli-roasted-nuts-150g', 12, 5),
    ('farmley-chilli-roasted-nuts-150g', 12, 5),
    ('haldirams-namkeen-gift-pack-1kg', 12, 5),
    ('bikaji-namkeen-gift-pack-1kg', 12, 5),
    ('farmley-snack-combo-pack-of-3', 12, 5),
    ('happilo-snack-combo-pack-of-3', 12, 5),
    ('local-plain-khakhra-250g', 5, 0),
    ('amul-uht-milk-1l', 5, 0),
    ('mother-dairy-uht-milk-1l', 5, 0),
    ('yakult-probiotic-drink-5x65ml', 12, 5),
    ('epigamia-probiotic-yogurt-90g', 12, 5),
    ('amul-cheese-cubes-200g', 12, 5),
    ('britannia-cheese-slices-200g', 12, 5),
    ('amul-mozzarella-cheese-200g', 12, 5),
    ('milky-mist-mozzarella-cheese-200g', 12, 5),
    ('amul-butter-100g', 12, 5),
    ('britannia-butter-100g', 12, 5),
    ('nutralite-table-spread-200g', 12, 5),
    ('amul-lite-spread-100g', 12, 5),
    ('amul-paneer-200g', 5, 0),
    ('milky-mist-paneer-200g', 5, 0),
    ('sofit-soy-milk-1l', 12, 5),
    ('silk-soy-milk-1l', 12, 5),
    ('epigamia-almond-milk-1l', 12, 5),
    ('raw-pressery-almond-milk-1l', 12, 5),
    ('oatly-oat-drink-1l', 12, 5),
    ('alt-co-oat-milk-1l', 12, 5),
    ('amul-milkshake-180ml', 12, 5),
    ('cavins-chocolate-milkshake-180ml', 12, 5),
    ('richs-whipping-topping-1l', 18, 5),
    ('tropolite-whipping-topping-1l', 18, 5),
    ('coca-cola-soft-drink-750ml', 28, 40),
    ('pepsi-soft-drink-750ml', 28, 40),
    ('sprite-lemon-lime-soft-drink-750ml', 28, 40),
    ('7up-lemon-lime-soft-drink-750ml', 28, 40),
    ('fanta-orange-soft-drink-750ml', 28, 40),
    ('mirinda-orange-soft-drink-750ml', 28, 40),
    ('real-mixed-fruit-juice-1l', 12, 5),
    ('tropicana-orange-juice-1l', 12, 5),
    ('real-guava-juice-1l', 12, 5),
    ('b-natural-guava-juice-1l', 12, 5),
    ('coca-cola-zero-sugar-soft-drink-300ml', 28, 40),
    ('pepsi-black-soft-drink-300ml', 28, 40),
    ('sprite-zero-soft-drink-300ml', 28, 40),
    ('schweppes-zero-tonic-water-300ml', 28, 40),
    ('red-bull-energy-drink-250ml', 28, 40),
    ('monster-energy-drink-350ml', 28, 40),
    ('coca-cola-soft-drink-300ml', 28, 40),
    ('pepsi-soft-drink-300ml', 28, 40),
    ('gatorade-sports-drink-500ml', 12, 40),
    ('enerzal-electrolyte-drink-200ml', 12, 40),
    ('paper-boat-coconut-water-200ml', 12, 5),
    ('raw-pressery-coconut-water-200ml', 12, 5),
    ('kinley-club-soda-750ml', 18, 5),
    ('schweppes-soda-water-750ml', 18, 5),
    ('schweppes-tonic-water-300ml', 28, 40),
    ('sepoy-and-co-tonic-water-200ml', 28, 40),
    ('bisleri-packaged-drinking-water-1l', 18, 5),
    ('kinley-packaged-drinking-water-1l', 18, 5),
    ('perrier-sparkling-mineral-water-330ml', 18, 5),
    ('schweppes-sparkling-water-300ml', 18, 5),
    ('maaza-mango-drink-600ml', 12, 5),
    ('slice-mango-drink-600ml', 12, 5),
    ('b-natural-mango-juice-1l', 12, 5),
    ('real-mango-juice-1l', 12, 5),
    ('nescafe-cold-coffee-180ml', 12, 5),
    ('starbucks-ready-to-drink-cold-coffee-200ml', 12, 5),
    ('lipton-lemon-iced-tea-350ml', 12, 40),
    ('nestea-lemon-iced-tea-350ml', 12, 40),
    ('paper-boat-coconut-water-1l', 12, 5),
    ('raw-pressery-coconut-water-1l', 12, 5),
    ('rasna-orange-instant-drink-mix-500g', 18, 5),
    ('tang-orange-instant-drink-mix-500g', 18, 5),
    ('hamdard-rooh-afza-sharbat-750ml', 12, 5),
    ('mapro-kokum-syrup-750ml', 12, 5),
    ('raw-pressery-cold-pressed-juice-250ml', 12, 5),
    ('paper-boat-fruit-juice-blend-250ml', 12, 5),
    ('svami-tonic-water-250ml', 28, 40),
    ('sepoy-and-co-tonic-water-4x200ml', 28, 40),
    ('real-juice-assorted-gift-pack-4x1l', 12, 5),
    ('tropicana-juice-assorted-gift-pack-4x1l', 12, 5),
    ('starbucks-cold-coffee-gift-pack-4x200ml', 12, 5),
    ('nescafe-cold-coffee-gift-pack-6x180ml', 12, 5),
    ('electral-ors-powder-pack-of-10', 12, 5),
    ('happilo-california-almonds-500g', 12, 5),
    ('farmley-california-almonds-500g', 12, 5),
    ('happilo-salted-pistachios-200g', 12, 5),
    ('farmley-salted-pistachios-200g', 12, 5),
    ('happilo-walnut-kernels-250g', 12, 5),
    ('nutraj-walnut-kernels-250g', 12, 5),
    ('happilo-dried-figs-200g', 12, 5),
    ('farmley-dried-apricots-200g', 12, 5),
    ('happilo-macadamia-nuts-200g', 12, 5),
    ('happilo-pecan-nuts-200g', 12, 5),
    ('happilo-hazelnuts-200g', 12, 5),
    ('happilo-roasted-almonds-200g', 12, 5),
    ('farmley-roasted-cashews-200g', 12, 5),
    ('happilo-trail-mix-200g', 12, 5),
    ('happilo-coated-nuts-150g', 12, 5),
    ('farmley-coated-nuts-150g', 12, 5),
    ('kelloggs-corn-flakes-475g', 18, 5),
    ('bagrrys-corn-flakes-500g', 18, 5),
    ('kelloggs-kids-cereal-300g', 18, 5),
    ('nestle-koko-krunch-kids-cereal-330g', 18, 5),
    ('kelloggs-chocos-cereal-375g', 18, 5),
    ('tata-soulfull-cereal-pillows-250g', 18, 5),
    ('bagrrys-muesli-500g', 18, 5),
    ('kelloggs-muesli-500g', 18, 5),
    ('yoga-bar-granola-400g', 18, 5),
    ('true-elements-granola-400g', 18, 5),
    ('saffola-masala-oats-500g', 12, 5),
    ('quaker-masala-oats-500g', 12, 5),
    ('lion-dates-whole-dates-500g', 12, 5),
    ('date-crown-whole-dates-500g', 12, 5),
    ('lion-dates-seedless-dates-500g', 12, 5),
    ('date-crown-seedless-dates-250g', 12, 5),
    ('true-elements-seed-mix-250g', 12, 5),
    ('yoga-bar-seed-mix-200g', 12, 5),
    ('bambino-vermicelli-400g', 12, 5),
    ('mtr-vermicelli-440g', 12, 5),
    ('mtr-semiya-payasam-mix-180g', 18, 5),
    ('bambino-semiya-kheer-mix-160g', 18, 5),
    ('24-mantra-organic-almonds-250g', 12, 5),
    ('organic-tattva-almonds-200g', 12, 5),
    ('happilo-dry-fruits-gift-box-500g', 12, 5),
    ('farmley-dry-fruits-gift-box-400g', 12, 5),
    ('happilo-nut-hamper-1pc', 12, 5),
    ('farmley-nut-hamper-1pc', 12, 5),
    ('whisper-sanitary-pads-15pcs', 18, 0),
    ('stayfree-sanitary-pads-20pcs', 18, 0),
    ('carefree-pantyliners-20pcs', 18, 0),
    ('whisper-pantyliners-20pcs', 18, 0),
    ('tampax-tampons-10pcs', 18, 0),
    ('ob-tampons-16pcs', 18, 0),
    ('sirona-menstrual-cup-1pc', 18, 5),
    ('pee-safe-menstrual-cup-1pc', 18, 5),
    ('healthfab-gopadfree-period-underwear-1pc', 18, 5),
    ('mahina-period-underwear-1pc', 18, 5),
    ('whisper-maternity-pads-20pcs', 18, 0),
    ('sirona-maternity-pads-10pcs', 18, 0),
    ('philips-avent-breast-pads-24pcs', 18, 5),
    ('pigeon-breast-pads-36pcs', 18, 5),
    ('sunsilk-shampoo-340ml', 18, 5),
    ('clinic-plus-shampoo-355ml', 18, 5),
    ('head-and-shoulders-anti-dandruff-shampoo-340ml', 18, 5),
    ('clear-anti-dandruff-shampoo-340ml', 18, 5),
    ('himalaya-herbal-shampoo-400ml', 18, 5),
    ('dabur-vatika-shampoo-340ml', 18, 5),
    ('godrej-nupur-henna-500g', 18, 5),
    ('patanjali-henna-powder-100g', 18, 5),
    ('parachute-coconut-oil-500ml', 18, 5),
    ('dabur-amla-hair-oil-275ml', 18, 5),
    ('vega-hair-brush-1pc', 18, 5),
    ('alan-truman-hair-brush-1pc', 18, 5),
    ('miniso-hair-scrunchies-pack-of-3', 18, 5),
    ('accessorize-hair-clips-pack-of-2', 18, 5),
    ('amul-vanilla-ice-cream-tub-1l', 18, 5),
    ('kwality-walls-vanilla-frozen-dessert-tub-700ml', 18, 5),
    ('baskin-robbins-chocolate-ice-cream-tub-500ml', 18, 5),
    ('naturals-fruit-ice-cream-tub-500ml', 18, 5),
    ('magnum-chocolate-coated-ice-cream-stick-80ml', 18, 5),
    ('kwality-walls-chocolate-frozen-dessert-stick-60ml', 18, 5),
    ('cornetto-chocolate-cone-105ml', 18, 5),
    ('amul-butterscotch-cone-120ml', 18, 5),
    ('amul-cassata-ice-cream-1pc', 18, 5),
    ('vadilal-cassata-ice-cream-1pc', 18, 5),
    ('kwality-walls-vanilla-ice-cream-sandwich-100ml', 18, 5),
    ('amul-vanilla-ice-cream-sandwich-100ml', 18, 5),
    ('amul-vanilla-ice-cream-cup-125ml', 18, 5),
    ('kwality-walls-vanilla-frozen-dessert-cup-100ml', 18, 5),
    ('baskin-robbins-chocolate-ice-cream-cake-500g', 18, 5),
    ('nic-ice-creams-chocolate-ice-cream-cake-500g', 18, 5),
    ('amul-malai-kulfi-60ml', 18, 5),
    ('vadilal-malai-kulfi-60ml', 18, 5),
    ('amul-no-added-sugar-vanilla-ice-cream-125ml', 18, 5),
    ('baskin-robbins-no-added-sugar-chocolate-ice-cream-500ml', 18, 5),
    ('oatmlk-plant-based-frozen-dessert-500ml', 18, 5),
    ('naturals-artisan-ice-cream-1l', 18, 5),
    ('nic-ice-creams-natural-fruit-ice-cream-500ml', 18, 5),
    ('chocolate-gelato-500ml', 18, 5),
    ('mango-sorbet-500ml', 18, 5),
    ('maggi-masala-instant-noodles-280g', 18, 5),
    ('sunfeast-yippee-masala-instant-noodles-280g', 18, 5),
    ('samyang-spicy-ramen-140g', 18, 5),
    ('nongshim-spicy-ramen-120g', 18, 5),
    ('chings-secret-hakka-noodles-150g', 12, 5),
    ('keya-hakka-noodles-150g', 12, 5),
    ('mccain-french-fries-750g', 12, 5),
    ('itc-master-chef-french-fries-400g', 12, 5),
    ('mccain-veg-nuggets-400g', 12, 5),
    ('itc-master-chef-veg-nuggets-400g', 12, 5),
    ('prasuma-veg-momos-pack-of-10', 12, 5),
    ('licious-veg-momos-pack-of-10', 12, 5),
    ('del-monte-penne-pasta-500g', 12, 5),
    ('bambino-macaroni-pasta-500g', 12, 5),
    ('maggi-pazzta-instant-pasta-64g', 18, 5),
    ('sunfeast-pasta-treat-instant-pasta-70g', 18, 5),
    ('knorr-tomato-soup-mix-53g', 18, 5),
    ('maggi-tomato-soup-mix-50g', 18, 5),
    ('knorr-ready-vegetable-soup-300ml', 18, 5),
    ('campbells-ready-vegetable-soup-305g', 18, 5),
    ('mtr-ready-to-eat-dal-makhani-300g', 12, 5),
    ('haldirams-ready-to-eat-dal-makhani-300g', 12, 5),
    ('mtr-instant-upma-mix-180g', 18, 5),
    ('gits-instant-upma-mix-200g', 18, 5),
    ('kitchens-of-india-veg-biryani-250g', 12, 5),
    ('haldirams-veg-biryani-250g', 12, 5),
    ('mtr-rava-idli-mix-500g', 18, 5),
    ('gits-rava-idli-mix-500g', 18, 5),
    ('gits-gulab-jamun-mix-200g', 18, 5),
    ('mtr-gulab-jamun-mix-175g', 18, 5),
    ('betty-crocker-chocolate-cake-mix-475g', 18, 5),
    ('pillsbury-chocolate-cake-mix-285g', 18, 5),
    ('weikfield-jelly-crystals-90g', 18, 5),
    ('gits-jelly-mix-100g', 18, 5),
    ('slurrp-farm-millet-noodles-192g', 12, 5),
    ('24-mantra-organic-wholegrain-pasta-500g', 12, 5),
    ('koka-ramen-meal-kit-pack-of-4', 18, 5),
    ('samyang-ramen-meal-kit-pack-of-5', 18, 5),
    ('milton-steel-water-bottle-1pc', 18, 5),
    ('prestige-vegetable-peeler-1pc', 18, 5),
    ('pigeon-grater-1pc', 18, 5),
    ('pigeon-steel-sieve-1pc', 18, 5),
    ('cello-steel-tumblers-6pcs', 18, 5),
    ('prestige-kadai-1pc', 18, 5),
    ('hawkins-tawa-1pc', 18, 5),
    ('prestige-pressure-cooker-1pc', 18, 5),
    ('hawkins-pressure-cooker-1pc', 18, 5),
    ('prestige-cookware-set-1set', 18, 5),
    ('vinod-steel-saucepan-1pc', 18, 5),
    ('milton-steel-storage-containers-pack-of-3', 18, 5),
    ('borosil-cocktail-shaker-1pc', 18, 5),
    ('ocean-bar-measure-1pc', 18, 5),
    ('milton-steel-lunch-box-1pc', 18, 5),
    ('cello-insulated-lunch-box-1pc', 18, 5),
    ('ikea-chopping-board-1pc', 18, 5),
    ('vinod-steel-spoons-6pcs', 18, 5),
    ('borosil-cutlery-set-1set', 18, 5),
    ('amul-ghee-1l', 12, 5),
    ('gowardhan-ghee-1l', 12, 5),
    ('anveshan-bilona-ghee-500ml', 12, 5),
    ('two-brothers-organic-farms-bilona-ghee-500ml', 12, 5),
    ('amul-cow-ghee-1l', 12, 5),
    ('gowardhan-cow-ghee-1l', 12, 5),
    ('akshayakalpa-a2-cow-ghee-500ml', 12, 5),
    ('anveshan-a2-cow-ghee-500ml', 12, 5),
    ('dabur-hommade-ginger-garlic-paste-200g', 12, 5),
    ('mothers-recipe-ginger-garlic-paste-300g', 12, 5),
    ('kissan-tomato-puree-200g', 12, 5),
    ('del-monte-tomato-puree-200g', 12, 5),
    ('dabur-hommade-tamarind-paste-200g', 12, 5),
    ('mothers-recipe-green-chilli-paste-200g', 12, 5),
    ('mtr-paneer-gravy-mix-100g', 18, 5),
    ('gits-makhani-gravy-mix-100g', 18, 5),
    ('keya-italian-seasoning-40g', 12, 5),
    ('catch-mixed-herbs-20g', 12, 5),
    ('akshayakalpa-cow-ghee-500ml', 12, 5),
    ('pass-pass-mouth-freshener-50g', 18, 5),
    ('chandan-mukhwas-200g', 18, 5),
    ('center-fresh-chewing-gum-40pcs', 18, 5),
    ('orbit-chewing-gum-pack-of-10', 18, 5),
    ('chandan-sweet-saunf-200g', 18, 5),
    ('pass-pass-sweet-saunf-100g', 18, 5),
    ('kattha-catechu-50g', 12, 5),
    ('kissan-tomato-ketchup-950g', 12, 5),
    ('maggi-tomato-ketchup-1kg', 12, 5),
    ('kissan-mixed-fruit-jam-500g', 12, 5),
    ('mapro-mixed-fruit-jam-500g', 12, 5),
    ('nutella-hazelnut-cocoa-spread-350g', 18, 5),
    ('hersheys-chocolate-spread-350g', 18, 5),
    ('st-dalfour-orange-marmalade-284g', 12, 5),
    ('bonne-maman-orange-marmalade-370g', 12, 5),
    ('veeba-eggless-mayonnaise-250g', 12, 5),
    ('funfoods-eggless-mayonnaise-275g', 12, 5),
    ('veeba-tandoori-mayonnaise-250g', 12, 5),
    ('funfoods-tandoori-mayonnaise-245g', 12, 5),
    ('mothers-recipe-mango-pickle-500g', 12, 5),
    ('priya-mango-pickle-300g', 12, 5),
    ('priya-tomato-chutney-300g', 12, 5),
    ('mothers-recipe-tamarind-chutney-250g', 12, 5),
    ('priya-gunpowder-podi-100g', 12, 5),
    ('mtr-chutney-podi-200g', 12, 5),
    ('pintola-creamy-peanut-butter-350g', 12, 5),
    ('alpino-creamy-peanut-butter-400g', 12, 5),
    ('pintola-chocolate-peanut-butter-350g', 12, 5),
    ('alpino-chocolate-peanut-butter-400g', 12, 5),
    ('chings-secret-dark-soy-sauce-200ml', 12, 5),
    ('kikkoman-soy-sauce-150ml', 12, 5),
    ('tabasco-hot-sauce-60ml', 12, 5),
    ('veeba-sriracha-sauce-320g', 12, 5),
    ('lee-kum-kee-oyster-sauce-255g', 12, 5),
    ('kikkoman-teriyaki-sauce-250ml', 12, 5),
    ('veeba-thousand-island-dressing-300g', 12, 5),
    ('del-monte-thousand-island-dressing-300g', 12, 5),
    ('veeba-cheese-dip-300g', 12, 5),
    ('wingreens-farms-hummus-150g', 12, 5),
    ('del-monte-tomato-basil-pasta-sauce-400g', 12, 5),
    ('barilla-arrabbiata-pasta-sauce-400g', 12, 5),
    ('kitchens-of-india-makhani-gravy-base-100g', 12, 5),
    ('dabur-hommade-makhani-gravy-200g', 12, 5),
    ('chings-secret-schezwan-chutney-250g', 12, 5),
    ('masterchow-stir-fry-sauce-230g', 12, 5),
    ('wingreens-farms-pesto-sauce-190g', 12, 5),
    ('naagin-hot-sauce-230g', 12, 5),
    ('st-dalfour-fruit-spread-284g', 12, 5),
    ('bonne-maman-fruit-preserve-370g', 12, 5),
    ('dabur-chyawanprash-500g', 12, 5),
    ('baidyanath-chyawanprash-500g', 12, 5),
    ('park-avenue-shaving-foam-225ml', 18, 5),
    ('classmate-ruled-notebook-pack-of-6', 18, 0),
    ('navneet-ruled-notebook-pack-of-6', 18, 0),
    ('nataraj-hb-pencils-pack-of-10', 18, 0),
    ('apsara-hb-pencils-pack-of-10', 18, 0),
    ('apsara-eraser-pack-of-10', 18, 0),
    ('nataraj-sharpener-pack-of-10', 18, 0),
    ('funskool-ludo-board-game-1set', 18, 5),
    ('hasbro-monopoly-board-game-1set', 18, 5),
    ('lego-building-bricks-set-1set', 18, 5),
    ('funskool-jigsaw-puzzle-1set', 18, 5),
    ('decathlon-flying-disc-1pc', 18, 5),
    ('funskool-play-ball-1pc', 18, 5),
    ('camlin-geometry-box-1set', 18, 5),
    ('classmate-geometry-box-1set', 18, 5),
    ('camlin-wax-crayons-12pcs', 18, 0),
    ('faber-castell-colour-pencils-12pcs', 18, 0),
    ('camlin-watercolour-set-1set', 18, 5),
    ('nivia-football-1pc', 18, 5),
    ('cosco-cricket-tennis-ball-pack-of-6', 18, 5),
    ('decathlon-yoga-mat-1pc', 18, 5),
    ('strauss-resistance-bands-1set', 18, 5),
    ('decathlon-sweat-bands-pack-of-2', 18, 5),
    ('cadbury-dairy-milk-chocolate-50g', 18, 5),
    ('nestle-milk-chocolate-50g', 18, 5),
    ('kitkat-wafer-chocolate-bar-38g', 18, 5),
    ('munch-wafer-chocolate-bar-38g', 18, 5),
    ('cadbury-bournville-dark-chocolate-80g', 18, 5),
    ('amul-dark-chocolate-150g', 18, 5),
    ('kinder-joy-chocolate-with-toy-20g', 18, 5),
    ('cadbury-gems-chocolate-candies-18g', 18, 5),
    ('cadbury-assorted-chocolate-share-pack-200g', 18, 5),
    ('nestle-mini-chocolate-share-pack-200g', 18, 5),
    ('cadbury-chocolate-family-pack-pack-of-5', 18, 5),
    ('kitkat-family-pack-pack-of-6', 18, 5),
    ('cadbury-celebrations-chocolate-gift-box-200g', 18, 5),
    ('ferrero-rocher-chocolate-gift-box-24pcs', 18, 5),
    ('cadbury-festive-chocolate-hamper-1pack', 18, 5),
    ('ferrero-festive-chocolate-hamper-1pack', 18, 5),
    ('alpenliebe-hard-candy-pack-of-50', 18, 5),
    ('pulse-hard-candy-pack-of-50', 18, 5),
    ('center-fresh-chewing-gum-20pcs', 18, 5),
    ('orbit-chewing-gum-pack-of-5', 18, 5),
    ('mentos-mints-pack-of-4', 18, 5),
    ('tic-tac-mints-pack-of-4', 18, 5),
    ('lindt-chocolate-truffles-200g', 18, 5),
    ('ferrero-rocher-pralines-16pcs', 18, 5),
    ('smoor-gourmet-confectionery-box-1pack', 18, 5),
    ('fabelle-gourmet-confectionery-box-1pack', 18, 5),
    ('ritebite-max-protein-bar-70g', 18, 5),
    ('yoga-bar-protein-bar-60g', 18, 5),
    ('yoga-bar-energy-bar-pack-of-6', 18, 5),
    ('nature-valley-cereal-bar-pack-of-6', 18, 5),
    ('hersheys-chocolate-syrup-623g', 18, 5),
    ('mapro-dessert-syrup-500ml', 18, 5),
    ('nescafe-instant-coffee-100g', 18, 5),
    ('bru-instant-coffee-100g', 18, 5),
    ('cadbury-hot-chocolate-mix-200g', 18, 5),
    ('hersheys-hot-chocolate-mix-250g', 18, 5),
    ('weikfield-cocoa-powder-150g', 18, 5),
    ('bournvita-chocolate-malt-drink-mix-500g', 18, 5),
    ('horlicks-malt-drink-mix-500g', 18, 5),
    ('amul-flavoured-milk-200ml', 12, 5),
    ('heritage-flavoured-milk-200ml', 12, 5),
    ('ensure-nutrition-drink-powder-400g', 18, 5),
    ('pediasure-nutrition-drink-powder-400g', 18, 5),
    ('nescafe-coffee-premix-10sachets', 18, 5),
    ('bru-coffee-premix-10sachets', 18, 5),
    ('girnar-masala-chai-premix-10sachets', 18, 5),
    ('wagh-bakri-masala-chai-premix-10sachets', 18, 5),
    ('organic-india-tulsi-tea-25pcs', 18, 5),
    ('twinings-chamomile-herbal-tea-25pcs', 18, 5),
    ('organic-india-ginger-herbal-infusion-25pcs', 18, 5),
    ('tea-trunk-hibiscus-herbal-infusion-50g', 18, 5)
  ) as v(slug, old_rate, new_rate)
 where p.slug = v.slug and p.tax_rate = v.old_rate;

-- ---------------------------------------------------------------------------------------------
-- 2. Electral ORS: one sachet and a box of 10
-- ---------------------------------------------------------------------------------------------
do $$
declare
  v_pack public.products%rowtype;
  v_id uuid;
begin
  select * into v_pack from public.products where slug = 'electral-ors-powder-pack-of-10';
  if not found then
    return;
  end if;
  -- The box of 10 had one sachet's price: it gets the box's, while it still has the sample one.
  update public.products
     set mrp = 24000, price = 23000,
         description = 'Ten sachets of oral rehydration salts in one box. Dissolve one sachet in the amount of clean drinking water stated on the pack and use as directed.',
         updated_at = now()
   where id = v_pack.id and mrp = 2400 and price = 2300;
  insert into public.products (category_id, brand_id, name, slug, description, unit_label, mrp, price, tax_rate, images, tags, is_veg, orderable, image_credit)
  values (v_pack.category_id, v_pack.brand_id, v_pack.name, 'electral-ors-powder-1sachet',
          'One sachet of oral rehydration salts. Dissolve it in the amount of clean drinking water stated on the pack and use as directed; keep it dry.',
          '1 sachet', 2400, 2300, 5, v_pack.images, v_pack.tags, v_pack.is_veg, v_pack.orderable, v_pack.image_credit)
  on conflict (slug) do nothing
  returning id into v_id;
  if v_id is not null then
    insert into public.product_categories (product_id, category_id, sort_order)
    select v_id, pc.category_id, pc.sort_order from public.product_categories pc where pc.product_id = v_pack.id
    on conflict do nothing;
  end if;
end $$;

-- ---------------------------------------------------------------------------------------------
-- 3. Whatever is still at a rate that no longer exists
-- ---------------------------------------------------------------------------------------------
update public.products set tax_rate = 5, updated_at = now() where tax_rate = 12;
update public.products set tax_rate = 40, updated_at = now() where tax_rate = 28;

-- ---------------------------------------------------------------------------------------------
-- 4. Only the rates since 22 Sep 2025, everywhere
-- ---------------------------------------------------------------------------------------------
alter table public.products drop constraint if exists products_tax_rate_gst;
alter table public.products add constraint products_tax_rate_gst check (tax_rate in (0, 5, 18, 40));

-- A shop's own new item (from 0029): the new rates.
CREATE OR REPLACE FUNCTION public.partner_add_item(p_store_id uuid, p_name text, p_unit_label text, p_category_id uuid, p_mrp bigint, p_price bigint, p_tax_rate numeric DEFAULT 0, p_quantity integer DEFAULT 0, p_description text DEFAULT NULL::text, p_hsn_code text DEFAULT NULL::text, p_is_veg boolean DEFAULT NULL::boolean)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_store public.stores%rowtype;
  v_id uuid;
  v_base text;
begin
  select * into v_store from public.stores where id = p_store_id;
  if not found or v_store.kind <> 'retailer' or not (public.is_store_member(p_store_id) or public.is_admin()) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if nullif(trim(p_name), '') is null or nullif(trim(p_unit_label), '') is null or p_category_id is null
     or not exists (select 1 from public.categories where id = p_category_id and (owner_store_id is null or owner_store_id = p_store_id)) then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if p_mrp is null or p_mrp <= 0 or p_price is null or p_price <= 0 or p_price > p_mrp then
    raise exception 'PRICE_ABOVE_MRP' using errcode = 'P0001';
  end if;
  if coalesce(p_tax_rate, 0) not in (0, 5, 18, 40) then
    raise exception 'BAD_TAX_RATE' using errcode = 'P0001';
  end if;
  if p_quantity is null or p_quantity < 0 then
    raise exception 'INVALID_QUANTITY' using errcode = 'P0001';
  end if;
  v_base := trim(both '-' from regexp_replace(lower(v_store.code || '-' || trim(p_name) || '-' || trim(p_unit_label)), '[^a-z0-9]+', '-', 'g'));
  insert into public.products (category_id, name, slug, description, unit_label, mrp, price, tax_rate, hsn_code, is_veg, owner_store_id)
  values (p_category_id, trim(p_name), v_base || '-' || substr(md5(random()::text), 1, 6), nullif(trim(p_description), ''), trim(p_unit_label),
          p_mrp, p_price, coalesce(p_tax_rate, 0), nullif(trim(p_hsn_code), ''), p_is_veg, p_store_id)
  returning id into v_id;
  insert into public.product_categories (product_id, category_id) values (v_id, p_category_id) on conflict do nothing;
  insert into public.inventory (store_id, product_id, quantity) values (p_store_id, v_id, 0);
  if p_quantity > 0 then
    perform public.apply_stock_change(p_store_id, v_id, p_quantity, 'intake', null, 'Opening stock (shop item)');
  end if;
  return v_id;
end;
$function$;

-- A shop edits its own item (from 0022): the new rates.
create or replace function public.partner_update_item(
  p_product_id uuid,
  p_name text,
  p_unit_label text,
  p_mrp bigint,
  p_price bigint,
  p_tax_rate numeric default 0,
  p_description text default null,
  p_active boolean default true
)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_product public.products%rowtype;
begin
  select * into v_product from public.products where id = p_product_id for update;
  if not found or v_product.owner_store_id is null or not (public.is_store_member(v_product.owner_store_id) or public.is_admin()) then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  if nullif(trim(p_name), '') is null or nullif(trim(p_unit_label), '') is null then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if p_mrp is null or p_mrp <= 0 or p_price is null or p_price <= 0 or p_price > p_mrp then
    raise exception 'PRICE_ABOVE_MRP' using errcode = 'P0001';
  end if;
  if coalesce(p_tax_rate, 0) not in (0, 5, 18, 40) then
    raise exception 'BAD_TAX_RATE' using errcode = 'P0001';
  end if;
  if p_active and v_product.admin_hidden and not public.is_admin() then
    raise exception 'HIDDEN_BY_RATION' using errcode = 'P0001';
  end if;
  update public.products
     set name = trim(p_name), unit_label = trim(p_unit_label), mrp = p_mrp, price = p_price, tax_rate = coalesce(p_tax_rate, 0),
         description = nullif(trim(p_description), ''), is_active = coalesce(p_active, true)
   where id = p_product_id;
end;
$$;

-- A store's own new product (from 0103): the new rates.
create or replace function public.admin_add_product(
  p_store_id uuid,
  p_name text,
  p_unit_label text,
  p_category_id uuid,
  p_mrp bigint,
  p_price bigint,
  p_tax_rate numeric default 0,
  p_quantity integer default 0,
  p_description text default null,
  p_placement text default 'store',
  p_store_ids uuid[] default null,
  p_lists text[] default null
)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_store public.stores%rowtype;
  v_id uuid;
  v_targets uuid[] := array[p_store_id];
  v_lists text[];
  v_list text;
  v_prev text := coalesce(current_setting('ration.list_sync', true), '');
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = 'P0001';
  end if;
  select * into v_store from public.stores where id = p_store_id;
  if not found or v_store.kind = 'retailer' then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if nullif(trim(p_name), '') is null or nullif(trim(p_unit_label), '') is null or p_category_id is null
     or coalesce(p_placement, '') not in ('store', 'stores', 'everywhere') then
    raise exception 'BAD_REQUEST' using errcode = 'P0001';
  end if;
  if p_placement = 'stores' then
    if exists (select 1 from unnest(coalesce(p_store_ids, '{}')) x left join public.stores s on s.id = x where s.id is null or s.kind = 'retailer') then
      raise exception 'BAD_REQUEST' using errcode = 'P0001';
    end if;
    v_targets := array(select distinct x from unnest(array[p_store_id] || coalesce(p_store_ids, '{}')) x);
  elsif p_placement = 'everywhere' then
    v_lists := coalesce(p_lists, array[v_store.kind]);
    if cardinality(v_lists) = 0 or exists (select 1 from unnest(v_lists) k where k not in ('dark_store', 'godown')) then
      raise exception 'BAD_REQUEST' using errcode = 'P0001';
    end if;
  end if;
  -- A sub category of RATION's tree: a category below a department, with no categories under it.
  if not exists (select 1 from public.categories c where c.id = p_category_id and c.owner_store_id is null and c.parent_id is not null)
     or exists (select 1 from public.categories c where c.parent_id = p_category_id) then
    raise exception 'NEEDS_SUB_CATEGORY' using errcode = 'P0001';
  end if;
  if p_mrp is null or p_mrp <= 0 or p_price is null or p_price <= 0 or p_price > p_mrp then
    raise exception 'PRICE_ABOVE_MRP' using errcode = 'P0001';
  end if;
  if coalesce(p_tax_rate, 0) not in (0, 5, 18, 40) then
    raise exception 'BAD_TAX_RATE' using errcode = 'P0001';
  end if;
  if p_quantity is null or p_quantity < 0 then
    raise exception 'INVALID_QUANTITY' using errcode = 'P0001';
  end if;
  insert into public.products (category_id, name, slug, description, unit_label, mrp, price, tax_rate)
  values (p_category_id, trim(p_name),
          trim(both '-' from regexp_replace(lower(trim(p_name) || '-' || trim(p_unit_label)), '[^a-z0-9]+', '-', 'g')) || '-' || substr(md5(random()::text), 1, 6),
          nullif(trim(p_description), ''), trim(p_unit_label), p_mrp, p_price, coalesce(p_tax_rate, 0))
  returning id into v_id;
  insert into public.product_categories (product_id, category_id) values (v_id, p_category_id) on conflict do nothing;
  if p_placement = 'everywhere' then
    -- no photo yet: the backup list of each section, until the Console moves it back with its photos
    foreach v_list in array v_lists loop
      insert into public.default_list_items (section, slot, product_id, batch)
      values (v_list, 'backup', v_id, core.default_list_no_photo_batch(v_list))
      on conflict do nothing;
    end loop;
    update public.default_lists set updated_at = now(), updated_by = core.default_list_actor(), note = 'Edited' where slot = 'backup' and section = any (v_lists);
  end if;
  -- Everywhere: this store's row is the list's own (the product joins its list once its photo is
  -- saved), so it does not make the store customised meanwhile.
  if p_placement = 'everywhere' then
    perform public.list_sync_set(true);
  end if;
  insert into public.inventory (store_id, product_id, quantity, listed, waiting_for_stock)
  select t, v_id, 0, false, true from unnest(v_targets) t
  on conflict (store_id, product_id) do nothing;
  if p_quantity > 0 then
    perform public.apply_stock_change(p_store_id, v_id, p_quantity, 'intake', null, 'Opening stock (new product)');
  end if;
  perform set_config('ration.list_sync', v_prev, true);
  return v_id;
end;
$$;
