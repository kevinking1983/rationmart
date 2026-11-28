# Shelf life by kind: the research (to review)

Built 28 Nov 2026 (migration `0131_shelf_life_research.sql`). Every row below is loaded into
Console > Settings > Shelf life by kind **marked "to review"**: press Reviewed when the days look right,
or type your own number (yours always wins and is never replaced by research).

- **What the days mean:** the typical shelf life of a sealed pack sold in India, unopened, in normal
  storage (chilled or frozen where the pack says so); for loose fresh items, how long they stay good in
  a store. A product's own best before (from its pack) or its own shelf life always wins over its kind's.
- **Short-life** = 30 days or less (decided 28 Nov 2026): the packer types the expiry at billing.
  **20 kinds are short-life.**
- **Where sources disagreed** (pack sizes, sellers), the shorter figure is used, so nothing looks
  fresher than it is. Where one shelf mixes very different items (UHT and pouch milk, fresh batter and
  dry mixes), the notes say which products should get their own shelf life.
- **How sure:** high = the maker's own page or a government body; medium = big Indian sellers'
  listings (Swiggy Instamart, Zepto, Blinkit, Flipkart, PharmEasy) agreeing, or a test report; low = one
  reseller's page, a review, a foreign or general source, or a mixed shelf.
- The research used web search results only (the makers' sites could not be opened from here), so
  each figure is what the linked page says; check a pack when in doubt.

## Short-life kinds (20)

| Kind | Days | Source | How sure |
|---|---|---|---|
| Bakery & Biscuits > Gourmet Bakery | 3 | [boudinbakery.com](https://boudinbakery.com/?p=570) | low |
| Chicken, Meat & Fish > Eggs | 10 | [en.vikaspedia.in](https://en.vikaspedia.in/health/health-campaigns/beware-of-adulteration/egg-quality-and-safety) | medium |
| Chicken, Meat & Fish > Fish & Seafood | 4 | [krishi.icar.gov.in](https://krishi.icar.gov.in/jspui/bitstream/123456789/77791/1/AARDO%202022%20training%20manual-9-229-58-65.pdf) | medium |
| Chicken, Meat & Fish > Fresh Meat | 3 | [zepto.com](https://www.zepto.com/pn/licious-chicken-curry-cut-small/pvid/35b25e1e-60fa-4471-b229-dc235c303997) | medium |
| Chicken, Meat & Fish > Mutton | 5 | [zepto.com](https://www.zepto.com/pn/relish-goat-curry-cut/pvid/23dae741-1006-430b-8ccd-27b3d26d6350) | medium |
| Dairy, Bread & Eggs > Batter | 7 | [blinkit.com](https://blinkit.com/prn/id-idli-dosa-batter-1-kg/prid/17772) | medium |
| Dairy, Bread & Eggs > Bread & Pav | 7 | [swiggy.com](https://www.swiggy.com/instamart/p/harvest-gold-white-bread-5PHUSIUCHS) | medium |
| Dairy, Bread & Eggs > Curd & Yogurt | 21 | [heritagefoods.in](https://www.heritagefoods.in/products/curd/totalcurd) | medium |
| Dairy, Bread & Eggs > Eggs | 10 | [en.vikaspedia.in](https://en.vikaspedia.in/health/health-campaigns/beware-of-adulteration/egg-quality-and-safety) | medium |
| Dairy, Bread & Eggs > Milk | 2 | [amul.com](https://amul.com/products/amul-taaza-info.php) | high |
| Dairy, Bread & Eggs > Paneer & Tofu | 29 | [swiggy.com](https://www.swiggy.com/instamart/p/milky-mist-paneer-9QWLSV8UFK) | medium |
| Drinks & Juices > Coconut Water | 7 | [pmc.ncbi.nlm.nih.gov](https://pmc.ncbi.nlm.nih.gov/articles/PMC3551135) | medium |
| Instant Food > Idli & Dosa Batter | 7 | [blinkit.com](https://blinkit.com/prn/id-idli-dosa-batter-1-kg/prid/17772) | medium |
| Sweets & Chocolates > Indian Sweets | 30 | [flipkart.com](https://www.flipkart.com/haldiram-s-mathura-peda-special-box/p/itmc79c92204986d) | medium |
| Vegetables & Fruits > Coriander & Others | 4 | [masujournal.org](https://masujournal.org/store_file/archive/100-4-6-612-618.pdf) | low |
| Vegetables & Fruits > Flowers & Leaves | 2 | [epubs.icar.org.in](https://epubs.icar.org.in/index.php/IJAgS/article/view/142634) | low |
| Vegetables & Fruits > Fresh Fruits | 6 | [pmc.ncbi.nlm.nih.gov](https://pmc.ncbi.nlm.nih.gov/articles/PMC3551155) | low |
| Vegetables & Fruits > Fresh Vegetables | 5 | [iihr.res.in](https://iihr.res.in/taxonomy/term/510) | low |
| Vegetables & Fruits > Freshly Cut & Sprouts | 6 | [api-dev.iihr.res.in](https://api-dev.iihr.res.in/sites/default/files/Post%20Harvest%20Technology.pdf) | low |
| Vegetables & Fruits > Trusted Organics | 5 | [iihr.res.in](https://iihr.res.in/taxonomy/term/510) | low |

## Every researched kind (144)

| Kind | Slug | Days | Shown as | Short-life | Source | How sure | Notes |
|---|---|---|---|---|---|---|---|
| Atta, Rice & Dal > Atta | `atta-rice-dal-atta` | 90 | 3 months | no | [wdra.gov.in](https://wdra.gov.in/wheat-flour) | high | WDRA: wheat flour 3 months in conventional storage; Aashirvaad Shudh Chakki 90 days (Flipkart), about 3 months (itcstore.in). |
| Atta, Rice & Dal > Besan, Sooji & Maida | `atta-rice-dal-besan-sooji-maida` | 120 | 4 months | no | [stores.storeking.in](https://stores.storeking.in/product/F327160/fortune-sooji-pouch-1kg-690c55704d409a056fe2e421) | medium | Fortune sooji 1 kg: 120 days; Fortune besan 149 days (Swiggy) to 6 months (Flipkart). The shorter is used. |
| Atta, Rice & Dal > Dal | `atta-rice-dal-dal` | 365 | 1 year | no | [tatanutrikorner.com](https://www.tatanutrikorner.com/products/tata-sampann-toor-dal) | high | Tata Sampann toor dal: 12 months from manufacture (the maker's own store; organic toor 9 months). |
| Atta, Rice & Dal > Local Rice | `atta-rice-dal-local-rice` | 730 | 2 years | no | [zepto.com](https://www.zepto.com/pn/daawat-sona-masuri-rice-medium-grain/pvid/caad985a-d57c-47dd-83c4-4dff71427795) | medium | Daawat Sona Masuri: 24 months (Zepto listing). |
| Atta, Rice & Dal > Millet & Other Flours | `atta-rice-dal-millet-other-flours` | 180 | 6 months | no | [niftem.ac.in](https://niftem.ac.in/newsite/pmfme/wp-content/uploads/2022/07/ragiflourpackaging.pdf) | medium | NIFTEM (PMFME): ragi flour keeps undamaged up to 6 months in proper packing; bajra flour the same (bajraflourpackaging.pdf). Whole millets keep longer. |
| Atta, Rice & Dal > Organics | `atta-rice-dal-organics` | 90 | 3 months | no | [wdra.gov.in](https://wdra.gov.in/wheat-flour) | medium | Organic atta is wheat flour: WDRA 3 months conventional storage (24 Mantra organic rice 12 months, rice flour 180 days on Zepto). The shortest item on the shelf is used. |
| Atta, Rice & Dal > Poha, Daliya & Others | `atta-rice-dal-poha-daliya-others` | 180 | 6 months | no | [tatanutrikorner.com](https://www.tatanutrikorner.com/products/tata-sampann-poha-500-gm-11020401) | high | Tata Sampann poha: 6 months from manufacture (the maker's own store). |
| Atta, Rice & Dal > Rajma, Chole & Others | `atta-rice-dal-rajma-chole-others` | 365 | 1 year | no | [blinkit.com](https://blinkit.com/prn/tata-sampann-unpolished-kabuli-chana/prid/39490) | medium | Tata Sampann kabuli chana: 12 months; Tata Sampann rajma 12 months (Flipkart). |
| Atta, Rice & Dal > Rice | `atta-rice-dal-rice` | 730 | 2 years | no | [swiggy.com](https://www.swiggy.com/instamart/p/india-gate-basmati-rice-feast-rozzana-SBDTRJ0TNZ) | medium | India Gate basmati: 730 days from manufacture (some variants list 12 or 36 months on Zepto). |
| Atta, Rice & Dal > Summer Specials | `atta-rice-dal-summer-specials` | 90 | 3 months | no | [swiggy.com](https://www.swiggy.com/instamart/p/rajdhani-sattu-1C6UCLXD81) | medium | Rajdhani sattu: 3 months (Swiggy), 4 months (Flipkart, Mishry). The shorter is used; sabja seeds about 6 months. |
| Bakery & Biscuits > Cakes & Rolls | `bakery-biscuits-cakes-rolls` | 120 | 4 months | no | [swiggy.com](https://www.swiggy.com/instamart/p/britannia-nut-raisin-romance-cake-OXWK0P7GFO) | low | Britannia Nut & Raisin cake: 120 days from manufacture; Britannia fruit cake 30 g 120 days (StoreKing). No figure found for Monginis cakes and muffins, which may keep far less: check their packs. |
| Bakery & Biscuits > Cookies | `bakery-biscuits-cookies` | 180 | 6 months | no | [flipkart.com](https://www.flipkart.com/britannia-good-day-butter-cookies/p/itmfcsb7kdygbkn2) | medium | Britannia Good Day Butter 150 g: 6 months (other Good Day variants 5 to 12 months). |
| Bakery & Biscuits > Cream Biscuits | `bakery-biscuits-cream-biscuits` | 182 | 6 months | no | [swiggy.com](https://www.swiggy.com/instamart/p/britannia-the-original-bourbon-creme-biscuit-with-chocolate-chocolatey-indulgence-in-every-layer-E2ZNDNUI5F) | medium | Britannia Bourbon: 182 days from manufacture (Flipkart and Zepto 6 months). |
| Bakery & Biscuits > Glucose & Marie | `bakery-biscuits-glucose-marie` | 150 | 5 months | no | [swiggy.com](https://www.swiggy.com/instamart/p/parle-parle-g-original-glucose-biscuits-TPNU4B4XLM) | medium | Parle-G Original: 150 days from manufacture (Parle G Gold 5 to 7 months). |
| Bakery & Biscuits > Gourmet Bakery | `bakery-biscuits-gourmet-bakery` | 3 | 3 days | **yes** | [boudinbakery.com](https://boudinbakery.com/?p=570) | low | Boudin (a sourdough bakery): its bread stays fresh 2 to 3 days at room temperature; no figure found for The Baker's Dozen or Theobroma. The packed cookies on this shelf keep months: set their own. |
| Bakery & Biscuits > Healthy & Digestive | `bakery-biscuits-healthy-digestive` | 180 | 6 months | no | [mishry.com](https://www.mishry.com/britannia-nutrichoice-seed-biscuits-review) | low | Britannia NutriChoice Seeds: 6 months (Mishry review); NutriChoice Oats cookies 5 to 6 months. No figure found for the digestive itself. |
| Bakery & Biscuits > Rusks & Wafers | `bakery-biscuits-rusks-wafers` | 151 | 5 months | no | [zepto.com](https://www.zepto.com/pn/britannia-toastea-premium-bake-rusk-with-real-elaichi/pvid/50e3eb40-7940-49a9-a778-4d73d43c809f) | medium | Britannia Toastea rusk: 151 days (Zepto), 152 days (Swiggy), 183 days (Flipkart, sooji rusk). The shorter is used. |
| Bakery & Biscuits > Sweet & Salty | `bakery-biscuits-sweet-salty` | 90 | 3 months | no | [pushmycart.com](https://pushmycart.com/products/britannia-50-50-sweet-salty-biscuits) | low | Britannia 50-50 Sweet & Salty: up to 3 months (a reseller's listing; Indian listings show none). |
| Bath & Body > Bathing Soaps | `bath-body-bathing-soaps` | 900 | 30 months | no | [zepto.com](https://www.zepto.com/pn/lifebuoy-germ-expert/pvid/16c6eb47-1e0e-4605-89b2-ef0a0e39b4d4) | medium | Lifebuoy: 30 months (Zepto); Lux Jasmine: use before 30 months from manufacture (PharmEasy). |
| Bath & Body > Body Lotions & Oils | `bath-body-body-lotions-oils` | 1095 | 3 years | no | [pharmeasy.in](https://pharmeasy.in/health-care/products/nivea-body-milk-lotion-400ml-55401) | medium | Nivea Body Milk lotion: use within 3 years from packing (PharmEasy). |
| Bath & Body > Conditioner | `bath-body-conditioner` | 730 | 2 years | no | [meesho.com](https://www.meesho.com/dove-intense-repair-conditioner-175-ml/p/81435s) | medium | As Hair > Conditioner: Dove 24 months. |
| Bath & Body > Face Cleaning | `bath-body-face-cleaning` | 730 | 2 years | no | [store.mygp.com](https://store.mygp.com/products/himalaya-gentle-exfoliating-daily-face-wash-freshening-150-ml-face-wash) | low | Himalaya face wash: typically 2 to 3 years from manufacture (a retailer's page). The low end is used. |
| Bath & Body > Handwash | `bath-body-handwash` | 730 | 2 years | no | [pharmeasy.in](https://pharmeasy.in/health-care-products/dettol-liquid-handwash-refill-original---175-ml-178425) | medium | Dettol liquid handwash refill: 24 months from packing (PharmEasy); Lifebuoy handwash 900 days on one listing. |
| Bath & Body > Oral Care | `bath-body-oral-care` | 540 | 18 months | no | [colgate.com](https://colgate.com/en-in/oral-health/nutrition-and-oral-health/does-toothpaste-expire-) | high | Colgate India: all Colgate toothpastes have an expiry of 18 months to 2 years. The shorter is used; brushes and floss have no expiry. |
| Bath & Body > Shampoo | `bath-body-shampoo` | 730 | 2 years | no | [zepto.com](https://www.zepto.com/pn/clinic-plus-strength-shine-shampoo/pvid/dbc7bc0b-9d19-4618-aed0-8b646ec0cb5c) | medium | As Hair > Shampoo: Clinic Plus 24 months from manufacture. |
| Bath & Body > Shower Gels & Scrubs | `bath-body-shower-gels-scrubs` | 730 | 2 years | no | [pharmeasy.in](https://pharmeasy.in/health-care/products/dove-deeply-nourishing-body-wash---800-ml-2988406) | medium | Dove Deeply Nourishing Body Wash: 24 months (PharmEasy). |
| Beauty & Cosmetics > Foundation & Compact | `beauty-cosmetics-foundation-compact` | 730 | 2 years | no | [lakmeindia.com](https://lakmeindia.com/products/lakme-sun-compact) | high | Lakme Sun Expert compact: expiry 24 months from manufacture; Lakme 9to5 foundation 30 months. The shorter is used. |
| Beauty & Cosmetics > Kajal & Eyeliners | `beauty-cosmetics-kajal-eyeliners` | 900 | 30 months | no | [lakmeindia.com](https://lakmeindia.com/collections/ba-15/products/eyes-on-you-festive-kit-value-set?variant=) | high | Lakme Eyeconic Kajal: expiry 30 months from manufacture (the maker's own page). |
| Beauty & Cosmetics > Lipstick & Gloss | `beauty-cosmetics-lipstick-gloss` | 730 | 2 years | no | [lakmeindia.com](https://lakmeindia.com/products/lakme-9to5-hya-matte-lipstick) | high | Lakme 9to5 Hya Matte Lipstick: expiry 24 months from manufacture (other Lakme lip products 30 to 36 months). |
| Beauty & Cosmetics > Primer & Concealer | `beauty-cosmetics-primer-concealer` | 730 | 2 years | no | [lakmeindia.com](https://www.lakmeindia.com/products/lakme-absolute-blur-perfect-primer-1) | high | Lakme Absolute Blur Perfect primer: expiry 24 months from manufacture (Lakme concealers 24 to 30 months). |
| Chicken, Meat & Fish > Eggs | `chicken-meat-fish-eggs` | 10 | 10 days | **yes** | [en.vikaspedia.in](https://en.vikaspedia.in/health/health-campaigns/beware-of-adulteration/egg-quality-and-safety) | medium | Same as Dairy, Bread & Eggs > Eggs: FSSAI egg guidance, 10 to 12 days at room temperature. |
| Chicken, Meat & Fish > Fish & Seafood | `chicken-meat-fish-fish-seafood` | 4 | 4 days | **yes** | [krishi.icar.gov.in](https://krishi.icar.gov.in/jspui/bitstream/123456789/77791/1/AARDO%202022%20training%20manual-9-229-58-65.pdf) | medium | ICAR-CIFT training manual: chilled fish keeps 4 to 20 days by species and handling; the low end is used for fish sold fresh. |
| Chicken, Meat & Fish > Fresh Meat | `chicken-meat-fish-fresh-meat` | 3 | 3 days | **yes** | [zepto.com](https://www.zepto.com/pn/licious-chicken-curry-cut-small/pvid/35b25e1e-60fa-4471-b229-dc235c303997) | medium | Licious chicken curry cut, chilled 0 to 4 C: 3 days (another Zepto listing says 4). |
| Chicken, Meat & Fish > Frozen Non-Veg Snacks | `chicken-meat-fish-frozen-non-veg-snacks` | 365 | 1 year | no | [hyperpure.com](https://www.hyperpure.com/in/itc-crunchy-chicken-nugget-1-kg) | medium | ITC Master Chef chicken nuggets: best before 12 months from packing at -18 C or below. |
| Chicken, Meat & Fish > Mutton | `chicken-meat-fish-mutton` | 5 | 5 days | **yes** | [zepto.com](https://www.zepto.com/pn/relish-goat-curry-cut/pvid/23dae741-1006-430b-8ccd-27b3d26d6350) | medium | Relish goat curry cut, chilled: 5 days (Licious chicken 3 to 4 days at 0 to 4 C). |
| Chicken, Meat & Fish > Non-Veg Spices | `chicken-meat-fish-non-veg-spices` | 360 | 12 months | no | [swiggy.com](https://www.swiggy.com/instamart/p/everest-chicken-masala-QWRDJ2DL28) | medium | Same as Oil, Ghee & Masala > Non-Veg Spices: Everest chicken masala 360 days. |
| Chicken, Meat & Fish > Sausage, Salami & Ham | `chicken-meat-fish-sausage-salami-ham` | 365 | 1 year | no | [swiggy.com](https://www.swiggy.com/instamart/p/prasuma-chicken-chilli-salami-high-protein-no-preservatives-fresh-chicken-RD3XYNRQYU) | medium | Prasuma chicken salami: 365 days from manufacture; Prasuma sausages 12 months frozen (hyperpure.com). Kept frozen. |
| Chips & Namkeen > Bhujia & Mixtures | `chips-namkeen-bhujia-mixtures` | 180 | 6 months | no | [flipkart.com](https://flipkart.com/haldiram-s-aloo-bhujia-pack-1/p/itm2321e7342b932) | medium | Haldiram's Aloo Bhujia: best before 6 months from manufacture (Swiggy 183 days). |
| Chips & Namkeen > Chips & Wafers | `chips-namkeen-chips-wafers` | 120 | 4 months | no | [blinkit.com](https://blinkit.com/prn/lays-classic-salted-potato-chips-40-g/prid/57435) | medium | Lay's Classic Salted 40 g: 4 months (Flipkart 4 months, Swiggy 150 days). |
| Chips & Namkeen > Gift Packs | `chips-namkeen-gift-packs` | 180 | 6 months | no | [flipkart.com](https://flipkart.com/haldiram-s-aloo-bhujia-pack-1/p/itm2321e7342b932) | low | The namkeen inside: Haldiram's bhujia 6 months from manufacture. |
| Chips & Namkeen > Healthy Snacks | `chips-namkeen-healthy-snacks` | 270 | 9 months | no | [zepto.com](https://www.zepto.com/pn/farmley-peri-peri-makhana-roasted-in-olive-oil/pvid/6ef0cad6-5a5b-4c09-b272-8f579c2789b2) | medium | Farmley roasted makhana: 9 months. |
| Chips & Namkeen > Namkeen Snacks | `chips-namkeen-namkeen-snacks` | 180 | 6 months | no | [flipkart.com](https://flipkart.com/haldiram-s-aloo-bhujia-pack-1/p/itm2321e7342b932) | low | As Bhujia & Mixtures (Haldiram's, 6 months); no figure found for the moong dal and murukku packs themselves. |
| Chips & Namkeen > Papad & Fryums | `chips-namkeen-papad-fryums` | 92 | 3 months | no | [zepto.com](https://www.zepto.com/pn/lijjat-papad-punjabi-masala/pvid/98a1755f-bf71-4478-8efe-2cfa866d77f7) | medium | Lijjat Papad Punjabi Masala: 92 days. |
| Chips & Namkeen > Popcorn | `chips-namkeen-popcorn` | 90 | 3 months | no | [mishry.com](https://www.mishry.com/?p=127622) | medium | Act II ready-to-eat popcorn: 3 to 4 months (Mishry review); microwave popcorn about 12 months (Swiggy 365 days): set those products' own. |
| Chips & Namkeen > Premium | `chips-namkeen-premium` | 365 | 1 year | no | [flipkart.com](https://www.flipkart.com/pringles-original-chips/p/itm4e46b51c94461) | medium | Pringles Original 107 g: 12 months (Blinkit 12 months). The kettle-cooked chips on this shelf were not found: check their packs. |
| Cleaners & Repellents > Detergent Powder & Bars | `cleaners-repellents-detergent-powder-bars` | 730 | 2 years | no | [zepto.com](https://www.zepto.com/pn/tide-naturals-lemon-chandan-detergent-powder/pvid/b41f243c-29c8-4fb5-82f3-a9fe0c735511) | medium | Tide Naturals: 24 months (Flipkart Tide Plus 24 months; Surf Excel Easy Wash 36 months). The shorter is used. |
| Cleaners & Repellents > Dishwashing Gels & Bars | `cleaners-repellents-dishwashing-gels-bars` | 730 | 2 years | no | [zepto.com](https://www.zepto.com/pn/vim-lemon-dishwash-bar/pvid/17614077-6e77-4f61-a6ac-5c1b04d25359) | medium | Vim dishwash bar: 24 months; Vim gel refill 24 months (Zepto). |
| Cleaners & Repellents > Liquid Detergents | `cleaners-repellents-liquid-detergents` | 730 | 2 years | no | [flipkart.com](https://www.flipkart.com/surf-excel-matic-front-load-liquid-detergent-refill-pouch-fresh/p/itm0b6abf7dfcf3b) | medium | Surf Excel Matic refill pouches: 24 months; the 1 L bottles 36 months (Flipkart). The shorter is used. |
| Dairy, Bread & Eggs > Batter | `dairy-bread-eggs-batter` | 7 | 7 days | **yes** | [blinkit.com](https://blinkit.com/prn/id-idli-dosa-batter-1-kg/prid/17772) | medium | iD idli and dosa batter 1 kg: 7 days refrigerated (Zepto 6 to 8 days by variant). |
| Dairy, Bread & Eggs > Bread & Pav | `dairy-bread-eggs-bread-pav` | 7 | 7 days | **yes** | [swiggy.com](https://www.swiggy.com/instamart/p/harvest-gold-white-bread-5PHUSIUCHS) | medium | Harvest Gold white bread: 7 days from manufacture (Zepto 8, Flipkart 9, bigbasket 3 from delivery). |
| Dairy, Bread & Eggs > Cheese & Butter | `dairy-bread-eggs-cheese-butter` | 180 | 6 months | no | [amul.com](https://amul.com/products/amul-pizzacheese-info.php) | medium | Amul Pizza (mozzarella) Cheese: 6 months from packaging at 4 C or below; Amul Butter 12 months at 4 C (amul.com/products/amul-tablebutter-info.php). The shorter is used. |
| Dairy, Bread & Eggs > Cream & Whitener | `dairy-bread-eggs-cream-whitener` | 120 | 4 months | no | [amul.com](https://amul.com/products/amul-freshcream-info.php) | high | Amul Fresh Cream 250 ml: best before 120 days from packaging, cool and dry place. |
| Dairy, Bread & Eggs > Curd & Yogurt | `dairy-bread-eggs-curd-yogurt` | 21 | 21 days | **yes** | [heritagefoods.in](https://www.heritagefoods.in/products/curd/totalcurd) | medium | Heritage cup and tub curd: 21 days at 4 C (pouch 7 days; Amul Masti Dahi cup 30 days per dudhsagardairy.coop). |
| Dairy, Bread & Eggs > Eggs | `dairy-bread-eggs-eggs` | 10 | 10 days | **yes** | [en.vikaspedia.in](https://en.vikaspedia.in/health/health-campaigns/beware-of-adulteration/egg-quality-and-safety) | medium | FSSAI guidance note on eggs (03/2018) as published: 10 to 12 days at room temperature; heat shortens it. |
| Dairy, Bread & Eggs > Lassi & Milkshakes | `dairy-bread-eggs-lassi-milkshakes` | 180 | 6 months | no | [amul.com](https://amul.com/products/amul-lassee-info.php) | medium | Amul Lassee tetra pack: 180 days in a cool dry place. Chilled cup or pouch lassi and buttermilk keep about 7 days (Amul Prolife Buttermilk, amul.com/products/amul-prolifebuttermilk-info.php): set those products' own shelf life. |
| Dairy, Bread & Eggs > Milk | `dairy-bread-eggs-milk` | 2 | 2 days | **yes** | [amul.com](https://amul.com/products/amul-taaza-info.php) | high | Amul Taaza poly pack: 48 hours from packing below 8 C (Sagar skimmed 2 days). UHT packs in this kind keep 180 days (amul.com/products/amul-uhttaaza-info.php): set those products' own shelf life. |
| Dairy, Bread & Eggs > Paneer & Tofu | `dairy-bread-eggs-paneer-tofu` | 29 | 29 days | **yes** | [swiggy.com](https://www.swiggy.com/instamart/p/milky-mist-paneer-9QWLSV8UFK) | medium | Milky Mist paneer 29 days from manufacture; Amul Fresh Paneer 45 days at 4 C (amul.com/products/amul-freshpaneer-info.php). The shorter is used. |
| Dairy, Bread & Eggs > Soy Milk & More | `dairy-bread-eggs-soy-milk-more` | 270 | 9 months | no | [blinkit.com](https://blinkit.com/prn/sofit-kesar-pista-soy-milk-lactose-free-plant-based-vegan-milk-alternative/prid/3454) | medium | Sofit soy drink, Tetra Pak: 9 months (Tetra Pak: shelf-stable cartons 6 to 12 months). |
| Drinks & Juices > Beverages Gift Packs | `drinks-juices-beverages-gift-packs` | 180 | 6 months | no | [blinkit.com](https://blinkit.com/prn/real-activ-100-mixed-fruit-juice/prid/135928) | low | The juices inside: Real Activ 1 L 6 months; the cold coffee packs about 6 months (Nescafe, Blinkit). |
| Drinks & Juices > Caffeinated Drinks | `drinks-juices-caffeinated-drinks` | 365 | 1 year | no | [swiggy.com](https://www.swiggy.com/instamart/item/CWA1JGHGHP) | medium | Red Bull 250 ml can: 365 days from manufacture (Zepto 12 months). The colas on this shelf keep about 240 days in cans (Swiggy, Thums Up can 243 days). |
| Drinks & Juices > Coconut Water | `drinks-juices-coconut-water` | 7 | 7 days | **yes** | [pmc.ncbi.nlm.nih.gov](https://pmc.ncbi.nlm.nih.gov/articles/PMC3551135) | medium | J Food Sci Technol study: whole tender coconut cannot be kept more than a week at room temperature (spoiled by day 7 at 28 C). Packed coconut water keeps 272 days (Paper Boat, Swiggy): set those products' own. |
| Drinks & Juices > Cold Coffee & Iced Tea | `drinks-juices-cold-coffee-iced-tea` | 180 | 6 months | no | [blinkit.com](https://blinkit.com/prn/nescafe-ready-to-drink-intense-cafe-cold-coffee/prid/309629) | medium | Nescafe Ready to Drink Intense Cafe 180 ml: 6 months (Iced Latte 240 days on Swiggy). |
| Drinks & Juices > Concentrates & Syrups | `drinks-juices-concentrates-syrups` | 730 | 2 years | no | [zepto.com](https://www.zepto.com/pn/hamdard-rooh-afza-rose-sharbat/pvid/84a94db7-dc56-4738-96f6-ee1740ae42f0) | medium | Hamdard Rooh Afza 750 ml: 24 months (JioMart 731 days; Flipkart 650 ml 18 months). Rasna and Tang not checked. |
| Drinks & Juices > Fruit Juices | `drinks-juices-fruit-juices` | 180 | 6 months | no | [blinkit.com](https://blinkit.com/prn/real-activ-100-mixed-fruit-juice/prid/135928) | medium | Real Activ Mixed Fruit 1 L: 6 months (Zepto 7 to 9 months by flavour). |
| Drinks & Juices > Hydration Drinks | `drinks-juices-hydration-drinks` | 272 | 9 months | no | [swiggy.com](https://www.swiggy.com/instamart/p/paper-boat-coconut-water-JBYICV3PY6) | low | Paper Boat coconut water: 272 days from manufacture; the sports drinks and ORS on this shelf were not checked. |
| Drinks & Juices > Mango Drinks | `drinks-juices-mango-drinks` | 180 | 6 months | no | [swiggy.com](https://www.swiggy.com/stores/instamart/item/PDVKN3EQTE) | medium | Slice Mango 600 ml: 180 days from manufacture (Maaza 600 ml 183 days on JioMart). |
| Drinks & Juices > Soda & Mixers | `drinks-juices-soda-mixers` | 121 | 4 months | no | [flipkart.com](https://www.flipkart.com/kinley-soda-extra-punch-pet-bottle/p/itm571465ebd60f8) | medium | Kinley soda 750 ml PET: 121 days (JioMart 121, Swiggy 122); Schweppes tonic can 365 days. |
| Drinks & Juices > Soft Drinks | `drinks-juices-soft-drinks` | 120 | 4 months | no | [flipkart.com](https://www.flipkart.com/coca-cola-400-ml/p/itmf5f9qyjcze6fp) | medium | Coca-Cola 400 ml PET: 4 months; Thums Up 750 ml PET 122 days (Swiggy), cans about 243 days. The PET bottle is used. |
| Drinks & Juices > Soy Milk & More | `drinks-juices-soy-milk-more` | 270 | 9 months | no | [blinkit.com](https://blinkit.com/prn/sofit-kesar-pista-soy-milk-lactose-free-plant-based-vegan-milk-alternative/prid/3454) | medium | Same as Dairy > Soy Milk & More: Sofit soy drink, Tetra Pak, 9 months. |
| Drinks & Juices > Water & Ice Cubes | `drinks-juices-water-ice-cubes` | 180 | 6 months | no | [bisleri.com](https://www.bisleri.com/BIS-250ML24-144.html) | high | Bisleri bottles: six months from manufacture, cool dry place away from sunlight (the 10 L jar three months). |
| Drinks & Juices > Zero Sugar Drinks | `drinks-juices-zero-sugar-drinks` | 181 | 6 months | no | [swiggy.com](https://www.swiggy.com/stores/instamart/item/UE7D3XQCRR) | medium | Coca-Cola Zero Sugar 300 ml can: 181 days from manufacture (Flipkart 182 days; one StoreKing multipack listing says 90 days). |
| Dry Fruits & Cereals > Corn Flakes & Kids Cereals | `dry-fruits-cereals-corn-flakes-kids-cereals` | 270 | 9 months | no | [swiggy.com](https://www.swiggy.com/instamart/p/kellogg-s-original-corn-flakes-FV89MB59YF) | medium | Kellogg's Corn Flakes Original: 270 days from manufacture (Zepto, Flipkart, Blinkit 9 months). |
| Dry Fruits & Cereals > Dry Fruit Gift Packs | `dry-fruits-cereals-dry-fruit-gift-packs` | 270 | 9 months | no | [thedesifood.com](https://thedesifood.com/products/farmley-black-pepper-flavoured-cashew-roasted) | low | As Dry Fruits: Farmley cashews 9 months from manufacture (a seller's listing). |
| Dry Fruits & Cereals > Dry Fruits | `dry-fruits-cereals-dry-fruits` | 270 | 9 months | no | [thedesifood.com](https://thedesifood.com/products/farmley-black-pepper-flavoured-cashew-roasted) | low | Farmley roasted cashews: 9 months from manufacture (a seller's listing). Almond Board of California: almonds over 2 years in recommended storage (in.almonds.org). |
| Dry Fruits & Cereals > Dry Fruits Snacks | `dry-fruits-cereals-dry-fruits-snacks` | 270 | 9 months | no | [thedesifood.com](https://thedesifood.com/products/farmley-black-pepper-flavoured-cashew-roasted) | low | Farmley roasted cashews: 9 months from manufacture (a seller's listing). |
| Dry Fruits & Cereals > Muesli & Granola | `dry-fruits-cereals-muesli-granola` | 180 | 6 months | no | [blinkit.com](https://blinkit.com/prn/yoga-bar-bar-dark-chocolate-oats-gluten-free-bar-dark-chocolate-cranberry-muesli-combo/prid/537297) | medium | Yoga Bar Dark Chocolate & Cranberry Muesli: 6 months (Fruits, Nuts & Seeds muesli 9 to 12 months). |
| Dry Fruits & Cereals > Oats & Daliya | `dry-fruits-cereals-oats-daliya` | 365 | 1 year | no | [flipkart.com](https://www.flipkart.com/quaker-oats-pouch-1-kg-pack/p/itmf0de273538a08) | medium | Quaker Oats 1 kg pouch: 12 months (Blinkit, JioMart, Zepto also 12 months). |
| Dry Fruits & Cereals > Vermicelli & Poha | `dry-fruits-cereals-vermicelli-poha` | 180 | 6 months | no | [tatanutrikorner.com](https://www.tatanutrikorner.com/products/tata-sampann-poha-500-gm-11020401) | medium | Tata Sampann poha: 6 months from manufacture; vermicelli on this shelf not checked separately. |
| Feminine Hygiene > Sanitary Pads | `feminine-hygiene-sanitary-pads` | 730 | 2 years | no | [flipkart.com](https://www.flipkart.com/whisper-ultra-clean-xl-plus-sanitary-pad/p/itmfckrpyy4jztgv) | low | Whisper Ultra XL+: 2 years from manufacture (Flipkart Q&A); Stayfree Secure XL 36 months (Flipkart). The shorter is used. |
| Feminine Hygiene > Tampons & Menstrual Cups | `feminine-hygiene-tampons-menstrual-cups` | 1095 | 3 years | no | [tampax.com](https://tampax.com/en-us/tips-and-advice/do-tampons-expire-shelf-life/) | high | Tampax: about 5 years from production, 3 years for Radiant (the maker's page). The shorter is used; the menstrual cups on this shelf have no shelf life. |
| Hair > Conditioner | `hair-conditioner` | 730 | 2 years | no | [meesho.com](https://www.meesho.com/dove-intense-repair-conditioner-175-ml/p/81435s) | medium | Dove Intense Repair conditioner: best before 24 months (Swiggy Dove Daily Shine 720 days; Pantene 36 months on PharmEasy). |
| Hair > Hair Colour | `hair-hair-colour` | 270 | 9 months | no | [swiggy.com](https://www.swiggy.com/instamart/p/godrej-expert-rich-cr-me-hair-color-natural-black-1-0-X0SGDSLWC1) | medium | Godrej Expert Rich Creme: 270 days from manufacture (Flipkart pack of 4: 730 days). The shorter is used. |
| Hair > Hair Oil & Cream | `hair-hair-oil-cream` | 540 | 18 months | no | [desertcart.co.th](https://www.desertcart.co.th/products/630681411-parachute-coconut-oil-300ml-bottle.md) | low | Parachute coconut oil 300 ml: 18 months (a reseller's listing); Dabur hair oils 36 months (Zepto). The shorter is used. |
| Hair > Shampoo | `hair-shampoo` | 730 | 2 years | no | [zepto.com](https://www.zepto.com/pn/clinic-plus-strength-shine-shampoo/pvid/dbc7bc0b-9d19-4618-aed0-8b646ec0cb5c) | medium | Clinic Plus: 24 months from manufacture (PharmEasy also 24 months); Sunsilk 36 months (Zepto). |
| Ice Creams & More > Cassata & Sandwich | `ice-creams-more-cassata-sandwich` | 270 | 9 months | no | [amul.com](https://amul.com/products/amul-tub-rajbhog-icecream-info.php) | medium | Amul ice cream at -18 C: 9 months. |
| Ice Creams & More > Cones | `ice-creams-more-cones` | 270 | 9 months | no | [amul.com](https://amul.com/products/amul-tub-rajbhog-icecream-info.php) | medium | Amul ice cream at -18 C: 9 months. |
| Ice Creams & More > Guilt-Free | `ice-creams-more-guilt-free` | 270 | 9 months | no | [amul.com](https://amul.com/products/amul-tub-rajbhog-icecream-info.php) | low | Amul ice cream at -18 C: 9 months; the no-added-sugar and plant-based packs were not checked separately. |
| Ice Creams & More > Single Serve Cups | `ice-creams-more-single-serve-cups` | 270 | 9 months | no | [amul.com](https://amul.com/products/amul-tub-rajbhog-icecream-info.php) | medium | Amul ice cream at -18 C: 9 months. |
| Ice Creams & More > Sticks | `ice-creams-more-sticks` | 270 | 9 months | no | [amul.com](https://amul.com/products/amul-tub-rajbhog-icecream-info.php) | medium | Amul ice cream at -18 C: 9 months; Magnum sticks 18 months (Zepto, Swiggy 540 days). The shorter is used. |
| Ice Creams & More > Syrups | `ice-creams-more-syrups` | 365 | 1 year | no | [amul.com](https://amul.com/products/amul-chocolate-syrup-info.php) | medium | Amul chocolate syrup: 12 months (toppings). |
| Ice Creams & More > Tubs | `ice-creams-more-tubs` | 270 | 9 months | no | [amul.com](https://amul.com/products/amul-tub-rajbhog-icecream-info.php) | high | Amul 1 L tubs: 9 months at -18 C (Rajbhog, Moroccan Dry Fruit, Fruit N Nut Fantasy). |
| Instant Food > Dessert & Cake Mixes | `instant-food-dessert-cake-mixes` | 365 | 1 year | no | [bigbasket.com](https://bigbasket.com/pd/40125927/gits-shahi-gulab-jamun-dessert-mix-with-no-preservatives-150-g) | medium | Gits gulab jamun mix: 12 months from manufacture (Swiggy 365 days). |
| Instant Food > Frozen Non-Veg Snacks | `instant-food-frozen-non-veg-snacks` | 365 | 1 year | no | [hyperpure.com](https://www.hyperpure.com/in/itc-crunchy-chicken-nugget-1-kg) | medium | ITC Master Chef chicken nuggets: best before 12 months from packing at -18 C or below. |
| Instant Food > Frozen Veg Snacks | `instant-food-frozen-veg-snacks` | 365 | 1 year | no | [zepto.com](https://www.zepto.com/pn/mccain-american-herb-garlic-zig-zag-fries/pvid/4789527a-9046-42dd-ab52-10b1dde5c2b6) | medium | McCain fries: 12 months (zig-zag, Zepto) to 18 months (Swiggy 547 days, Hyperpure), at -18 C or below. The shorter is used. |
| Instant Food > Idli & Dosa Batter | `instant-food-idli-dosa-batter` | 7 | 7 days | **yes** | [blinkit.com](https://blinkit.com/prn/id-idli-dosa-batter-1-kg/prid/17772) | medium | Fresh batter 7 days refrigerated; the dry rava idli mixes on this shelf keep much longer: set those products' own shelf life. |
| Instant Food > Noodles | `instant-food-noodles` | 243 | 8 months | no | [swiggy.com](https://www.swiggy.com/instamart/p/maggi-2-minute-instant-noodles-masala-E6W0NLRMN7) | medium | Maggi 2-Minute Masala: 243 days from manufacture (Zepto 8 to 9 months, Flipkart 275 days). |
| Instant Food > Pasta | `instant-food-pasta` | 730 | 2 years | no | [blinkit.com](https://blinkit.com/prn/bambino-premium-spirali-domestic-pasta/prid/10752) | medium | Bambino Premium Spirali: 24 months (Del Monte penne 24 months, IndiaMART). The instant pasta cups were not checked. |
| Instant Food > Ready to Eat | `instant-food-ready-to-eat` | 365 | 1 year | no | [consumeraffairs.nic.in](https://consumeraffairs.nic.in/sites/default/files/file-uploads/ctocpas/PackagedFoodSeries_MutterPaneer_13.pdf) | medium | Consumer Affairs (Govt of India) test of ready-to-eat curries: MTR's claimed shelf life 12 months (Mishry: MTR ready meals 11 months). |
| Instant Food > Soup | `instant-food-soup` | 360 | 12 months | no | [flipkart.com](https://www.flipkart.com/knorr-classic-thick-tomato-soup/p/itmdb646fb6dc6aa) | medium | Knorr Classic Thick Tomato soup mix: 12 months (Flipkart), 360 days from manufacture (Swiggy). The shorter is used. Ready soups in cartons not checked. |
| Oil, Ghee & Masala > Cow Ghee | `oil-ghee-masala-cow-ghee` | 270 | 9 months | no | [amul.com](https://amul.com/products/amul-yellowghee-info.php) | high | Amul Cow Ghee: tin 12 months, pouch 9 months, jar 6 months, dry and cool place. The pouch is used. |
| Oil, Ghee & Masala > Desi Ghee | `oil-ghee-masala-desi-ghee` | 270 | 9 months | no | [amul.com](https://amul.com/products/amul-ghee-info.php) | high | Amul Ghee: tin 12 months, pouch and refill 9 months, dry and cool place. The pouch is used. |
| Oil, Ghee & Masala > Gravy Mixes & Pastes | `oil-ghee-masala-gravy-mixes-pastes` | 365 | 1 year | no | [flipkart.com](https://www.flipkart.com/dabur-hommade-ginger-garlic-paste/p/itmez4dykuuy3msh) | medium | Dabur Hommade ginger garlic paste 200 g: 12 months (Flipkart). |
| Oil, Ghee & Masala > Herbs & Seasoning | `oil-ghee-masala-herbs-seasoning` | 365 | 1 year | no | [mccormick.com](https://www.mccormick.com/blogs/how-to/how-long-do-spices-last?amp=1) | low | McCormick: dried leafy herbs such as oregano keep 1 to 3 years (the low end is used); no Indian maker's figure found for Keya or Catch. |
| Oil, Ghee & Masala > Non-Veg Spices | `oil-ghee-masala-non-veg-spices` | 360 | 12 months | no | [swiggy.com](https://www.swiggy.com/instamart/p/everest-chicken-masala-QWRDJ2DL28) | medium | Everest chicken masala: 360 days from manufacture. |
| Oil, Ghee & Masala > Oil | `oil-ghee-masala-oil` | 180 | 6 months | no | [pressreader.com](https://www.pressreader.com/india/consumer-voice/20150201/281642483733735) | medium | Consumer Voice test of edible oils: declared shelf life of every tested brand 6 to 9 months; Fortune sunflower 1 L pouch 272 days (Swiggy). The shorter is used. |
| Oil, Ghee & Masala > Organic | `oil-ghee-masala-organic` | 365 | 1 year | no | [waangoo.com](https://www.waangoo.com/products/24-mantra-turmeric-powder-certified-organic) | medium | 24 Mantra organic turmeric powder: use within 12 months. The organic oils and ghee on this shelf keep 6 to 9 months: set their own. |
| Oil, Ghee & Masala > Powdered Spices | `oil-ghee-masala-powdered-spices` | 270 | 9 months | no | [gharstuff.com](https://gharstuff.com/product/everest-kashmirilal-chilli-powder/) | medium | Everest Kashmirilal chilli powder 9 months; Everest Kutilal 12 months; Tata Sampann chilli powder 366 days (Flipkart). The shorter is used. |
| Oil, Ghee & Masala > Salt, Sugar & Jaggery | `oil-ghee-masala-salt-sugar-jaggery` | 365 | 1 year | no | [flipkart.com](https://www.flipkart.com/tata-salt-iodized/p/itmev4v96tpedjwm) | medium | Tata Salt 1 kg: 12 months (Flipkart); organic jaggery 12 months from manufacture (anahataorganic.com/products/organic-jaggery). |
| Oil, Ghee & Masala > Whole Spices | `oil-ghee-masala-whole-spices` | 365 | 1 year | no | [swiggy.com](https://www.swiggy.com/instamart/p/tata-sampann-whole-spices-cumin-seed-7M9MKJPR1Q) | medium | Tata Sampann cumin seeds: 365 days from manufacture; Catch jeera whole 12 months (Flipkart). |
| Paan Corner > Mouth Fresheners & Gums | `paan-corner-mouth-fresheners-gums` | 270 | 9 months | no | [thedesifood.com](https://thedesifood.com/products/chandan-mukhwas-gujarati-mukhwas) | low | Chandan Gujarati Mukhwas: 9 months from packing (other Chandan mixes 11 to 12 months, a seller's listings); gum 365 days (Mentos, Swiggy). |
| Sauces & Spreads > Asian Sauces | `sauces-spreads-asian-sauces` | 365 | 1 year | no | [pushmycart.com](https://pushmycart.com/en-ca/collections/north-indian-chutney/products/chings-secret-jain-schezwan-chutney) | low | Ching's Secret Schezwan Chutney: best before 12 months from manufacture (a reseller's listing). No figure found for the soy, oyster and teriyaki sauces. |
| Sauces & Spreads > Chutney & Pickle | `sauces-spreads-chutney-pickle` | 365 | 1 year | no | [farmdidi.com](https://www.farmdidi.com/product/mango-pickle) | low | A pickle maker's page: 12 months from manufacture; Mishry reviews of other brands also 12 months. No figure found for Mother's Recipe or Priya; the podis on this shelf were not checked. |
| Sauces & Spreads > Chyawanprash & Honey | `sauces-spreads-chyawanprash-honey` | 540 | 18 months | no | [swiggy.com](https://www.swiggy.com/instamart/p/dabur-honey-C2PWHC3IVP) | medium | Dabur Honey: 540 days from manufacture (Flipkart 18 months); Dabur Chyawanprash 500 g 36 months (Flipkart). |
| Sauces & Spreads > Cooking Sauces | `sauces-spreads-cooking-sauces` | 270 | 9 months | no | [desertcart.sg](https://www.desertcart.sg/zh/products/675346095-del-monte-white-pasta-sauce-spout-pack-400-grams) | low | Del Monte White Pasta Sauce 400 g (made in India): 9 months (a reseller's listing). |
| Sauces & Spreads > Dips & Salad Dressings | `sauces-spreads-dips-salad-dressings` | 45 | 45 days | no | [blinkit.com](https://blinkit.com/prn/wingreens-farms-classic-hummus-dip-original-olive-hummus-dip-combo/prid/546992) | medium | Wingreens Original Olive Hummus: 45 days (Classic Hummus 4 months); Veeba Thousand Island 4 months (Hyperpure). The shortest decides; set the dressings' own. |
| Sauces & Spreads > Jam & Spreads | `sauces-spreads-jam-spreads` | 270 | 9 months | no | [swiggy.com](https://www.swiggy.com/instamart/p/kissan-mixed-fruit-jam-DS7VYS9TST) | medium | Kissan Mixed Fruit Jam: 270 days from manufacture (Zepto and Flipkart 12 months). The shorter is used. |
| Sauces & Spreads > Mayonnaise | `sauces-spreads-mayonnaise` | 180 | 6 months | no | [flipkart.com](https://www.flipkart.com/veeba-eggless-mayonnaise-multipurpose-uses-sauces/p/itm5a2721f9a7fa8) | medium | Veeba Eggless Mayonnaise 1 kg: 6 months (700 g 6 months; Chef's Special 9 months). |
| Sauces & Spreads > Peanut Butter | `sauces-spreads-peanut-butter` | 365 | 1 year | no | [mishry.com](https://www.mishry.com/?p=127095) | medium | Pintola peanut butter (Mishry review): 12 months (organic jaggery creamy) to 18 months (classic crunchy). |
| Sauces & Spreads > Syrups | `sauces-spreads-syrups` | 365 | 1 year | no | [amul.com](https://amul.com/products/amul-chocolate-syrup-info.php) | medium | Amul chocolate syrup: 12 months; Hamdard Rooh Afza 24 months (Zepto). |
| Sauces & Spreads > Tomato Ketchup | `sauces-spreads-tomato-ketchup` | 270 | 9 months | no | [flipkart.com](https://www.flipkart.com/kissan-tomato-sauce/p/itm4bcad072f0da0) | medium | Kissan tomato ketchup 950 g: 9 months (Flipkart; the 1.2 kg pack also 9 months). |
| Skin & Face > Body Lotions & Oils | `skin-face-body-lotions-oils` | 1095 | 3 years | no | [pharmeasy.in](https://pharmeasy.in/health-care/products/nivea-body-milk-lotion-400ml-55401) | medium | Nivea Body Milk lotion: use within 3 years from packing (PharmEasy). |
| Skin & Face > Face Cleaning | `skin-face-face-cleaning` | 730 | 2 years | no | [store.mygp.com](https://store.mygp.com/products/himalaya-gentle-exfoliating-daily-face-wash-freshening-150-ml-face-wash) | low | Himalaya face wash: typically 2 to 3 years from manufacture (a retailer's page); micellar waters not checked. |
| Skin & Face > Face Moisturisers | `skin-face-face-moisturisers` | 730 | 2 years | no | [ponds.in](https://ponds.in/products/fresh-glow-light-moisturiser-with-vitamin-e-glycerine) | high | Pond's Light Moisturiser: use by 24 months from manufacture (the maker's own page; PharmEasy also 24 months). |
| Skin & Face > Sunscreen | `skin-face-sunscreen` | 730 | 2 years | no | [lakmeindia.com](https://www.lakmeindia.com/collections/new-arrival/products/lakme-9-to-5-hydrating-spf-50-super-sunscreen-lotion) | high | Lakme 9 to 5 SPF 50 sunscreen lotion: expiry 24 months from manufacture. |
| Sweets & Chocolates > Candies & Gum | `sweets-chocolates-candies-gum` | 365 | 1 year | no | [swiggy.com](https://www.swiggy.com/instamart/p/mentos-pure-fresh-sugarfree-spearmint-chewing-gum-pb-MWNNVQ7PK7) | medium | Mentos Pure Fresh gum: 365 days from manufacture (Happydent 19 months on Zepto). |
| Sweets & Chocolates > Chocolate Gift Pack | `sweets-chocolates-chocolate-gift-pack` | 365 | 1 year | no | [zepto.com](https://www.zepto.com/pn/cadbury-dairy-milk-chocolate-bar/pvid/77ca89b8-c9bd-486a-8d39-2b59ec1e25fc) | low | The chocolates inside: Cadbury Dairy Milk 12 months; the boxes themselves (Celebrations, Ferrero Rocher) were not found. |
| Sweets & Chocolates > Chocolate Packs | `sweets-chocolates-chocolate-packs` | 365 | 1 year | no | [zepto.com](https://www.zepto.com/pn/cadbury-dairy-milk-chocolate-bar/pvid/77ca89b8-c9bd-486a-8d39-2b59ec1e25fc) | medium | The bars inside: Cadbury Dairy Milk 12 months. |
| Sweets & Chocolates > Chocolates | `sweets-chocolates-chocolates` | 365 | 1 year | no | [zepto.com](https://www.zepto.com/pn/cadbury-dairy-milk-chocolate-bar/pvid/77ca89b8-c9bd-486a-8d39-2b59ec1e25fc) | medium | Cadbury Dairy Milk bar: 12 months (Blinkit Roast Almond 12 months; Flipkart 270 to 365 days by pack). |
| Sweets & Chocolates > Indian Sweets | `sweets-chocolates-indian-sweets` | 30 | 30 days | **yes** | [flipkart.com](https://www.flipkart.com/haldiram-s-mathura-peda-special-box/p/itmc79c92204986d) | medium | Haldiram's Mathura Peda: 30 days; tinned gulab jamun 5 months (Flipkart). The milk sweets decide: short-life. Set the tins' and soan papdi's own. |
| Sweets & Chocolates > Syrups | `sweets-chocolates-syrups` | 365 | 1 year | no | [amul.com](https://amul.com/products/amul-chocolate-syrup-info.php) | medium | Amul chocolate syrup: 12 months; Hershey's chocolate syrup 623 g listed at 13 months (IndiaMART). |
| Tea, Coffee & Milk Drinks > Coffee | `tea-coffee-milk-drinks-coffee` | 365 | 1 year | no | [nestleprofessional.in](https://www.nestleprofessional.in/beverages/nescafe-classic-coffee-single-serve) | low | Nescafe Classic (Nestle Professional India): 12 months (Flipkart 12 to 18 months by pack). No figure found for the filter coffee powders and whole beans on this shelf, which may keep less: check their packs. |
| Tea, Coffee & Milk Drinks > Cold Coffee & Iced Tea | `tea-coffee-milk-drinks-cold-coffee-iced-tea` | 180 | 6 months | no | [blinkit.com](https://blinkit.com/prn/nescafe-ready-to-drink-intense-cafe-cold-coffee/prid/309629) | medium | Nescafe Ready to Drink Intense Cafe 180 ml: 6 months. |
| Tea, Coffee & Milk Drinks > Green Tea | `tea-coffee-milk-drinks-green-tea` | 365 | 1 year | no | [pharmeasy.in](https://pharmeasy.in/health-care/products/lipton-honey-lemon-green-tea-bags-10-pcs-3510154) | medium | Lipton Honey Lemon green tea: 12 months from manufacture (Lipton Pure & Light 15 months). |
| Tea, Coffee & Milk Drinks > Herbal Infusion | `tea-coffee-milk-drinks-herbal-infusion` | 730 | 2 years | no | [zepto.com](https://www.zepto.com/pn/organic-india-tulsi-organic-classic-green-tea/pvid/3d829a23-bed2-404a-b249-d1795fc0a814) | medium | Organic India Tulsi: 24 months (Tulsi Lemon Ginger 30 months). |
| Tea, Coffee & Milk Drinks > Hot Chocolate | `tea-coffee-milk-drinks-hot-chocolate` | 365 | 1 year | no | [zepto.com](https://www.zepto.com/pn/cadbury-bournvita-hot-chocolate-powder/pvid/51ba7650-26e0-40b3-8721-e0d6c59e36e9) | medium | Cadbury hot chocolate powder 200 g: 12 months; Hershey's cocoa powder 12 months (Zepto, Flipkart). |
| Tea, Coffee & Milk Drinks > Milk Drinks | `tea-coffee-milk-drinks-milk-drinks` | 365 | 1 year | no | [pharmeasy.in](https://pharmeasy.in/health-care/products/cadburys-bournvita-5-star-refil-500gm-209858) | medium | Bournvita: best used within 12 months of manufacture; Horlicks 11 to 12 months (Flipkart). The flavoured milk bottles on this shelf keep less: set their own. |
| Tea, Coffee & Milk Drinks > Tea | `tea-coffee-milk-drinks-tea` | 365 | 1 year | no | [swiggy.com](https://www.swiggy.com/instamart/p/tata-tea-premium-black-tea-desh-ki-chai-unique-blend-crafted-for-chai-lovers-R48KK1ZMYO) | medium | Tata Tea Premium: 365 days from manufacture (Flipkart 12 months). |
| Vegetables & Fruits > Coriander & Others | `vegetables-fruits-coriander-others` | 4 | 4 days | **yes** | [masujournal.org](https://masujournal.org/store_file/archive/100-4-6-612-618.pdf) | low | Madras Agricultural Journal (TNAU): green coriander stays only 4 days at room temperature (20 days refrigerated in MAP). IIHR: leafy greens 2 days in commercial practice. Ginger and garlic keep longer: set their own. |
| Vegetables & Fruits > Flowers & Leaves | `vegetables-fruits-flowers-leaves` | 2 | 2 days | **yes** | [epubs.icar.org.in](https://epubs.icar.org.in/index.php/IJAgS/article/view/142634) | low | ICAR-IARI: loose marigold keeps 2.8 days unpacked at room temperature (4.8 shrink-wrapped); jasmine wilts sooner. Rounded down. |
| Vegetables & Fruits > Fresh Fruits | `vegetables-fruits-fresh-fruits` | 6 | 6 days | **yes** | [pmc.ncbi.nlm.nih.gov](https://pmc.ncbi.nlm.nih.gov/articles/PMC3551155) | low | Banana (the biggest seller): 6 to 10 days under tropical conditions. Apples and citrus keep longer: set their own. |
| Vegetables & Fruits > Fresh Vegetables | `vegetables-fruits-fresh-vegetables` | 5 | 5 days | **yes** | [iihr.res.in](https://iihr.res.in/taxonomy/term/510) | low | ICAR-IIHR: firm red-ripe tomato keeps 5 to 6 days at room temperature; TNAU: most fresh vegetables keep top quality only a few days (agritech.tnau.ac.in/postharvest/pht_vegetables_introd.html). Potato and onion keep much longer, leafy greens 2 days: set those products' own shelf life. |
| Vegetables & Fruits > Freshly Cut & Sprouts | `vegetables-fruits-freshly-cut-sprouts` | 6 | 6 days | **yes** | [api-dev.iihr.res.in](https://api-dev.iihr.res.in/sites/default/files/Post%20Harvest%20Technology.pdf) | low | ICAR-IIHR: fresh-cut vegetables 6 to 21 days at 8 C with its packing methods; untreated cut produce spoils sooner (fenugreek 4 days untreated). The low end is used. |
| Vegetables & Fruits > Frozen Veg | `vegetables-fruits-frozen-veg` | 365 | 1 year | no | [wdra.gov.in](https://wdra.gov.in/frozen-green-peas) | high | WDRA standard for frozen green peas: 12 months total shelf life at or below -18 C (Safal peas: 334 days on Swiggy Instamart, 12 months on Flipkart). |
| Vegetables & Fruits > Trusted Organics | `vegetables-fruits-trusted-organics` | 5 | 5 days | **yes** | [iihr.res.in](https://iihr.res.in/taxonomy/term/510) | low | As fresh vegetables (organic produce is the same produce): about 5 days at room temperature. |

## Left out (80 kinds): no row, never guessed

### Nothing perishable on the shelf (32)

Kitchenware, stationery, tools, accessories and the like do not go bad, so they have no typical shelf
life to look up:

- Bath & Body > Bath Accessories (`bath-body-bath-accessories`)
- Beauty & Cosmetics > Beauty Accessories (`beauty-cosmetics-beauty-accessories`)
- Beauty & Cosmetics > Bindi, Bangles & Others (`beauty-cosmetics-bindi-bangles-others`)
- Cleaners & Repellents > Cleaning Tools (`cleaners-repellents-cleaning-tools`)
- Cleaners & Repellents > Dishwashing Accessories (`cleaners-repellents-dishwashing-accessories`)
- Cleaners & Repellents > Garbage Bags (`cleaners-repellents-garbage-bags`)
- Feminine Hygiene > Period Panty (`feminine-hygiene-period-panty`)
- Hair > Appliances (`hair-appliances`)
- Hair > Hair Accessories (`hair-hair-accessories`)
- Kitchenware & Appliances > Barware (`kitchenware-appliances-barware`)
- Kitchenware & Appliances > Bottles & Flasks (`kitchenware-appliances-bottles-flasks`)
- Kitchenware & Appliances > Cookware & Sets (`kitchenware-appliances-cookware-sets`)
- Kitchenware & Appliances > Cutting & Chopping (`kitchenware-appliances-cutting-chopping`)
- Kitchenware & Appliances > Dining & Serveware (`kitchenware-appliances-dining-serveware`)
- Kitchenware & Appliances > Kitchen Accessories (`kitchenware-appliances-kitchen-accessories`)
- Kitchenware & Appliances > Kitchen Appliances (`kitchenware-appliances-kitchen-appliances`)
- Kitchenware & Appliances > Lunch Boxes (`kitchenware-appliances-lunch-boxes`)
- Kitchenware & Appliances > Mugs & Glasses (`kitchenware-appliances-mugs-glasses`)
- Kitchenware & Appliances > Storage & Containers (`kitchenware-appliances-storage-containers`)
- Kitchenware & Appliances > Tissues & Disposables (`kitchenware-appliances-tissues-disposables`)
- Paan Corner > Lighters (`paan-corner-lighters`)
- Skin & Face > Women’s Grooming (`skin-face-women-s-grooming`)
- Stationery & Games > Bags & School Needs (`stationery-games-bags-school-needs`)
- Stationery & Games > Books & Magazines (`stationery-games-books-magazines`)
- Stationery & Games > Children’s Books (`stationery-games-children-s-books`)
- Stationery & Games > Files & Office Needs (`stationery-games-files-office-needs`)
- Stationery & Games > Gift Wraps & Bags (`stationery-games-gift-wraps-bags`)
- Stationery & Games > Notebooks & Diaries (`stationery-games-notebooks-diaries`)
- Stationery & Games > Pens & Pencils (`stationery-games-pens-pencils`)
- Stationery & Games > Shoe Polish & Brush (`stationery-games-shoe-polish-brush`)
- Stationery & Games > Sports & Gym (`stationery-games-sports-gym`)
- Stationery & Games > Toys & Games (`stationery-games-toys-games`)

**To decide (owner):** the Console's "details missing" check (core.legal_details, 0109) asks every packed
product for a best before, so these products park as "details missing" until they get one. The Legal
Metrology (Packaged Commodities) Rules 2011, rule 6(1)(da) (added in 2017, from 1 Jan 2018), ask for a
best before or use by only on goods that may become unfit for human consumption after a time
([Lok Sabha reply](https://eparlib.nic.in/bitstream/123456789/705368/1/56003.pdf),
[summary](https://www.taxclue.in/blog/rule-6-packaged-commodities-rules-2011-date-of-manufacture-best-before-and-use-by/);
secondary sources, check the official text). Either don't ask these kinds for a best before, or type a
number for them in Settings.

### No good source found yet (48)

Searched with no figure good enough to load (mixed shelves, no Indian maker or seller figure, only
foreign or general guides, or a seller's figure that looked wrong), or not searched yet in this session.
Fill them in Settings, or a later research session adds them:

- Bakery & Biscuits > Baking Ingredients (`bakery-biscuits-baking-ingredients`)
- Bakery & Biscuits > Biscuit Gift Pack (`bakery-biscuits-biscuit-gift-pack`)
- Bath & Body > Bath & Beauty Gifts (`bath-body-bath-beauty-gifts`)
- Bath & Body > Body Treatment & Roll On (`bath-body-body-treatment-roll-on`)
- Bath & Body > Fragrance & Talc (`bath-body-fragrance-talc`)
- Beauty & Cosmetics > Bath & Beauty Gifts (`beauty-cosmetics-bath-beauty-gifts`)
- Beauty & Cosmetics > Blush & Highlighters (`beauty-cosmetics-blush-highlighters`)
- Beauty & Cosmetics > Cleansers & Toners (`beauty-cosmetics-cleansers-toners`)
- Beauty & Cosmetics > Nail Paints & Accessories (`beauty-cosmetics-nail-paints-accessories`)
- Chips & Namkeen > Nachos (`chips-namkeen-nachos`)
- Cleaners & Repellents > Floor Cleaners (`cleaners-repellents-floor-cleaners`)
- Cleaners & Repellents > Glass & Metal Cleaners (`cleaners-repellents-glass-metal-cleaners`)
- Cleaners & Repellents > Household Appliance Cleaners (`cleaners-repellents-household-appliance-cleaners`)
- Cleaners & Repellents > Laundry Additives (`cleaners-repellents-laundry-additives`)
- Cleaners & Repellents > Machine & Car Care (`cleaners-repellents-machine-car-care`)
- Cleaners & Repellents > Repellents & Disinfectants (`cleaners-repellents-repellents-disinfectants`)
- Cleaners & Repellents > Shoe Care (`cleaners-repellents-shoe-care`)
- Cleaners & Repellents > Toilet Cleaners (`cleaners-repellents-toilet-cleaners`)
- Drinks & Juices > Premium (`drinks-juices-premium`)
- Dry Fruits & Cereals > Dates (`dry-fruits-cereals-dates`)
- Dry Fruits & Cereals > Organic & Premium (`dry-fruits-cereals-organic-premium`)
- Dry Fruits & Cereals > Seeds (`dry-fruits-cereals-seeds`)
- Feminine Hygiene > Hair Removal (`feminine-hygiene-hair-removal`)
- Feminine Hygiene > Intimate Wash & Wipes (`feminine-hygiene-intimate-wash-wipes`)
- Feminine Hygiene > Mom Care (`feminine-hygiene-mom-care`)
- Feminine Hygiene > Period Pain Relief (`feminine-hygiene-period-pain-relief`)
- Hair > Hair Serums (`hair-hair-serums`)
- Hair > Hair Styling (`hair-hair-styling`)
- Ice Creams & More > Cakes & Others (`ice-creams-more-cakes-others`)
- Ice Creams & More > Gourmet (`ice-creams-more-gourmet`)
- Instant Food > Energy Bars (`instant-food-energy-bars`)
- Instant Food > Organic & Premium (`instant-food-organic-premium`)
- Paan Corner > Non-Tobacco Blends (`paan-corner-non-tobacco-blends`)
- Sauces & Spreads > Premium (`sauces-spreads-premium`)
- Skin & Face > Acne & Blackhead Fixers (`skin-face-acne-blackhead-fixers`)
- Skin & Face > Face Masks & Packs (`skin-face-face-masks-packs`)
- Skin & Face > Face Oil, Serum & Essence (`skin-face-face-oil-serum-essence`)
- Skin & Face > Lip & Eye Care (`skin-face-lip-eye-care`)
- Skin & Face > Men’s Grooming (`skin-face-men-s-grooming`)
- Skin & Face > Toners & Mists (`skin-face-toners-mists`)
- Stationery & Games > Arts & Crafts (`stationery-games-arts-crafts`)
- Stationery & Games > Glue & Tape (`stationery-games-glue-tape`)
- Sweets & Chocolates > Energy Bars (`sweets-chocolates-energy-bars`)
- Sweets & Chocolates > Premium (`sweets-chocolates-premium`)
- Tea, Coffee & Milk Drinks > Bags & Premixes (`tea-coffee-milk-drinks-bags-premixes`)
- Tea, Coffee & Milk Drinks > Premium (`tea-coffee-milk-drinks-premium`)
- Vegetables & Fruits > Exotics (`vegetables-fruits-exotics`)
- Vegetables & Fruits > Seasonal (`vegetables-fruits-seasonal`)

## Shelves that mix very different items

A kind has one number, so on these shelves some products should get their own shelf life (Console >
Products, the product's shelf life) so they are not treated as short-life, or as long-life, by mistake:

- **Milk** (2 days): the UHT and tetra packs keep about 180 days.
- **Lassi & Milkshakes** (180 days): chilled cup or pouch lassi and buttermilk keep about 7 days.
- **Coconut Water** (7 days, the fresh tender coconut): packed coconut water keeps about 9 months.
- **Idli & Dosa Batter** under Instant Food (7 days): the dry rava idli mixes keep months.
- **Fresh Vegetables** (5 days): potatoes and onions keep weeks; leafy greens 2 days.
- **Fresh Fruits** (6 days): apples and citrus keep longer.
- **Coriander & Others** (4 days): ginger and garlic keep longer.
- **Indian Sweets** (30 days, the pedas): tinned gulab jamun and soan papdi keep months.
- **Dips & Salad Dressings** (45 days, the hummus): bottled dressings keep about 4 months.
- **Gourmet Bakery** (3 days, the bread): the packed cookies keep months.
- **Popcorn** (90 days, ready to eat): microwave popcorn keeps about a year.
- **Organic** spices (1 year): the organic oils and ghee keep 6 to 9 months.
- **Milk Drinks** (1 year, the malt drinks): flavoured milk bottles keep less.

