# GST rates sheet: the catalogue on the rates since 22 Sep 2025

For your CA. Made on 26 Nov 2026. Since 22 Sep 2025 GST has four rates for goods: 0%, 5%, 18% and 40%
(12% and 28% are gone). Every product of the existing catalogue (`supabase/catalog/products`, the
sample catalogue of the test stack) now carries one of them.

**Every rate on this sheet is from memory**: none was checked against the rate notification or a CBIC
rate list. Each change says why and how sure it is (high, medium, low). Please check every row; the
low ones and the ones marked "the CA checks" first.

| | Products |
|---|---|
| In the catalogue | 1496 |
| 18% → 5% | 253 |
| 12% → 5% | 201 |
| 18% → 0% | 19 |
| 28% → 40% | 18 |
| 5% → 0% | 5 |
| 12% → 40% | 4 |
| new → 5% | 1 |
| Unchanged | 995 |
| Changed or kept with low confidence, or for you to decide | 87 |

How a correction gets in: change `tax_rate` of the product in `supabase/catalog/products/<shelf>.json`
(then `node scripts/catalog/build-seed.mjs`), and a migration carries it to the test system and
production, as migration 0106 does for this sheet. A rate other than 0, 5, 18 or 40 is refused
everywhere: the catalogue check, the images-v1 batch check, the database, Console > Products > Import CSV
and a shop's own listing.

The three pinned test products (Toor Dal, Toned Milk, Brown Bread) stay at 0%.

## For you to decide first

| Shelf | Product | Old | New | Why | Sure |
|---|---|---|---|---|---|
| Oil, Ghee & Masala | Sugar Free Sugar Substitute (300 pcs) | 18% | 18% | Sugar substitutes: not in the cuts as I recall them; the CA checks | low |
| Oil, Ghee & Masala | Equal Sugar Substitute (100 sachets) | 18% | 18% | Sugar substitutes: not in the cuts as I recall them; the CA checks | low |
| Dairy, Bread & Eggs | Rich's Whipping Topping (1 L) | 18% | 5% | Non-dairy whipping cream (food preparation, HSN 2106): 18% before, 5% now | low |
| Dairy, Bread & Eggs | Tropolite Whipping Topping (1 L) | 18% | 5% | Non-dairy whipping cream (food preparation, HSN 2106): 18% before, 5% now | low |
| Bakery & Biscuits | Urban Platter Sprinkles (100 g) | 18% | 5% | Sugar confectionery (HSN 1704): 18% before, 5% now | low |
| Kitchenware & Appliances | Milton Steel Water Bottle (1 pc) | 18% | 5% | Kitchen and table articles of steel, aluminium or wood (HSN 7323 / 7615 / 8215 / 4419): 18% before, 5% now | low |
| Kitchenware & Appliances | Prestige Vegetable Peeler (1 pc) | 18% | 5% | Kitchen and table articles of steel, aluminium or wood (HSN 7323 / 7615 / 8215 / 4419): 18% before, 5% now | low |
| Kitchenware & Appliances | Pigeon Grater (1 pc) | 18% | 5% | Kitchen and table articles of steel, aluminium or wood (HSN 7323 / 7615 / 8215 / 4419): 18% before, 5% now | low |
| Kitchenware & Appliances | Pigeon Steel Sieve (1 pc) | 18% | 5% | Kitchen and table articles of steel, aluminium or wood (HSN 7323 / 7615 / 8215 / 4419): 18% before, 5% now | low |
| Kitchenware & Appliances | Cello Steel Tumblers (6 pcs) | 18% | 5% | Kitchen and table articles of steel, aluminium or wood (HSN 7323 / 7615 / 8215 / 4419): 18% before, 5% now | low |
| Kitchenware & Appliances | Prestige Kadai (1 pc) | 18% | 5% | Kitchen and table articles of steel, aluminium or wood (HSN 7323 / 7615 / 8215 / 4419): 18% before, 5% now | low |
| Kitchenware & Appliances | Hawkins Tawa (1 pc) | 18% | 5% | Kitchen and table articles of steel, aluminium or wood (HSN 7323 / 7615 / 8215 / 4419): 18% before, 5% now | low |
| Kitchenware & Appliances | Prestige Pressure Cooker (1 pc) | 18% | 5% | Kitchen and table articles of steel, aluminium or wood (HSN 7323 / 7615 / 8215 / 4419): 18% before, 5% now | low |
| Kitchenware & Appliances | Hawkins Pressure Cooker (1 pc) | 18% | 5% | Kitchen and table articles of steel, aluminium or wood (HSN 7323 / 7615 / 8215 / 4419): 18% before, 5% now | low |
| Kitchenware & Appliances | Prestige Cookware Set (1 set) | 18% | 5% | Kitchen and table articles of steel, aluminium or wood (HSN 7323 / 7615 / 8215 / 4419): 18% before, 5% now | low |
| Kitchenware & Appliances | Vinod Steel Saucepan (1 pc) | 18% | 5% | Kitchen and table articles of steel, aluminium or wood (HSN 7323 / 7615 / 8215 / 4419): 18% before, 5% now | low |
| Kitchenware & Appliances | Milton Steel Storage Containers (Pack of 3) | 18% | 5% | Kitchen and table articles of steel, aluminium or wood (HSN 7323 / 7615 / 8215 / 4419): 18% before, 5% now | low |
| Kitchenware & Appliances | Borosil Cocktail Shaker (1 pc) | 18% | 5% | Kitchen and table articles of steel, aluminium or wood (HSN 7323 / 7615 / 8215 / 4419): 18% before, 5% now | low |
| Kitchenware & Appliances | Ocean Bar Measure (1 pc) | 18% | 5% | Kitchen and table articles of steel, aluminium or wood (HSN 7323 / 7615 / 8215 / 4419): 18% before, 5% now | low |
| Kitchenware & Appliances | Milton Steel Lunch Box (1 pc) | 18% | 5% | Kitchen and table articles of steel, aluminium or wood (HSN 7323 / 7615 / 8215 / 4419): 18% before, 5% now | low |
| Kitchenware & Appliances | Cello Insulated Lunch Box (1 pc) | 18% | 5% | Kitchen and table articles of steel, aluminium or wood (HSN 7323 / 7615 / 8215 / 4419): 18% before, 5% now | low |
| Kitchenware & Appliances | IKEA Chopping Board (1 pc) | 18% | 5% | Kitchen and table articles of steel, aluminium or wood (HSN 7323 / 7615 / 8215 / 4419): 18% before, 5% now | low |
| Kitchenware & Appliances | Vinod Steel Spoons (6 pcs) | 18% | 5% | Kitchen and table articles of steel, aluminium or wood (HSN 7323 / 7615 / 8215 / 4419): 18% before, 5% now | low |
| Kitchenware & Appliances | Borosil Cutlery Set (1 set) | 18% | 5% | Kitchen and table articles of steel, aluminium or wood (HSN 7323 / 7615 / 8215 / 4419): 18% before, 5% now | low |
| Chips & Namkeen | 4700BC Caramel Popcorn (60 g) | 18% | 5% | Ready or microwave popcorn (prepared cereal, HSN 1904 / 2008): 18% before, 5% now | low |
| Chips & Namkeen | ACT II Salted Ready-to-Eat Popcorn (60 g) | 18% | 5% | Ready or microwave popcorn (prepared cereal, HSN 1904 / 2008): 18% before, 5% now | low |
| Chips & Namkeen | ACT II Butter Microwave Popcorn (90 g) | 18% | 5% | Ready or microwave popcorn (prepared cereal, HSN 1904 / 2008): 18% before, 5% now | low |
| Chips & Namkeen | 4700BC Butter Microwave Popcorn (85 g) | 18% | 5% | Ready or microwave popcorn (prepared cereal, HSN 1904 / 2008): 18% before, 5% now | low |
| Chips & Namkeen | Local Caramel Popcorn (100 g) | 5% | 5% | Ready or microwave popcorn (prepared cereal, HSN 1904 / 2008): 5% | low |
| Drinks & Juices | Gatorade Sports Drink (500 ml) | 12% | 40% | Flavoured sports drink (other non-alcoholic beverages, HSN 2202 99): before 12%, 40% now | low |
| Drinks & Juices | Enerzal Electrolyte Drink (200 ml) | 12% | 40% | Flavoured sports drink (other non-alcoholic beverages, HSN 2202 99): before 12%, 40% now | low |
| Drinks & Juices | Lipton Lemon Iced Tea (350 ml) | 12% | 40% | Ready-to-drink iced tea with sugar (other non-alcoholic beverages, HSN 2202 99): 12% or 18% before, 40% now | low |
| Drinks & Juices | Nestea Lemon Iced Tea (350 ml) | 12% | 40% | Ready-to-drink iced tea with sugar (other non-alcoholic beverages, HSN 2202 99): 12% or 18% before, 40% now | low |
| Drinks & Juices | Rasna Orange Instant Drink Mix (500 g) | 18% | 5% | Powdered drink mix (food preparation, HSN 2106): 18% before, 5% now | low |
| Drinks & Juices | Tang Orange Instant Drink Mix (500 g) | 18% | 5% | Powdered drink mix (food preparation, HSN 2106): 18% before, 5% now | low |
| Tea, Coffee & Milk Drinks | Organic India Tulsi Tea (25 pcs) | 18% | 5% | Herbal infusions (HSN 0902 / 2106 / 1211): 18% before, 5% now | low |
| Tea, Coffee & Milk Drinks | Twinings Chamomile Herbal Tea (25 pcs) | 18% | 5% | Herbal infusions (HSN 0902 / 2106 / 1211): 18% before, 5% now | low |
| Tea, Coffee & Milk Drinks | Organic India Ginger Herbal Infusion (25 pcs) | 18% | 5% | Herbal infusions (HSN 0902 / 2106 / 1211): 18% before, 5% now | low |
| Tea, Coffee & Milk Drinks | Tea Trunk Hibiscus Herbal Infusion (50 g) | 18% | 5% | Herbal infusions (HSN 0902 / 2106 / 1211): 18% before, 5% now | low |
| Instant Food | Weikfield Jelly Crystals (90 g) | 18% | 5% | Jelly and dessert mix (HSN 2106): 18% before, 5% now | low |
| Instant Food | Gits Jelly Mix (100 g) | 18% | 5% | Jelly and dessert mix (HSN 2106): 18% before, 5% now | low |
| Paan Corner | Pass Pass Mouth Freshener (50 g) | 18% | 5% | Mouth freshener (food preparation, HSN 2106): 18% before, 5% now | low |
| Paan Corner | Chandan Mukhwas (200 g) | 18% | 5% | Mouth freshener (food preparation, HSN 2106): 18% before, 5% now | low |
| Paan Corner | Chandan Sweet Saunf (200 g) | 18% | 5% | Mouth freshener (food preparation, HSN 2106): 18% before, 5% now | low |
| Paan Corner | Pass Pass Sweet Saunf (100 g) | 18% | 5% | Mouth freshener (food preparation, HSN 2106): 18% before, 5% now | low |
| Paan Corner | Kattha (Catechu) (50 g) | 12% | 5% | Kattha (catechu, HSN 1404 / 3203): 12% before, 5% now | low |
| Bath & Body | Listerine Mouthwash (250 ml) | 18% | 18% | Mouthwash: not in the cuts as I recall them (only toothpaste, tooth powder and toothbrushes); the CA checks | low |
| Bath & Body | Colgate Plax Mouthwash (250 ml) | 18% | 18% | Mouthwash: not in the cuts as I recall them (only toothpaste, tooth powder and toothbrushes); the CA checks | low |
| Bath & Body | Oral-B Dental Floss (50 m) | 18% | 5% | Dental floss (oral hygiene, HSN 3306): 18% before, 5% now | low |
| Bath & Body | Colgate Dental Floss (25 m) | 18% | 5% | Dental floss (oral hygiene, HSN 3306): 18% before, 5% now | low |
| Bath & Body | Bombay Dyeing Bath Towel (1 pc) | 18% | 5% | Cotton bath towel (textile under Rs 2,500): 5% | low |
| Bath & Body | Trident Bath Towel (1 pc) | 18% | 5% | Cotton bath towel (textile under Rs 2,500): 5% | low |
| Hair | Godrej Nupur Henna (500 g) | 18% | 5% | Henna powder (mehendi, HSN 1404): 5% | low |
| Hair | Patanjali Henna Powder (100 g) | 18% | 5% | Henna powder (mehendi, HSN 1404): 5% | low |
| Hair | Vega Hair Brush (1 pc) | 18% | 5% | Combs, hair brushes, clips and the like (HSN 9603 / 9615): 18% before, 5% now | low |
| Hair | Alan Truman Hair Brush (1 pc) | 18% | 5% | Combs, hair brushes, clips and the like (HSN 9603 / 9615): 18% before, 5% now | low |
| Hair | Miniso Hair Scrunchies (Pack of 3) | 18% | 5% | Combs, hair brushes, clips and the like (HSN 9603 / 9615): 18% before, 5% now | low |
| Hair | Accessorize Hair Clips (Pack of 2) | 18% | 5% | Combs, hair brushes, clips and the like (HSN 9603 / 9615): 18% before, 5% now | low |
| Beauty & Cosmetics | Lakme Compact Powder (9 g) | 18% | 5% | Face powder, pressed (HSN 3304 91): 18% before, 5% now | low |
| Beauty & Cosmetics | Maybelline Compact Powder (8 g) | 18% | 5% | Face powder, pressed (HSN 3304 91): 18% before, 5% now | low |
| Beauty & Cosmetics | Metal Bangles (4 pcs) | 18% | 18% | Imitation jewellery is 3% GST, a rate the system does not take: kept at 18% for the CA to decide | low |
| Feminine Hygiene | Sirona Menstrual Cup (1 pc) | 18% | 5% | Menstrual cups: 12% or 18% before, 5% now | low |
| Feminine Hygiene | Pee Safe Menstrual Cup (1 pc) | 18% | 5% | Menstrual cups: 12% or 18% before, 5% now | low |
| Feminine Hygiene | HealthFab GoPadFree Period Underwear (1 pc) | 18% | 5% | Period underwear is clothing priced under Rs 2,500: 5% | low |
| Feminine Hygiene | Mahina Period Underwear (1 pc) | 18% | 5% | Period underwear is clothing priced under Rs 2,500: 5% | low |
| Feminine Hygiene | Sirona Heat Patches (Pack of 5) | 18% | 18% | Heat patches and hot water bags: not in the cuts as I recall them; the CA checks | low |
| Feminine Hygiene | Pee Safe Heat Patches (Pack of 5) | 18% | 18% | Heat patches and hot water bags: not in the cuts as I recall them; the CA checks | low |
| Feminine Hygiene | Flamingo Hot Water Bag (1 pc) | 18% | 18% | Heat patches and hot water bags: not in the cuts as I recall them; the CA checks | low |
| Feminine Hygiene | Tynor Hot Water Bag (1 pc) | 18% | 18% | Heat patches and hot water bags: not in the cuts as I recall them; the CA checks | low |
| Feminine Hygiene | Whisper Maternity Pads (20 pcs) | 18% | 0% | Maternity pads are sanitary towels (HSN 9619), exempt since 2018 (the old 18% was wrong) | low |
| Feminine Hygiene | Sirona Maternity Pads (10 pcs) | 18% | 0% | Maternity pads are sanitary towels (HSN 9619), exempt since 2018 (the old 18% was wrong) | low |
| Feminine Hygiene | Philips Avent Breast Pads (24 pcs) | 18% | 5% | Breast pads (HSN 9619, like baby napkins): 12% before, 5% now | low |
| Feminine Hygiene | Pigeon Breast Pads (36 pcs) | 18% | 5% | Breast pads (HSN 9619, like baby napkins): 12% before, 5% now | low |
| Stationery & Games | Funskool Ludo Board Game (1 set) | 18% | 5% | Toys, puzzles and board games (HSN 9503 / 9504): 12% before, 5% now | low |
| Stationery & Games | Hasbro Monopoly Board Game (1 set) | 18% | 5% | Toys, puzzles and board games (HSN 9503 / 9504): 12% before, 5% now | low |
| Stationery & Games | Lego Building Bricks Set (1 set) | 18% | 5% | Toys, puzzles and board games (HSN 9503 / 9504): 12% before, 5% now | low |
| Stationery & Games | Funskool Jigsaw Puzzle (1 set) | 18% | 5% | Toys, puzzles and board games (HSN 9503 / 9504): 12% before, 5% now | low |
| Stationery & Games | Decathlon Flying Disc (1 pc) | 18% | 5% | Toys, puzzles and board games (HSN 9503 / 9504): 12% before, 5% now | low |
| Stationery & Games | Funskool Play Ball (1 pc) | 18% | 5% | Toys, puzzles and board games (HSN 9503 / 9504): 12% before, 5% now | low |
| Stationery & Games | Camlin Geometry Box (1 set) | 18% | 5% | Geometry boxes and colour boxes: 12% before, 5% now | low |
| Stationery & Games | Classmate Geometry Box (1 set) | 18% | 5% | Geometry boxes and colour boxes: 12% before, 5% now | low |
| Stationery & Games | Camlin Watercolour Set (1 set) | 18% | 5% | Geometry boxes and colour boxes: 12% before, 5% now | low |
| Stationery & Games | Nivia Football (1 pc) | 18% | 5% | Sports goods (HSN 9506): 12% before, 5% now | low |
| Stationery & Games | Cosco Cricket Tennis Ball (Pack of 6) | 18% | 5% | Sports goods (HSN 9506): 12% before, 5% now | low |
| Stationery & Games | Decathlon Yoga Mat (1 pc) | 18% | 5% | Sports goods (HSN 9506): 12% before, 5% now | low |
| Stationery & Games | Strauss Resistance Bands (1 set) | 18% | 5% | Sports goods (HSN 9506): 12% before, 5% now | low |
| Stationery & Games | Decathlon Sweat Bands (Pack of 2) | 18% | 5% | Sports goods (HSN 9506): 12% before, 5% now | low |

## Changed

| Shelf | Product | Old | New | Why | Sure |
|---|---|---|---|---|---|
| Atta, Rice & Dal | Weikfield Corn Flour (500 g) | 12% | 5% | Corn flour is a starch (HSN 1108): 12% before, 5% now | medium |
| Atta, Rice & Dal | Brown & Polson Corn Flour (200 g) | 12% | 5% | Corn flour is a starch (HSN 1108): 12% before, 5% now | medium |
| Atta, Rice & Dal | Manna Multimillet Mix (500 g) | 12% | 5% | Packed millet flour mix (flour preparation): 12% before, 5% now | medium |
| Atta, Rice & Dal | Tata Soulfull Multimillet Mix (500 g) | 12% | 5% | Packed millet flour mix (flour preparation): 12% before, 5% now | medium |
| Atta, Rice & Dal | Manna Ragi Drink Mix (200 g) | 18% | 5% | Malt and flour drink mix (HSN 1901): 18% before, 5% now | medium |
| Atta, Rice & Dal | Slurrp Farm Ragi Drink Mix (200 g) | 18% | 5% | Malt and flour drink mix (HSN 1901): 18% before, 5% now | medium |
| Oil, Ghee & Masala | Amul Ghee (1 L) | 12% | 5% | Ghee (HSN 0405): 12% before, 5% now | high |
| Oil, Ghee & Masala | Gowardhan Ghee (1 L) | 12% | 5% | Ghee (HSN 0405): 12% before, 5% now | high |
| Oil, Ghee & Masala | Anveshan Bilona Ghee (500 ml) | 12% | 5% | Ghee (HSN 0405): 12% before, 5% now | high |
| Oil, Ghee & Masala | Two Brothers Organic Farms Bilona Ghee (500 ml) | 12% | 5% | Ghee (HSN 0405): 12% before, 5% now | high |
| Oil, Ghee & Masala | Amul Cow Ghee (1 L) | 12% | 5% | Ghee (HSN 0405): 12% before, 5% now | high |
| Oil, Ghee & Masala | Gowardhan Cow Ghee (1 L) | 12% | 5% | Ghee (HSN 0405): 12% before, 5% now | high |
| Oil, Ghee & Masala | Akshayakalpa A2 Cow Ghee (500 ml) | 12% | 5% | Ghee (HSN 0405): 12% before, 5% now | high |
| Oil, Ghee & Masala | Anveshan A2 Cow Ghee (500 ml) | 12% | 5% | Ghee (HSN 0405): 12% before, 5% now | high |
| Oil, Ghee & Masala | Dabur Hommade Ginger Garlic Paste (200 g) | 12% | 5% | Pastes, purees, gravy mixes and seasonings (HSN 2001 / 2002 / 2103): 12% or 18% before, 5% now | high |
| Oil, Ghee & Masala | Mother's Recipe Ginger Garlic Paste (300 g) | 12% | 5% | Pastes, purees, gravy mixes and seasonings (HSN 2001 / 2002 / 2103): 12% or 18% before, 5% now | high |
| Oil, Ghee & Masala | Kissan Tomato Puree (200 g) | 12% | 5% | Pastes, purees, gravy mixes and seasonings (HSN 2001 / 2002 / 2103): 12% or 18% before, 5% now | high |
| Oil, Ghee & Masala | Del Monte Tomato Puree (200 g) | 12% | 5% | Pastes, purees, gravy mixes and seasonings (HSN 2001 / 2002 / 2103): 12% or 18% before, 5% now | high |
| Oil, Ghee & Masala | Dabur Hommade Tamarind Paste (200 g) | 12% | 5% | Pastes, purees, gravy mixes and seasonings (HSN 2001 / 2002 / 2103): 12% or 18% before, 5% now | high |
| Oil, Ghee & Masala | Mother's Recipe Green Chilli Paste (200 g) | 12% | 5% | Pastes, purees, gravy mixes and seasonings (HSN 2001 / 2002 / 2103): 12% or 18% before, 5% now | high |
| Oil, Ghee & Masala | MTR Paneer Gravy Mix (100 g) | 18% | 5% | Pastes, purees, gravy mixes and seasonings (HSN 2001 / 2002 / 2103): 12% or 18% before, 5% now | high |
| Oil, Ghee & Masala | Gits Makhani Gravy Mix (100 g) | 18% | 5% | Pastes, purees, gravy mixes and seasonings (HSN 2001 / 2002 / 2103): 12% or 18% before, 5% now | high |
| Oil, Ghee & Masala | Keya Italian Seasoning (40 g) | 12% | 5% | Pastes, purees, gravy mixes and seasonings (HSN 2001 / 2002 / 2103): 12% or 18% before, 5% now | high |
| Oil, Ghee & Masala | Catch Mixed Herbs (20 g) | 12% | 5% | Pastes, purees, gravy mixes and seasonings (HSN 2001 / 2002 / 2103): 12% or 18% before, 5% now | high |
| Oil, Ghee & Masala | Akshayakalpa Cow Ghee (500 ml) | 12% | 5% | Ghee (HSN 0405): 12% before, 5% now | high |
| Dairy, Bread & Eggs | Amul UHT Milk (1 L) | 5% | 0% | UHT milk: 5% before, nil now | high |
| Dairy, Bread & Eggs | Mother Dairy UHT Milk (1 L) | 5% | 0% | UHT milk: 5% before, nil now | high |
| Dairy, Bread & Eggs | Yakult Probiotic Drink (5 x 65 ml) | 12% | 5% | Fermented milk drink and yogurt (HSN 0403): 12% before, 5% now | medium |
| Dairy, Bread & Eggs | Epigamia Probiotic Yogurt (90 g) | 12% | 5% | Fermented milk drink and yogurt (HSN 0403): 12% before, 5% now | medium |
| Dairy, Bread & Eggs | Amul Cheese Cubes (200 g) | 12% | 5% | Cheese and butter (HSN 0405 / 0406): 12% before, 5% now | high |
| Dairy, Bread & Eggs | Britannia Cheese Slices (200 g) | 12% | 5% | Cheese and butter (HSN 0405 / 0406): 12% before, 5% now | high |
| Dairy, Bread & Eggs | Amul Mozzarella Cheese (200 g) | 12% | 5% | Cheese and butter (HSN 0405 / 0406): 12% before, 5% now | high |
| Dairy, Bread & Eggs | Milky Mist Mozzarella Cheese (200 g) | 12% | 5% | Cheese and butter (HSN 0405 / 0406): 12% before, 5% now | high |
| Dairy, Bread & Eggs | Amul Butter (100 g) | 12% | 5% | Cheese and butter (HSN 0405 / 0406): 12% before, 5% now | high |
| Dairy, Bread & Eggs | Britannia Butter (100 g) | 12% | 5% | Cheese and butter (HSN 0405 / 0406): 12% before, 5% now | high |
| Dairy, Bread & Eggs | Nutralite Table Spread (200 g) | 12% | 5% | Cheese and butter (HSN 0405 / 0406): 12% before, 5% now | high |
| Dairy, Bread & Eggs | Amul Lite Spread (100 g) | 12% | 5% | Cheese and butter (HSN 0405 / 0406): 12% before, 5% now | high |
| Dairy, Bread & Eggs | Amul Paneer (200 g) | 5% | 0% | Packed and labelled paneer: 5% before, nil now | high |
| Dairy, Bread & Eggs | Milky Mist Paneer (200 g) | 5% | 0% | Packed and labelled paneer: 5% before, nil now | high |
| Dairy, Bread & Eggs | Sofit Soy Milk (1 L) | 12% | 5% | Soya and plant-based milk drinks: 12% or 18% before, 5% now | medium |
| Dairy, Bread & Eggs | Silk Soy Milk (1 L) | 12% | 5% | Soya and plant-based milk drinks: 12% or 18% before, 5% now | medium |
| Dairy, Bread & Eggs | Epigamia Almond Milk (1 L) | 12% | 5% | Soya and plant-based milk drinks: 12% or 18% before, 5% now | medium |
| Dairy, Bread & Eggs | Raw Pressery Almond Milk (1 L) | 12% | 5% | Soya and plant-based milk drinks: 12% or 18% before, 5% now | medium |
| Dairy, Bread & Eggs | Oatly Oat Drink (1 L) | 12% | 5% | Soya and plant-based milk drinks: 12% or 18% before, 5% now | medium |
| Dairy, Bread & Eggs | Alt Co. Oat Milk (1 L) | 12% | 5% | Soya and plant-based milk drinks: 12% or 18% before, 5% now | medium |
| Dairy, Bread & Eggs | Amul Milkshake (180 ml) | 12% | 5% | Milk-based drink (beverage containing milk): 12% before, 5% now | medium |
| Dairy, Bread & Eggs | Cavin's Chocolate Milkshake (180 ml) | 12% | 5% | Milk-based drink (beverage containing milk): 12% before, 5% now | medium |
| Dairy, Bread & Eggs | Rich's Whipping Topping (1 L) | 18% | 5% | Non-dairy whipping cream (food preparation, HSN 2106): 18% before, 5% now | low |
| Dairy, Bread & Eggs | Tropolite Whipping Topping (1 L) | 18% | 5% | Non-dairy whipping cream (food preparation, HSN 2106): 18% before, 5% now | low |
| Bakery & Biscuits | Britannia Good Day Butter Cookies (200 g) | 18% | 5% | Biscuits, cakes, pastries and rusks (HSN 1905): 18% before, 5% now | high |
| Bakery & Biscuits | Unibic Butter Cookies (150 g) | 18% | 5% | Biscuits, cakes, pastries and rusks (HSN 1905): 18% before, 5% now | high |
| Bakery & Biscuits | Parle Hide & Seek Chocolate Cookies (200 g) | 18% | 5% | Biscuits, cakes, pastries and rusks (HSN 1905): 18% before, 5% now | high |
| Bakery & Biscuits | Britannia Chocolate Cookies (200 g) | 18% | 5% | Biscuits, cakes, pastries and rusks (HSN 1905): 18% before, 5% now | high |
| Bakery & Biscuits | Britannia NutriChoice Oat Cookies (150 g) | 18% | 5% | Biscuits, cakes, pastries and rusks (HSN 1905): 18% before, 5% now | high |
| Bakery & Biscuits | Tata Soulfull Millet Cookies (150 g) | 18% | 5% | Biscuits, cakes, pastries and rusks (HSN 1905): 18% before, 5% now | high |
| Bakery & Biscuits | Britannia Treat Cream Biscuits (150 g) | 18% | 5% | Biscuits, cakes, pastries and rusks (HSN 1905): 18% before, 5% now | high |
| Bakery & Biscuits | Parle Sandwich Cream Biscuits (150 g) | 18% | 5% | Biscuits, cakes, pastries and rusks (HSN 1905): 18% before, 5% now | high |
| Bakery & Biscuits | Britannia Bourbon Cream Biscuits (150 g) | 18% | 5% | Biscuits, cakes, pastries and rusks (HSN 1905): 18% before, 5% now | high |
| Bakery & Biscuits | Sunfeast Dark Fantasy Filled Biscuits (75 g) | 18% | 5% | Biscuits, cakes, pastries and rusks (HSN 1905): 18% before, 5% now | high |
| Bakery & Biscuits | Britannia NutriChoice Digestive Biscuits (250 g) | 18% | 5% | Biscuits, cakes, pastries and rusks (HSN 1905): 18% before, 5% now | high |
| Bakery & Biscuits | McVitie's Digestive Biscuits (250 g) | 18% | 5% | Biscuits, cakes, pastries and rusks (HSN 1905): 18% before, 5% now | high |
| Bakery & Biscuits | Tata Soulfull Millet Biscuits (150 g) | 18% | 5% | Biscuits, cakes, pastries and rusks (HSN 1905): 18% before, 5% now | high |
| Bakery & Biscuits | Britannia Multigrain Biscuits (200 g) | 18% | 5% | Biscuits, cakes, pastries and rusks (HSN 1905): 18% before, 5% now | high |
| Bakery & Biscuits | Britannia 50-50 Salted Crackers (150 g) | 18% | 5% | Biscuits, cakes, pastries and rusks (HSN 1905): 18% before, 5% now | high |
| Bakery & Biscuits | Parle Krackjack Crackers (200 g) | 18% | 5% | Biscuits, cakes, pastries and rusks (HSN 1905): 18% before, 5% now | high |
| Bakery & Biscuits | Britannia 50-50 Sweet & Salty Biscuits (120 g) | 18% | 5% | Biscuits, cakes, pastries and rusks (HSN 1905): 18% before, 5% now | high |
| Bakery & Biscuits | Parle Sweet & Salty Biscuits (150 g) | 18% | 5% | Biscuits, cakes, pastries and rusks (HSN 1905): 18% before, 5% now | high |
| Bakery & Biscuits | Parle-G Glucose Biscuits (800 g) | 18% | 5% | Biscuits, cakes, pastries and rusks (HSN 1905): 18% before, 5% now | high |
| Bakery & Biscuits | Britannia Tiger Glucose Biscuits (500 g) | 18% | 5% | Biscuits, cakes, pastries and rusks (HSN 1905): 18% before, 5% now | high |
| Bakery & Biscuits | Britannia Marie Gold Biscuits (250 g) | 18% | 5% | Biscuits, cakes, pastries and rusks (HSN 1905): 18% before, 5% now | high |
| Bakery & Biscuits | Parle Marie Biscuits (250 g) | 18% | 5% | Biscuits, cakes, pastries and rusks (HSN 1905): 18% before, 5% now | high |
| Bakery & Biscuits | Nestle Munch Wafer Biscuits (Pack of 5) | 18% | 5% | Biscuits, cakes, pastries and rusks (HSN 1905): 18% before, 5% now | high |
| Bakery & Biscuits | KitKat Wafer Biscuits (Pack of 4) | 18% | 5% | Biscuits, cakes, pastries and rusks (HSN 1905): 18% before, 5% now | high |
| Bakery & Biscuits | Britannia Fruit Cake (250 g) | 18% | 5% | Biscuits, cakes, pastries and rusks (HSN 1905): 18% before, 5% now | high |
| Bakery & Biscuits | Monginis Chocolate Cake (200 g) | 18% | 5% | Biscuits, cakes, pastries and rusks (HSN 1905): 18% before, 5% now | high |
| Bakery & Biscuits | Britannia Swiss Roll (150 g) | 18% | 5% | Biscuits, cakes, pastries and rusks (HSN 1905): 18% before, 5% now | high |
| Bakery & Biscuits | Monginis Swiss Roll (200 g) | 18% | 5% | Biscuits, cakes, pastries and rusks (HSN 1905): 18% before, 5% now | high |
| Bakery & Biscuits | Monginis Chocolate Muffins (Pack of 4) | 18% | 5% | Biscuits, cakes, pastries and rusks (HSN 1905): 18% before, 5% now | high |
| Bakery & Biscuits | Britannia Chocolate Muffins (Pack of 6) | 18% | 5% | Biscuits, cakes, pastries and rusks (HSN 1905): 18% before, 5% now | high |
| Bakery & Biscuits | Weikfield Baking Powder (100 g) | 18% | 5% | Baking powder (HSN 2102): 18% before, 5% now | medium |
| Bakery & Biscuits | Blue Bird Baking Powder (100 g) | 18% | 5% | Baking powder (HSN 2102): 18% before, 5% now | medium |
| Bakery & Biscuits | Weikfield Cocoa Powder (50 g) | 18% | 5% | Cocoa powder (HSN 1805): 18% before, 5% now | medium |
| Bakery & Biscuits | Hershey's Cocoa Powder (225 g) | 18% | 5% | Cocoa powder (HSN 1805): 18% before, 5% now | medium |
| Bakery & Biscuits | Urban Platter Sprinkles (100 g) | 18% | 5% | Sugar confectionery (HSN 1704): 18% before, 5% now | low |
| Bakery & Biscuits | Weikfield Icing Sugar (100 g) | 18% | 5% | Icing sugar is sugar (HSN 1701): 5% | medium |
| Bakery & Biscuits | Pillsbury Cake Mix (285 g) | 18% | 5% | Flour-based mix (HSN 1901 / 2106): 18% before, 5% now | medium |
| Bakery & Biscuits | Betty Crocker Brownie Mix (500 g) | 18% | 5% | Flour-based mix (HSN 1901 / 2106): 18% before, 5% now | medium |
| Bakery & Biscuits | Theobroma Croissant (Pack of 2) | 18% | 5% | Biscuits, cakes, pastries and rusks (HSN 1905): 18% before, 5% now | high |
| Bakery & Biscuits | Unibic Choco Chip Cookies (150 g) | 18% | 5% | Biscuits, cakes, pastries and rusks (HSN 1905): 18% before, 5% now | high |
| Bakery & Biscuits | Theobroma Chocolate Chip Cookies (250 g) | 18% | 5% | Biscuits, cakes, pastries and rusks (HSN 1905): 18% before, 5% now | high |
| Bakery & Biscuits | Britannia Assorted Biscuits Gift Pack (400 g) | 18% | 5% | Biscuits, cakes, pastries and rusks (HSN 1905): 18% before, 5% now | high |
| Bakery & Biscuits | Parle Assorted Biscuits Gift Pack (400 g) | 18% | 5% | Biscuits, cakes, pastries and rusks (HSN 1905): 18% before, 5% now | high |
| Bakery & Biscuits | Unibic Cookie Hamper (500 g) | 18% | 5% | Biscuits, cakes, pastries and rusks (HSN 1905): 18% before, 5% now | high |
| Bakery & Biscuits | Theobroma Cookie Hamper (500 g) | 18% | 5% | Biscuits, cakes, pastries and rusks (HSN 1905): 18% before, 5% now | high |
| Dry Fruits & Cereals | Happilo California Almonds (500 g) | 12% | 5% | Dry fruits, nuts and dates (HSN 0801-0813 / 2008): 12% before, 5% now | high |
| Dry Fruits & Cereals | Farmley California Almonds (500 g) | 12% | 5% | Dry fruits, nuts and dates (HSN 0801-0813 / 2008): 12% before, 5% now | high |
| Dry Fruits & Cereals | Happilo Salted Pistachios (200 g) | 12% | 5% | Dry fruits, nuts and dates (HSN 0801-0813 / 2008): 12% before, 5% now | high |
| Dry Fruits & Cereals | Farmley Salted Pistachios (200 g) | 12% | 5% | Dry fruits, nuts and dates (HSN 0801-0813 / 2008): 12% before, 5% now | high |
| Dry Fruits & Cereals | Happilo Walnut Kernels (250 g) | 12% | 5% | Dry fruits, nuts and dates (HSN 0801-0813 / 2008): 12% before, 5% now | high |
| Dry Fruits & Cereals | Nutraj Walnut Kernels (250 g) | 12% | 5% | Dry fruits, nuts and dates (HSN 0801-0813 / 2008): 12% before, 5% now | high |
| Dry Fruits & Cereals | Happilo Dried Figs (200 g) | 12% | 5% | Dry fruits, nuts and dates (HSN 0801-0813 / 2008): 12% before, 5% now | high |
| Dry Fruits & Cereals | Farmley Dried Apricots (200 g) | 12% | 5% | Dry fruits, nuts and dates (HSN 0801-0813 / 2008): 12% before, 5% now | high |
| Dry Fruits & Cereals | Happilo Macadamia Nuts (200 g) | 12% | 5% | Dry fruits, nuts and dates (HSN 0801-0813 / 2008): 12% before, 5% now | high |
| Dry Fruits & Cereals | Happilo Pecan Nuts (200 g) | 12% | 5% | Dry fruits, nuts and dates (HSN 0801-0813 / 2008): 12% before, 5% now | high |
| Dry Fruits & Cereals | Happilo Hazelnuts (200 g) | 12% | 5% | Dry fruits, nuts and dates (HSN 0801-0813 / 2008): 12% before, 5% now | high |
| Dry Fruits & Cereals | Happilo Roasted Almonds (200 g) | 12% | 5% | Dry fruits, nuts and dates (HSN 0801-0813 / 2008): 12% before, 5% now | high |
| Dry Fruits & Cereals | Farmley Roasted Cashews (200 g) | 12% | 5% | Dry fruits, nuts and dates (HSN 0801-0813 / 2008): 12% before, 5% now | high |
| Dry Fruits & Cereals | Happilo Trail Mix (200 g) | 12% | 5% | Dry fruits, nuts and dates (HSN 0801-0813 / 2008): 12% before, 5% now | high |
| Dry Fruits & Cereals | Happilo Coated Nuts (150 g) | 12% | 5% | Dry fruits, nuts and dates (HSN 0801-0813 / 2008): 12% before, 5% now | high |
| Dry Fruits & Cereals | Farmley Coated Nuts (150 g) | 12% | 5% | Dry fruits, nuts and dates (HSN 0801-0813 / 2008): 12% before, 5% now | high |
| Dry Fruits & Cereals | Kellogg's Corn Flakes (475 g) | 18% | 5% | Corn flakes, muesli and other cereal preparations (HSN 1904): 18% before, 5% now | high |
| Dry Fruits & Cereals | Bagrry's Corn Flakes (500 g) | 18% | 5% | Corn flakes, muesli and other cereal preparations (HSN 1904): 18% before, 5% now | high |
| Dry Fruits & Cereals | Kellogg's Kids Cereal (300 g) | 18% | 5% | Corn flakes, muesli and other cereal preparations (HSN 1904): 18% before, 5% now | high |
| Dry Fruits & Cereals | Nestle Koko Krunch Kids Cereal (330 g) | 18% | 5% | Corn flakes, muesli and other cereal preparations (HSN 1904): 18% before, 5% now | high |
| Dry Fruits & Cereals | Kellogg's Chocos Cereal (375 g) | 18% | 5% | Corn flakes, muesli and other cereal preparations (HSN 1904): 18% before, 5% now | high |
| Dry Fruits & Cereals | Tata Soulfull Cereal Pillows (250 g) | 18% | 5% | Corn flakes, muesli and other cereal preparations (HSN 1904): 18% before, 5% now | high |
| Dry Fruits & Cereals | Bagrry's Muesli (500 g) | 18% | 5% | Corn flakes, muesli and other cereal preparations (HSN 1904): 18% before, 5% now | high |
| Dry Fruits & Cereals | Kellogg's Muesli (500 g) | 18% | 5% | Corn flakes, muesli and other cereal preparations (HSN 1904): 18% before, 5% now | high |
| Dry Fruits & Cereals | Yoga Bar Granola (400 g) | 18% | 5% | Corn flakes, muesli and other cereal preparations (HSN 1904): 18% before, 5% now | high |
| Dry Fruits & Cereals | True Elements Granola (400 g) | 18% | 5% | Corn flakes, muesli and other cereal preparations (HSN 1904): 18% before, 5% now | high |
| Dry Fruits & Cereals | Saffola Masala Oats (500 g) | 12% | 5% | Flavoured oats (cereal preparation): 12% before, 5% now | medium |
| Dry Fruits & Cereals | Quaker Masala Oats (500 g) | 12% | 5% | Flavoured oats (cereal preparation): 12% before, 5% now | medium |
| Dry Fruits & Cereals | Lion Dates Whole Dates (500 g) | 12% | 5% | Dry fruits, nuts and dates (HSN 0801-0813 / 2008): 12% before, 5% now | high |
| Dry Fruits & Cereals | Date Crown Whole Dates (500 g) | 12% | 5% | Dry fruits, nuts and dates (HSN 0801-0813 / 2008): 12% before, 5% now | high |
| Dry Fruits & Cereals | Lion Dates Seedless Dates (500 g) | 12% | 5% | Dry fruits, nuts and dates (HSN 0801-0813 / 2008): 12% before, 5% now | high |
| Dry Fruits & Cereals | Date Crown Seedless Dates (250 g) | 12% | 5% | Dry fruits, nuts and dates (HSN 0801-0813 / 2008): 12% before, 5% now | high |
| Dry Fruits & Cereals | True Elements Seed Mix (250 g) | 12% | 5% | Roasted seed mix (HSN 2008): 12% before, 5% now | medium |
| Dry Fruits & Cereals | Yoga Bar Seed Mix (200 g) | 12% | 5% | Roasted seed mix (HSN 2008): 12% before, 5% now | medium |
| Dry Fruits & Cereals | Bambino Vermicelli (400 g) | 12% | 5% | Vermicelli is pasta (HSN 1902): 12% before, 5% now | high |
| Dry Fruits & Cereals | MTR Vermicelli (440 g) | 12% | 5% | Vermicelli is pasta (HSN 1902): 12% before, 5% now | high |
| Dry Fruits & Cereals | MTR Semiya Payasam Mix (180 g) | 18% | 5% | Flour-based mix (HSN 1901 / 2106): 18% before, 5% now | medium |
| Dry Fruits & Cereals | Bambino Semiya Kheer Mix (160 g) | 18% | 5% | Flour-based mix (HSN 1901 / 2106): 18% before, 5% now | medium |
| Dry Fruits & Cereals | 24 Mantra Organic Almonds (250 g) | 12% | 5% | Dry fruits, nuts and dates (HSN 0801-0813 / 2008): 12% before, 5% now | high |
| Dry Fruits & Cereals | Organic Tattva Almonds (200 g) | 12% | 5% | Dry fruits, nuts and dates (HSN 0801-0813 / 2008): 12% before, 5% now | high |
| Dry Fruits & Cereals | Happilo Dry Fruits Gift Box (500 g) | 12% | 5% | Dry fruits, nuts and dates (HSN 0801-0813 / 2008): 12% before, 5% now | high |
| Dry Fruits & Cereals | Farmley Dry Fruits Gift Box (400 g) | 12% | 5% | Dry fruits, nuts and dates (HSN 0801-0813 / 2008): 12% before, 5% now | high |
| Dry Fruits & Cereals | Happilo Nut Hamper (1 pc) | 12% | 5% | Dry fruits, nuts and dates (HSN 0801-0813 / 2008): 12% before, 5% now | high |
| Dry Fruits & Cereals | Farmley Nut Hamper (1 pc) | 12% | 5% | Dry fruits, nuts and dates (HSN 0801-0813 / 2008): 12% before, 5% now | high |
| Chicken, Meat & Fish | Yummiez Chicken Nuggets (400 g) | 12% | 5% | Sausages and prepared meat (HSN 1601 / 1602): 12% before, 5% now | high |
| Chicken, Meat & Fish | ITC Master Chef Chicken Nuggets (400 g) | 12% | 5% | Sausages and prepared meat (HSN 1601 / 1602): 12% before, 5% now | high |
| Chicken, Meat & Fish | Licious Chicken Seekh Kebab (250 g) | 12% | 5% | Sausages and prepared meat (HSN 1601 / 1602): 12% before, 5% now | high |
| Chicken, Meat & Fish | ITC Master Chef Chicken Seekh Kebab (300 g) | 12% | 5% | Sausages and prepared meat (HSN 1601 / 1602): 12% before, 5% now | high |
| Chicken, Meat & Fish | ITC Master Chef Fish Fingers (300 g) | 12% | 5% | Sausages and prepared meat (HSN 1601 / 1602): 12% before, 5% now | high |
| Chicken, Meat & Fish | Sumeru Fish Fingers (300 g) | 12% | 5% | Sausages and prepared meat (HSN 1601 / 1602): 12% before, 5% now | high |
| Chicken, Meat & Fish | Prasuma Chicken Sausages (250 g) | 12% | 5% | Sausages and prepared meat (HSN 1601 / 1602): 12% before, 5% now | high |
| Chicken, Meat & Fish | Meatzza Chicken Sausages (250 g) | 12% | 5% | Sausages and prepared meat (HSN 1601 / 1602): 12% before, 5% now | high |
| Chicken, Meat & Fish | Prasuma Chicken Salami (200 g) | 12% | 5% | Sausages and prepared meat (HSN 1601 / 1602): 12% before, 5% now | high |
| Chicken, Meat & Fish | Meatzza Chicken Salami (200 g) | 12% | 5% | Sausages and prepared meat (HSN 1601 / 1602): 12% before, 5% now | high |
| Chicken, Meat & Fish | Prasuma Ham (200 g) | 12% | 5% | Sausages and prepared meat (HSN 1601 / 1602): 12% before, 5% now | high |
| Chicken, Meat & Fish | Meatzza Ham (200 g) | 12% | 5% | Sausages and prepared meat (HSN 1601 / 1602): 12% before, 5% now | high |
| Kitchenware & Appliances | Milton Steel Water Bottle (1 pc) | 18% | 5% | Kitchen and table articles of steel, aluminium or wood (HSN 7323 / 7615 / 8215 / 4419): 18% before, 5% now | low |
| Kitchenware & Appliances | Prestige Vegetable Peeler (1 pc) | 18% | 5% | Kitchen and table articles of steel, aluminium or wood (HSN 7323 / 7615 / 8215 / 4419): 18% before, 5% now | low |
| Kitchenware & Appliances | Pigeon Grater (1 pc) | 18% | 5% | Kitchen and table articles of steel, aluminium or wood (HSN 7323 / 7615 / 8215 / 4419): 18% before, 5% now | low |
| Kitchenware & Appliances | Pigeon Steel Sieve (1 pc) | 18% | 5% | Kitchen and table articles of steel, aluminium or wood (HSN 7323 / 7615 / 8215 / 4419): 18% before, 5% now | low |
| Kitchenware & Appliances | Cello Steel Tumblers (6 pcs) | 18% | 5% | Kitchen and table articles of steel, aluminium or wood (HSN 7323 / 7615 / 8215 / 4419): 18% before, 5% now | low |
| Kitchenware & Appliances | Prestige Kadai (1 pc) | 18% | 5% | Kitchen and table articles of steel, aluminium or wood (HSN 7323 / 7615 / 8215 / 4419): 18% before, 5% now | low |
| Kitchenware & Appliances | Hawkins Tawa (1 pc) | 18% | 5% | Kitchen and table articles of steel, aluminium or wood (HSN 7323 / 7615 / 8215 / 4419): 18% before, 5% now | low |
| Kitchenware & Appliances | Prestige Pressure Cooker (1 pc) | 18% | 5% | Kitchen and table articles of steel, aluminium or wood (HSN 7323 / 7615 / 8215 / 4419): 18% before, 5% now | low |
| Kitchenware & Appliances | Hawkins Pressure Cooker (1 pc) | 18% | 5% | Kitchen and table articles of steel, aluminium or wood (HSN 7323 / 7615 / 8215 / 4419): 18% before, 5% now | low |
| Kitchenware & Appliances | Prestige Cookware Set (1 set) | 18% | 5% | Kitchen and table articles of steel, aluminium or wood (HSN 7323 / 7615 / 8215 / 4419): 18% before, 5% now | low |
| Kitchenware & Appliances | Vinod Steel Saucepan (1 pc) | 18% | 5% | Kitchen and table articles of steel, aluminium or wood (HSN 7323 / 7615 / 8215 / 4419): 18% before, 5% now | low |
| Kitchenware & Appliances | Milton Steel Storage Containers (Pack of 3) | 18% | 5% | Kitchen and table articles of steel, aluminium or wood (HSN 7323 / 7615 / 8215 / 4419): 18% before, 5% now | low |
| Kitchenware & Appliances | Borosil Cocktail Shaker (1 pc) | 18% | 5% | Kitchen and table articles of steel, aluminium or wood (HSN 7323 / 7615 / 8215 / 4419): 18% before, 5% now | low |
| Kitchenware & Appliances | Ocean Bar Measure (1 pc) | 18% | 5% | Kitchen and table articles of steel, aluminium or wood (HSN 7323 / 7615 / 8215 / 4419): 18% before, 5% now | low |
| Kitchenware & Appliances | Milton Steel Lunch Box (1 pc) | 18% | 5% | Kitchen and table articles of steel, aluminium or wood (HSN 7323 / 7615 / 8215 / 4419): 18% before, 5% now | low |
| Kitchenware & Appliances | Cello Insulated Lunch Box (1 pc) | 18% | 5% | Kitchen and table articles of steel, aluminium or wood (HSN 7323 / 7615 / 8215 / 4419): 18% before, 5% now | low |
| Kitchenware & Appliances | IKEA Chopping Board (1 pc) | 18% | 5% | Kitchen and table articles of steel, aluminium or wood (HSN 7323 / 7615 / 8215 / 4419): 18% before, 5% now | low |
| Kitchenware & Appliances | Vinod Steel Spoons (6 pcs) | 18% | 5% | Kitchen and table articles of steel, aluminium or wood (HSN 7323 / 7615 / 8215 / 4419): 18% before, 5% now | low |
| Kitchenware & Appliances | Borosil Cutlery Set (1 set) | 18% | 5% | Kitchen and table articles of steel, aluminium or wood (HSN 7323 / 7615 / 8215 / 4419): 18% before, 5% now | low |
| Chips & Namkeen | Lay's Salted Potato Chips (52 g) | 12% | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 12% before, 5% now | high |
| Chips & Namkeen | Bingo! Salted Potato Chips (52 g) | 12% | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 12% before, 5% now | high |
| Chips & Namkeen | Haldiram's Banana Chips (200 g) | 12% | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 12% before, 5% now | high |
| Chips & Namkeen | A1 Chips Banana Chips (200 g) | 12% | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 12% before, 5% now | high |
| Chips & Namkeen | Kurkure Masala Corn Snack (90 g) | 12% | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 12% before, 5% now | high |
| Chips & Namkeen | Bingo! Masala Corn Snack (90 g) | 12% | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 12% before, 5% now | high |
| Chips & Namkeen | Haldiram's Aloo Bhujia (400 g) | 12% | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 12% before, 5% now | high |
| Chips & Namkeen | Bikaji Bikaneri Bhujia (400 g) | 12% | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 12% before, 5% now | high |
| Chips & Namkeen | Haldiram's Navratan Mixture (400 g) | 12% | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 12% before, 5% now | high |
| Chips & Namkeen | Bikaji Navratan Mixture (400 g) | 12% | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 12% before, 5% now | high |
| Chips & Namkeen | Haldiram's Ratlami Sev (200 g) | 12% | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 12% before, 5% now | high |
| Chips & Namkeen | Bikaji Ratlami Sev (200 g) | 12% | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 12% before, 5% now | high |
| Chips & Namkeen | Haldiram's Moong Dal (200 g) | 12% | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 12% before, 5% now | high |
| Chips & Namkeen | Bikaji Moong Dal (200 g) | 12% | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 12% before, 5% now | high |
| Chips & Namkeen | MTR Murukku (200 g) | 12% | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 12% before, 5% now | high |
| Chips & Namkeen | A1 Chips Murukku (200 g) | 12% | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 12% before, 5% now | high |
| Chips & Namkeen | Doritos Cheese Tortilla Chips (80 g) | 12% | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 12% before, 5% now | high |
| Chips & Namkeen | Cornitos Salted Tortilla Chips (150 g) | 12% | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 12% before, 5% now | high |
| Chips & Namkeen | Cornitos Nacho Chips with Salsa Dip (Pack of 2) | 12% | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 12% before, 5% now | high |
| Chips & Namkeen | Doritos Nacho Chips with Cheese Dip (Pack of 2) | 12% | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 12% before, 5% now | high |
| Chips & Namkeen | Farmley Roasted Makhana (80 g) | 12% | 5% | Roasted makhana snack: 12% before, 5% now | medium |
| Chips & Namkeen | Happilo Roasted Makhana (75 g) | 12% | 5% | Roasted makhana snack: 12% before, 5% now | medium |
| Chips & Namkeen | RiteBite Max Protein Chips (60 g) | 12% | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 12% before, 5% now | high |
| Chips & Namkeen | Tata Soulfull Millet Puffs (60 g) | 12% | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 12% before, 5% now | high |
| Chips & Namkeen | Farmley Trail Mix (200 g) | 12% | 5% | Roasted nuts and nut mixes (HSN 2008): 12% before, 5% now | medium |
| Chips & Namkeen | Yoga Bar Trail Mix (150 g) | 12% | 5% | Roasted nuts and nut mixes (HSN 2008): 12% before, 5% now | medium |
| Chips & Namkeen | 4700BC Caramel Popcorn (60 g) | 18% | 5% | Ready or microwave popcorn (prepared cereal, HSN 1904 / 2008): 18% before, 5% now | low |
| Chips & Namkeen | ACT II Salted Ready-to-Eat Popcorn (60 g) | 18% | 5% | Ready or microwave popcorn (prepared cereal, HSN 1904 / 2008): 18% before, 5% now | low |
| Chips & Namkeen | ACT II Butter Microwave Popcorn (90 g) | 18% | 5% | Ready or microwave popcorn (prepared cereal, HSN 1904 / 2008): 18% before, 5% now | low |
| Chips & Namkeen | 4700BC Butter Microwave Popcorn (85 g) | 18% | 5% | Ready or microwave popcorn (prepared cereal, HSN 1904 / 2008): 18% before, 5% now | low |
| Chips & Namkeen | Pringles Potato Crisps (107 g) | 12% | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 12% before, 5% now | high |
| Chips & Namkeen | Cornitos Kettle Cooked Potato Chips (125 g) | 12% | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 12% before, 5% now | high |
| Chips & Namkeen | Happilo Chilli Roasted Nuts (150 g) | 12% | 5% | Roasted nuts and nut mixes (HSN 2008): 12% before, 5% now | medium |
| Chips & Namkeen | Farmley Chilli Roasted Nuts (150 g) | 12% | 5% | Roasted nuts and nut mixes (HSN 2008): 12% before, 5% now | medium |
| Chips & Namkeen | Haldiram's Namkeen Gift Pack (1 kg) | 12% | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 12% before, 5% now | high |
| Chips & Namkeen | Bikaji Namkeen Gift Pack (1 kg) | 12% | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 12% before, 5% now | high |
| Chips & Namkeen | Farmley Snack Combo (Pack of 3) | 12% | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 12% before, 5% now | high |
| Chips & Namkeen | Happilo Snack Combo (Pack of 3) | 12% | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 12% before, 5% now | high |
| Chips & Namkeen | Local Plain Khakhra (250 g) | 5% | 0% | Khakhra: 5% before, nil now | high |
| Sweets & Chocolates | Cadbury Dairy Milk Chocolate (50 g) | 18% | 5% | Chocolates and sugar confectionery (HSN 1704 / 1806): 18% before, 5% now | high |
| Sweets & Chocolates | Nestle Milk Chocolate (50 g) | 18% | 5% | Chocolates and sugar confectionery (HSN 1704 / 1806): 18% before, 5% now | high |
| Sweets & Chocolates | KitKat Wafer Chocolate Bar (38 g) | 18% | 5% | Chocolates and sugar confectionery (HSN 1704 / 1806): 18% before, 5% now | high |
| Sweets & Chocolates | Munch Wafer Chocolate Bar (38 g) | 18% | 5% | Chocolates and sugar confectionery (HSN 1704 / 1806): 18% before, 5% now | high |
| Sweets & Chocolates | Cadbury Bournville Dark Chocolate (80 g) | 18% | 5% | Chocolates and sugar confectionery (HSN 1704 / 1806): 18% before, 5% now | high |
| Sweets & Chocolates | Amul Dark Chocolate (150 g) | 18% | 5% | Chocolates and sugar confectionery (HSN 1704 / 1806): 18% before, 5% now | high |
| Sweets & Chocolates | Kinder Joy Chocolate with Toy (20 g) | 18% | 5% | Chocolates and sugar confectionery (HSN 1704 / 1806): 18% before, 5% now | high |
| Sweets & Chocolates | Cadbury Gems Chocolate Candies (18 g) | 18% | 5% | Chocolates and sugar confectionery (HSN 1704 / 1806): 18% before, 5% now | high |
| Sweets & Chocolates | Cadbury Assorted Chocolate Share Pack (200 g) | 18% | 5% | Chocolates and sugar confectionery (HSN 1704 / 1806): 18% before, 5% now | high |
| Sweets & Chocolates | Nestle Mini Chocolate Share Pack (200 g) | 18% | 5% | Chocolates and sugar confectionery (HSN 1704 / 1806): 18% before, 5% now | high |
| Sweets & Chocolates | Cadbury Chocolate Family Pack (Pack of 5) | 18% | 5% | Chocolates and sugar confectionery (HSN 1704 / 1806): 18% before, 5% now | high |
| Sweets & Chocolates | KitKat Family Pack (Pack of 6) | 18% | 5% | Chocolates and sugar confectionery (HSN 1704 / 1806): 18% before, 5% now | high |
| Sweets & Chocolates | Cadbury Celebrations Chocolate Gift Box (200 g) | 18% | 5% | Chocolates and sugar confectionery (HSN 1704 / 1806): 18% before, 5% now | high |
| Sweets & Chocolates | Ferrero Rocher Chocolate Gift Box (24 pcs) | 18% | 5% | Chocolates and sugar confectionery (HSN 1704 / 1806): 18% before, 5% now | high |
| Sweets & Chocolates | Cadbury Festive Chocolate Hamper (1 pack) | 18% | 5% | Chocolates and sugar confectionery (HSN 1704 / 1806): 18% before, 5% now | high |
| Sweets & Chocolates | Ferrero Festive Chocolate Hamper (1 pack) | 18% | 5% | Chocolates and sugar confectionery (HSN 1704 / 1806): 18% before, 5% now | high |
| Sweets & Chocolates | Alpenliebe Hard Candy (Pack of 50) | 18% | 5% | Sugar confectionery, candies and gum (HSN 1704): 18% before, 5% now | medium |
| Sweets & Chocolates | Pulse Hard Candy (Pack of 50) | 18% | 5% | Sugar confectionery, candies and gum (HSN 1704): 18% before, 5% now | medium |
| Sweets & Chocolates | Center Fresh Chewing Gum (20 pcs) | 18% | 5% | Sugar confectionery, candies and gum (HSN 1704): 18% before, 5% now | medium |
| Sweets & Chocolates | Orbit Chewing Gum (Pack of 5) | 18% | 5% | Sugar confectionery, candies and gum (HSN 1704): 18% before, 5% now | medium |
| Sweets & Chocolates | Mentos Mints (Pack of 4) | 18% | 5% | Sugar confectionery, candies and gum (HSN 1704): 18% before, 5% now | medium |
| Sweets & Chocolates | Tic Tac Mints (Pack of 4) | 18% | 5% | Sugar confectionery, candies and gum (HSN 1704): 18% before, 5% now | medium |
| Sweets & Chocolates | Lindt Chocolate Truffles (200 g) | 18% | 5% | Chocolates and sugar confectionery (HSN 1704 / 1806): 18% before, 5% now | high |
| Sweets & Chocolates | Ferrero Rocher Pralines (16 pcs) | 18% | 5% | Chocolates and sugar confectionery (HSN 1704 / 1806): 18% before, 5% now | high |
| Sweets & Chocolates | Smoor Gourmet Confectionery Box (1 pack) | 18% | 5% | Chocolates and sugar confectionery (HSN 1704 / 1806): 18% before, 5% now | high |
| Sweets & Chocolates | Fabelle Gourmet Confectionery Box (1 pack) | 18% | 5% | Chocolates and sugar confectionery (HSN 1704 / 1806): 18% before, 5% now | high |
| Sweets & Chocolates | RiteBite Max Protein Bar (70 g) | 18% | 5% | Cereal, protein and energy bars (HSN 1904 / 2106): 18% before, 5% now | medium |
| Sweets & Chocolates | Yoga Bar Protein Bar (60 g) | 18% | 5% | Cereal, protein and energy bars (HSN 1904 / 2106): 18% before, 5% now | medium |
| Sweets & Chocolates | Yoga Bar Energy Bar (Pack of 6) | 18% | 5% | Cereal, protein and energy bars (HSN 1904 / 2106): 18% before, 5% now | medium |
| Sweets & Chocolates | Nature Valley Cereal Bar (Pack of 6) | 18% | 5% | Cereal, protein and energy bars (HSN 1904 / 2106): 18% before, 5% now | medium |
| Sweets & Chocolates | Hershey's Chocolate Syrup (623 g) | 18% | 5% | Chocolate and dessert syrups (HSN 1806 / 2106): 18% before, 5% now | medium |
| Sweets & Chocolates | Mapro Dessert Syrup (500 ml) | 18% | 5% | Chocolate and dessert syrups (HSN 1806 / 2106): 18% before, 5% now | medium |
| Drinks & Juices | Coca-Cola Soft Drink (750 ml) | 28% | 40% | Aerated drink with sugar or sweetener (HSN 2202 10): 28% plus cess before, 40% now | high |
| Drinks & Juices | Pepsi Soft Drink (750 ml) | 28% | 40% | Aerated drink with sugar or sweetener (HSN 2202 10): 28% plus cess before, 40% now | high |
| Drinks & Juices | Sprite Lemon-Lime Soft Drink (750 ml) | 28% | 40% | Aerated drink with sugar or sweetener (HSN 2202 10): 28% plus cess before, 40% now | high |
| Drinks & Juices | 7UP Lemon-Lime Soft Drink (750 ml) | 28% | 40% | Aerated drink with sugar or sweetener (HSN 2202 10): 28% plus cess before, 40% now | high |
| Drinks & Juices | Fanta Orange Soft Drink (750 ml) | 28% | 40% | Aerated drink with sugar or sweetener (HSN 2202 10): 28% plus cess before, 40% now | high |
| Drinks & Juices | Mirinda Orange Soft Drink (750 ml) | 28% | 40% | Aerated drink with sugar or sweetener (HSN 2202 10): 28% plus cess before, 40% now | high |
| Drinks & Juices | Real Mixed Fruit Juice (1 L) | 12% | 5% | Fruit juice and fruit-pulp drinks (HSN 2009 / 2202 99): 12% before, 5% now | high |
| Drinks & Juices | Tropicana Orange Juice (1 L) | 12% | 5% | Fruit juice and fruit-pulp drinks (HSN 2009 / 2202 99): 12% before, 5% now | high |
| Drinks & Juices | Real Guava Juice (1 L) | 12% | 5% | Fruit juice and fruit-pulp drinks (HSN 2009 / 2202 99): 12% before, 5% now | high |
| Drinks & Juices | B Natural Guava Juice (1 L) | 12% | 5% | Fruit juice and fruit-pulp drinks (HSN 2009 / 2202 99): 12% before, 5% now | high |
| Drinks & Juices | Coca-Cola Zero Sugar Soft Drink (300 ml) | 28% | 40% | Aerated drink with sugar or sweetener (HSN 2202 10): 28% plus cess before, 40% now | high |
| Drinks & Juices | Pepsi Black Soft Drink (300 ml) | 28% | 40% | Aerated drink with sugar or sweetener (HSN 2202 10): 28% plus cess before, 40% now | high |
| Drinks & Juices | Sprite Zero Soft Drink (300 ml) | 28% | 40% | Aerated drink with sugar or sweetener (HSN 2202 10): 28% plus cess before, 40% now | high |
| Drinks & Juices | Schweppes Zero Tonic Water (300 ml) | 28% | 40% | Tonic water is a sweetened, flavoured aerated water (HSN 2202 10): 28% plus cess before, 40% now | high |
| Drinks & Juices | Red Bull Energy Drink (250 ml) | 28% | 40% | Caffeinated energy drink: 28% plus cess before, 40% now | high |
| Drinks & Juices | Monster Energy Drink (350 ml) | 28% | 40% | Caffeinated energy drink: 28% plus cess before, 40% now | high |
| Drinks & Juices | Coca-Cola Soft Drink (300 ml) | 28% | 40% | Aerated drink with sugar or sweetener (HSN 2202 10): 28% plus cess before, 40% now | high |
| Drinks & Juices | Pepsi Soft Drink (300 ml) | 28% | 40% | Aerated drink with sugar or sweetener (HSN 2202 10): 28% plus cess before, 40% now | high |
| Drinks & Juices | Gatorade Sports Drink (500 ml) | 12% | 40% | Flavoured sports drink (other non-alcoholic beverages, HSN 2202 99): before 12%, 40% now | low |
| Drinks & Juices | Enerzal Electrolyte Drink (200 ml) | 12% | 40% | Flavoured sports drink (other non-alcoholic beverages, HSN 2202 99): before 12%, 40% now | low |
| Drinks & Juices | Paper Boat Coconut Water (200 ml) | 12% | 5% | Packed tender coconut water: 12% before, 5% now | medium |
| Drinks & Juices | Raw Pressery Coconut Water (200 ml) | 12% | 5% | Packed tender coconut water: 12% before, 5% now | medium |
| Drinks & Juices | Kinley Club Soda (750 ml) | 18% | 5% | Aerated or mineral water without sugar or flavour (HSN 2201): 18% before, 5% now | medium |
| Drinks & Juices | Schweppes Soda Water (750 ml) | 18% | 5% | Aerated or mineral water without sugar or flavour (HSN 2201): 18% before, 5% now | medium |
| Drinks & Juices | Schweppes Tonic Water (300 ml) | 28% | 40% | Tonic water is a sweetened, flavoured aerated water (HSN 2202 10): 28% plus cess before, 40% now | high |
| Drinks & Juices | Sepoy & Co Tonic Water (200 ml) | 28% | 40% | Tonic water is a sweetened, flavoured aerated water (HSN 2202 10): 28% plus cess before, 40% now | high |
| Drinks & Juices | Bisleri Packaged Drinking Water (1 L) | 18% | 5% | Packaged drinking water (HSN 2201): 18% before, 5% now | medium |
| Drinks & Juices | Kinley Packaged Drinking Water (1 L) | 18% | 5% | Packaged drinking water (HSN 2201): 18% before, 5% now | medium |
| Drinks & Juices | Perrier Sparkling Mineral Water (330 ml) | 18% | 5% | Aerated or mineral water without sugar or flavour (HSN 2201): 18% before, 5% now | medium |
| Drinks & Juices | Schweppes Sparkling Water (300 ml) | 18% | 5% | Aerated or mineral water without sugar or flavour (HSN 2201): 18% before, 5% now | medium |
| Drinks & Juices | Maaza Mango Drink (600 ml) | 12% | 5% | Fruit juice and fruit-pulp drinks (HSN 2009 / 2202 99): 12% before, 5% now | high |
| Drinks & Juices | Slice Mango Drink (600 ml) | 12% | 5% | Fruit juice and fruit-pulp drinks (HSN 2009 / 2202 99): 12% before, 5% now | high |
| Drinks & Juices | B Natural Mango Juice (1 L) | 12% | 5% | Fruit juice and fruit-pulp drinks (HSN 2009 / 2202 99): 12% before, 5% now | high |
| Drinks & Juices | Real Mango Juice (1 L) | 12% | 5% | Fruit juice and fruit-pulp drinks (HSN 2009 / 2202 99): 12% before, 5% now | high |
| Drinks & Juices | Nescafe Cold Coffee (180 ml) | 12% | 5% | Milk-based cold coffee (beverage containing milk): 12% before, 5% now | medium |
| Drinks & Juices | Starbucks Ready-to-Drink Cold Coffee (200 ml) | 12% | 5% | Milk-based cold coffee (beverage containing milk): 12% before, 5% now | medium |
| Drinks & Juices | Lipton Lemon Iced Tea (350 ml) | 12% | 40% | Ready-to-drink iced tea with sugar (other non-alcoholic beverages, HSN 2202 99): 12% or 18% before, 40% now | low |
| Drinks & Juices | Nestea Lemon Iced Tea (350 ml) | 12% | 40% | Ready-to-drink iced tea with sugar (other non-alcoholic beverages, HSN 2202 99): 12% or 18% before, 40% now | low |
| Drinks & Juices | Paper Boat Coconut Water (1 L) | 12% | 5% | Packed tender coconut water: 12% before, 5% now | medium |
| Drinks & Juices | Raw Pressery Coconut Water (1 L) | 12% | 5% | Packed tender coconut water: 12% before, 5% now | medium |
| Drinks & Juices | Rasna Orange Instant Drink Mix (500 g) | 18% | 5% | Powdered drink mix (food preparation, HSN 2106): 18% before, 5% now | low |
| Drinks & Juices | Tang Orange Instant Drink Mix (500 g) | 18% | 5% | Powdered drink mix (food preparation, HSN 2106): 18% before, 5% now | low |
| Drinks & Juices | Hamdard Rooh Afza Sharbat (750 ml) | 12% | 5% | Sharbat and fruit syrup (HSN 2106): 12% before, 5% now | medium |
| Drinks & Juices | Mapro Kokum Syrup (750 ml) | 12% | 5% | Sharbat and fruit syrup (HSN 2106): 12% before, 5% now | medium |
| Drinks & Juices | Raw Pressery Cold-Pressed Juice (250 ml) | 12% | 5% | Fruit juice and fruit-pulp drinks (HSN 2009 / 2202 99): 12% before, 5% now | high |
| Drinks & Juices | Paper Boat Fruit Juice Blend (250 ml) | 12% | 5% | Fruit juice and fruit-pulp drinks (HSN 2009 / 2202 99): 12% before, 5% now | high |
| Drinks & Juices | Svami Tonic Water (250 ml) | 28% | 40% | Tonic water is a sweetened, flavoured aerated water (HSN 2202 10): 28% plus cess before, 40% now | high |
| Drinks & Juices | Sepoy & Co Tonic Water (4 x 200 ml) | 28% | 40% | Tonic water is a sweetened, flavoured aerated water (HSN 2202 10): 28% plus cess before, 40% now | high |
| Drinks & Juices | Real Juice Assorted Gift Pack (4 x 1 L) | 12% | 5% | Fruit juice and fruit-pulp drinks (HSN 2009 / 2202 99): 12% before, 5% now | high |
| Drinks & Juices | Tropicana Juice Assorted Gift Pack (4 x 1 L) | 12% | 5% | Fruit juice and fruit-pulp drinks (HSN 2009 / 2202 99): 12% before, 5% now | high |
| Drinks & Juices | Starbucks Cold Coffee Gift Pack (4 x 200 ml) | 12% | 5% | Milk-based cold coffee (beverage containing milk): 12% before, 5% now | medium |
| Drinks & Juices | Nescafe Cold Coffee Gift Pack (6 x 180 ml) | 12% | 5% | Milk-based cold coffee (beverage containing milk): 12% before, 5% now | medium |
| Drinks & Juices | Electral ORS Powder (1 sachet) | new | 5% | New size (26 Nov 2026: Electral ORS sold as one sachet and as a box of 10); oral rehydration salts are a medicine (HSN 3004): 5% | medium |
| Drinks & Juices | Electral ORS Powder (Pack of 10) | 12% | 5% | Oral rehydration salts are a medicine (HSN 3004): 12% before, 5% now | medium |
| Tea, Coffee & Milk Drinks | Nescafe Instant Coffee (100 g) | 18% | 5% | Instant coffee and tea or coffee premixes (HSN 2101): 18% before, 5% now | high |
| Tea, Coffee & Milk Drinks | Bru Instant Coffee (100 g) | 18% | 5% | Instant coffee and tea or coffee premixes (HSN 2101): 18% before, 5% now | high |
| Tea, Coffee & Milk Drinks | Cadbury Hot Chocolate Mix (200 g) | 18% | 5% | Hot chocolate mix (HSN 1806): 18% before, 5% now | high |
| Tea, Coffee & Milk Drinks | Hershey's Hot Chocolate Mix (250 g) | 18% | 5% | Hot chocolate mix (HSN 1806): 18% before, 5% now | high |
| Tea, Coffee & Milk Drinks | Weikfield Cocoa Powder (150 g) | 18% | 5% | Cocoa powder (HSN 1805): 18% before, 5% now | medium |
| Tea, Coffee & Milk Drinks | Bournvita Chocolate Malt Drink Mix (500 g) | 18% | 5% | Malt and nutrition drink powders (HSN 1901 / 2106): 18% before, 5% now | medium |
| Tea, Coffee & Milk Drinks | Horlicks Malt Drink Mix (500 g) | 18% | 5% | Malt and nutrition drink powders (HSN 1901 / 2106): 18% before, 5% now | medium |
| Tea, Coffee & Milk Drinks | Amul Flavoured Milk (200 ml) | 12% | 5% | Flavoured milk (beverage containing milk): 12% before, 5% now | high |
| Tea, Coffee & Milk Drinks | Heritage Flavoured Milk (200 ml) | 12% | 5% | Flavoured milk (beverage containing milk): 12% before, 5% now | high |
| Tea, Coffee & Milk Drinks | Ensure Nutrition Drink Powder (400 g) | 18% | 5% | Malt and nutrition drink powders (HSN 1901 / 2106): 18% before, 5% now | medium |
| Tea, Coffee & Milk Drinks | PediaSure Nutrition Drink Powder (400 g) | 18% | 5% | Malt and nutrition drink powders (HSN 1901 / 2106): 18% before, 5% now | medium |
| Tea, Coffee & Milk Drinks | Nescafe Coffee Premix (10 sachets) | 18% | 5% | Instant coffee and tea or coffee premixes (HSN 2101): 18% before, 5% now | high |
| Tea, Coffee & Milk Drinks | Bru Coffee Premix (10 sachets) | 18% | 5% | Instant coffee and tea or coffee premixes (HSN 2101): 18% before, 5% now | high |
| Tea, Coffee & Milk Drinks | Girnar Masala Chai Premix (10 sachets) | 18% | 5% | Instant coffee and tea or coffee premixes (HSN 2101): 18% before, 5% now | high |
| Tea, Coffee & Milk Drinks | Wagh Bakri Masala Chai Premix (10 sachets) | 18% | 5% | Instant coffee and tea or coffee premixes (HSN 2101): 18% before, 5% now | high |
| Tea, Coffee & Milk Drinks | Organic India Tulsi Tea (25 pcs) | 18% | 5% | Herbal infusions (HSN 0902 / 2106 / 1211): 18% before, 5% now | low |
| Tea, Coffee & Milk Drinks | Twinings Chamomile Herbal Tea (25 pcs) | 18% | 5% | Herbal infusions (HSN 0902 / 2106 / 1211): 18% before, 5% now | low |
| Tea, Coffee & Milk Drinks | Organic India Ginger Herbal Infusion (25 pcs) | 18% | 5% | Herbal infusions (HSN 0902 / 2106 / 1211): 18% before, 5% now | low |
| Tea, Coffee & Milk Drinks | Tea Trunk Hibiscus Herbal Infusion (50 g) | 18% | 5% | Herbal infusions (HSN 0902 / 2106 / 1211): 18% before, 5% now | low |
| Instant Food | Maggi Masala Instant Noodles (280 g) | 18% | 5% | Instant and ready food: noodles, pasta, soups, frozen snacks and mixes (HSN 1902 / 2004 / 2104 / 2106): 12% or 18% before, 5% now | high |
| Instant Food | Sunfeast YiPPee! Masala Instant Noodles (280 g) | 18% | 5% | Instant and ready food: noodles, pasta, soups, frozen snacks and mixes (HSN 1902 / 2004 / 2104 / 2106): 12% or 18% before, 5% now | high |
| Instant Food | Samyang Spicy Ramen (140 g) | 18% | 5% | Instant and ready food: noodles, pasta, soups, frozen snacks and mixes (HSN 1902 / 2004 / 2104 / 2106): 12% or 18% before, 5% now | high |
| Instant Food | Nongshim Spicy Ramen (120 g) | 18% | 5% | Instant and ready food: noodles, pasta, soups, frozen snacks and mixes (HSN 1902 / 2004 / 2104 / 2106): 12% or 18% before, 5% now | high |
| Instant Food | Ching's Secret Hakka Noodles (150 g) | 12% | 5% | Instant and ready food: noodles, pasta, soups, frozen snacks and mixes (HSN 1902 / 2004 / 2104 / 2106): 12% or 18% before, 5% now | high |
| Instant Food | Keya Hakka Noodles (150 g) | 12% | 5% | Instant and ready food: noodles, pasta, soups, frozen snacks and mixes (HSN 1902 / 2004 / 2104 / 2106): 12% or 18% before, 5% now | high |
| Instant Food | McCain French Fries (750 g) | 12% | 5% | Instant and ready food: noodles, pasta, soups, frozen snacks and mixes (HSN 1902 / 2004 / 2104 / 2106): 12% or 18% before, 5% now | high |
| Instant Food | ITC Master Chef French Fries (400 g) | 12% | 5% | Instant and ready food: noodles, pasta, soups, frozen snacks and mixes (HSN 1902 / 2004 / 2104 / 2106): 12% or 18% before, 5% now | high |
| Instant Food | McCain Veg Nuggets (400 g) | 12% | 5% | Instant and ready food: noodles, pasta, soups, frozen snacks and mixes (HSN 1902 / 2004 / 2104 / 2106): 12% or 18% before, 5% now | high |
| Instant Food | ITC Master Chef Veg Nuggets (400 g) | 12% | 5% | Instant and ready food: noodles, pasta, soups, frozen snacks and mixes (HSN 1902 / 2004 / 2104 / 2106): 12% or 18% before, 5% now | high |
| Instant Food | Prasuma Veg Momos (Pack of 10) | 12% | 5% | Instant and ready food: noodles, pasta, soups, frozen snacks and mixes (HSN 1902 / 2004 / 2104 / 2106): 12% or 18% before, 5% now | high |
| Instant Food | Licious Veg Momos (Pack of 10) | 12% | 5% | Instant and ready food: noodles, pasta, soups, frozen snacks and mixes (HSN 1902 / 2004 / 2104 / 2106): 12% or 18% before, 5% now | high |
| Instant Food | Del Monte Penne Pasta (500 g) | 12% | 5% | Instant and ready food: noodles, pasta, soups, frozen snacks and mixes (HSN 1902 / 2004 / 2104 / 2106): 12% or 18% before, 5% now | high |
| Instant Food | Bambino Macaroni Pasta (500 g) | 12% | 5% | Instant and ready food: noodles, pasta, soups, frozen snacks and mixes (HSN 1902 / 2004 / 2104 / 2106): 12% or 18% before, 5% now | high |
| Instant Food | Maggi Pazzta Instant Pasta (64 g) | 18% | 5% | Instant and ready food: noodles, pasta, soups, frozen snacks and mixes (HSN 1902 / 2004 / 2104 / 2106): 12% or 18% before, 5% now | high |
| Instant Food | Sunfeast Pasta Treat Instant Pasta (70 g) | 18% | 5% | Instant and ready food: noodles, pasta, soups, frozen snacks and mixes (HSN 1902 / 2004 / 2104 / 2106): 12% or 18% before, 5% now | high |
| Instant Food | Knorr Tomato Soup Mix (53 g) | 18% | 5% | Instant and ready food: noodles, pasta, soups, frozen snacks and mixes (HSN 1902 / 2004 / 2104 / 2106): 12% or 18% before, 5% now | high |
| Instant Food | Maggi Tomato Soup Mix (50 g) | 18% | 5% | Instant and ready food: noodles, pasta, soups, frozen snacks and mixes (HSN 1902 / 2004 / 2104 / 2106): 12% or 18% before, 5% now | high |
| Instant Food | Knorr Ready Vegetable Soup (300 ml) | 18% | 5% | Instant and ready food: noodles, pasta, soups, frozen snacks and mixes (HSN 1902 / 2004 / 2104 / 2106): 12% or 18% before, 5% now | high |
| Instant Food | Campbell's Ready Vegetable Soup (305 g) | 18% | 5% | Instant and ready food: noodles, pasta, soups, frozen snacks and mixes (HSN 1902 / 2004 / 2104 / 2106): 12% or 18% before, 5% now | high |
| Instant Food | MTR Ready to Eat Dal Makhani (300 g) | 12% | 5% | Instant and ready food: noodles, pasta, soups, frozen snacks and mixes (HSN 1902 / 2004 / 2104 / 2106): 12% or 18% before, 5% now | high |
| Instant Food | Haldiram's Ready to Eat Dal Makhani (300 g) | 12% | 5% | Instant and ready food: noodles, pasta, soups, frozen snacks and mixes (HSN 1902 / 2004 / 2104 / 2106): 12% or 18% before, 5% now | high |
| Instant Food | MTR Instant Upma Mix (180 g) | 18% | 5% | Flour-based mix (HSN 1901 / 2106): 18% before, 5% now | medium |
| Instant Food | Gits Instant Upma Mix (200 g) | 18% | 5% | Flour-based mix (HSN 1901 / 2106): 18% before, 5% now | medium |
| Instant Food | Kitchens of India Veg Biryani (250 g) | 12% | 5% | Instant and ready food: noodles, pasta, soups, frozen snacks and mixes (HSN 1902 / 2004 / 2104 / 2106): 12% or 18% before, 5% now | high |
| Instant Food | Haldiram's Veg Biryani (250 g) | 12% | 5% | Instant and ready food: noodles, pasta, soups, frozen snacks and mixes (HSN 1902 / 2004 / 2104 / 2106): 12% or 18% before, 5% now | high |
| Instant Food | MTR Rava Idli Mix (500 g) | 18% | 5% | Flour-based mix (HSN 1901 / 2106): 18% before, 5% now | medium |
| Instant Food | Gits Rava Idli Mix (500 g) | 18% | 5% | Flour-based mix (HSN 1901 / 2106): 18% before, 5% now | medium |
| Instant Food | Gits Gulab Jamun Mix (200 g) | 18% | 5% | Flour-based mix (HSN 1901 / 2106): 18% before, 5% now | medium |
| Instant Food | MTR Gulab Jamun Mix (175 g) | 18% | 5% | Flour-based mix (HSN 1901 / 2106): 18% before, 5% now | medium |
| Instant Food | Betty Crocker Chocolate Cake Mix (475 g) | 18% | 5% | Flour-based mix (HSN 1901 / 2106): 18% before, 5% now | medium |
| Instant Food | Pillsbury Chocolate Cake Mix (285 g) | 18% | 5% | Flour-based mix (HSN 1901 / 2106): 18% before, 5% now | medium |
| Instant Food | Weikfield Jelly Crystals (90 g) | 18% | 5% | Jelly and dessert mix (HSN 2106): 18% before, 5% now | low |
| Instant Food | Gits Jelly Mix (100 g) | 18% | 5% | Jelly and dessert mix (HSN 2106): 18% before, 5% now | low |
| Instant Food | Slurrp Farm Millet Noodles (192 g) | 12% | 5% | Instant and ready food: noodles, pasta, soups, frozen snacks and mixes (HSN 1902 / 2004 / 2104 / 2106): 12% or 18% before, 5% now | high |
| Instant Food | 24 Mantra Organic Wholegrain Pasta (500 g) | 12% | 5% | Instant and ready food: noodles, pasta, soups, frozen snacks and mixes (HSN 1902 / 2004 / 2104 / 2106): 12% or 18% before, 5% now | high |
| Instant Food | Koka Ramen Meal Kit (Pack of 4) | 18% | 5% | Instant and ready food: noodles, pasta, soups, frozen snacks and mixes (HSN 1902 / 2004 / 2104 / 2106): 12% or 18% before, 5% now | high |
| Instant Food | Samyang Ramen Meal Kit (Pack of 5) | 18% | 5% | Instant and ready food: noodles, pasta, soups, frozen snacks and mixes (HSN 1902 / 2004 / 2104 / 2106): 12% or 18% before, 5% now | high |
| Sauces & Spreads | Kissan Tomato Ketchup (950 g) | 12% | 5% | Sauces, ketchup, pickles, jams and spreads (HSN 2001 / 2007 / 2008 / 2103): 12% before, 5% now | high |
| Sauces & Spreads | Maggi Tomato Ketchup (1 kg) | 12% | 5% | Sauces, ketchup, pickles, jams and spreads (HSN 2001 / 2007 / 2008 / 2103): 12% before, 5% now | high |
| Sauces & Spreads | Kissan Mixed Fruit Jam (500 g) | 12% | 5% | Sauces, ketchup, pickles, jams and spreads (HSN 2001 / 2007 / 2008 / 2103): 12% before, 5% now | high |
| Sauces & Spreads | Mapro Mixed Fruit Jam (500 g) | 12% | 5% | Sauces, ketchup, pickles, jams and spreads (HSN 2001 / 2007 / 2008 / 2103): 12% before, 5% now | high |
| Sauces & Spreads | Nutella Hazelnut Cocoa Spread (350 g) | 18% | 5% | Chocolate spread (HSN 1806): 18% before, 5% now | high |
| Sauces & Spreads | Hershey's Chocolate Spread (350 g) | 18% | 5% | Chocolate spread (HSN 1806): 18% before, 5% now | high |
| Sauces & Spreads | St Dalfour Orange Marmalade (284 g) | 12% | 5% | Sauces, ketchup, pickles, jams and spreads (HSN 2001 / 2007 / 2008 / 2103): 12% before, 5% now | high |
| Sauces & Spreads | Bonne Maman Orange Marmalade (370 g) | 12% | 5% | Sauces, ketchup, pickles, jams and spreads (HSN 2001 / 2007 / 2008 / 2103): 12% before, 5% now | high |
| Sauces & Spreads | Veeba Eggless Mayonnaise (250 g) | 12% | 5% | Sauces, ketchup, pickles, jams and spreads (HSN 2001 / 2007 / 2008 / 2103): 12% before, 5% now | high |
| Sauces & Spreads | FunFoods Eggless Mayonnaise (275 g) | 12% | 5% | Sauces, ketchup, pickles, jams and spreads (HSN 2001 / 2007 / 2008 / 2103): 12% before, 5% now | high |
| Sauces & Spreads | Veeba Tandoori Mayonnaise (250 g) | 12% | 5% | Sauces, ketchup, pickles, jams and spreads (HSN 2001 / 2007 / 2008 / 2103): 12% before, 5% now | high |
| Sauces & Spreads | FunFoods Tandoori Mayonnaise (245 g) | 12% | 5% | Sauces, ketchup, pickles, jams and spreads (HSN 2001 / 2007 / 2008 / 2103): 12% before, 5% now | high |
| Sauces & Spreads | Mother's Recipe Mango Pickle (500 g) | 12% | 5% | Sauces, ketchup, pickles, jams and spreads (HSN 2001 / 2007 / 2008 / 2103): 12% before, 5% now | high |
| Sauces & Spreads | Priya Mango Pickle (300 g) | 12% | 5% | Sauces, ketchup, pickles, jams and spreads (HSN 2001 / 2007 / 2008 / 2103): 12% before, 5% now | high |
| Sauces & Spreads | Priya Tomato Chutney (300 g) | 12% | 5% | Sauces, ketchup, pickles, jams and spreads (HSN 2001 / 2007 / 2008 / 2103): 12% before, 5% now | high |
| Sauces & Spreads | Mother's Recipe Tamarind Chutney (250 g) | 12% | 5% | Sauces, ketchup, pickles, jams and spreads (HSN 2001 / 2007 / 2008 / 2103): 12% before, 5% now | high |
| Sauces & Spreads | Priya Gunpowder Podi (100 g) | 12% | 5% | Sauces, ketchup, pickles, jams and spreads (HSN 2001 / 2007 / 2008 / 2103): 12% before, 5% now | high |
| Sauces & Spreads | MTR Chutney Podi (200 g) | 12% | 5% | Sauces, ketchup, pickles, jams and spreads (HSN 2001 / 2007 / 2008 / 2103): 12% before, 5% now | high |
| Sauces & Spreads | Pintola Creamy Peanut Butter (350 g) | 12% | 5% | Sauces, ketchup, pickles, jams and spreads (HSN 2001 / 2007 / 2008 / 2103): 12% before, 5% now | high |
| Sauces & Spreads | Alpino Creamy Peanut Butter (400 g) | 12% | 5% | Sauces, ketchup, pickles, jams and spreads (HSN 2001 / 2007 / 2008 / 2103): 12% before, 5% now | high |
| Sauces & Spreads | Pintola Chocolate Peanut Butter (350 g) | 12% | 5% | Sauces, ketchup, pickles, jams and spreads (HSN 2001 / 2007 / 2008 / 2103): 12% before, 5% now | high |
| Sauces & Spreads | Alpino Chocolate Peanut Butter (400 g) | 12% | 5% | Sauces, ketchup, pickles, jams and spreads (HSN 2001 / 2007 / 2008 / 2103): 12% before, 5% now | high |
| Sauces & Spreads | Ching's Secret Dark Soy Sauce (200 ml) | 12% | 5% | Sauces, ketchup, pickles, jams and spreads (HSN 2001 / 2007 / 2008 / 2103): 12% before, 5% now | high |
| Sauces & Spreads | Kikkoman Soy Sauce (150 ml) | 12% | 5% | Sauces, ketchup, pickles, jams and spreads (HSN 2001 / 2007 / 2008 / 2103): 12% before, 5% now | high |
| Sauces & Spreads | Tabasco Hot Sauce (60 ml) | 12% | 5% | Sauces, ketchup, pickles, jams and spreads (HSN 2001 / 2007 / 2008 / 2103): 12% before, 5% now | high |
| Sauces & Spreads | Veeba Sriracha Sauce (320 g) | 12% | 5% | Sauces, ketchup, pickles, jams and spreads (HSN 2001 / 2007 / 2008 / 2103): 12% before, 5% now | high |
| Sauces & Spreads | Lee Kum Kee Oyster Sauce (255 g) | 12% | 5% | Sauces, ketchup, pickles, jams and spreads (HSN 2001 / 2007 / 2008 / 2103): 12% before, 5% now | high |
| Sauces & Spreads | Kikkoman Teriyaki Sauce (250 ml) | 12% | 5% | Sauces, ketchup, pickles, jams and spreads (HSN 2001 / 2007 / 2008 / 2103): 12% before, 5% now | high |
| Sauces & Spreads | Veeba Thousand Island Dressing (300 g) | 12% | 5% | Sauces, ketchup, pickles, jams and spreads (HSN 2001 / 2007 / 2008 / 2103): 12% before, 5% now | high |
| Sauces & Spreads | Del Monte Thousand Island Dressing (300 g) | 12% | 5% | Sauces, ketchup, pickles, jams and spreads (HSN 2001 / 2007 / 2008 / 2103): 12% before, 5% now | high |
| Sauces & Spreads | Veeba Cheese Dip (300 g) | 12% | 5% | Sauces, ketchup, pickles, jams and spreads (HSN 2001 / 2007 / 2008 / 2103): 12% before, 5% now | high |
| Sauces & Spreads | Wingreens Farms Hummus (150 g) | 12% | 5% | Sauces, ketchup, pickles, jams and spreads (HSN 2001 / 2007 / 2008 / 2103): 12% before, 5% now | high |
| Sauces & Spreads | Del Monte Tomato Basil Pasta Sauce (400 g) | 12% | 5% | Sauces, ketchup, pickles, jams and spreads (HSN 2001 / 2007 / 2008 / 2103): 12% before, 5% now | high |
| Sauces & Spreads | Barilla Arrabbiata Pasta Sauce (400 g) | 12% | 5% | Sauces, ketchup, pickles, jams and spreads (HSN 2001 / 2007 / 2008 / 2103): 12% before, 5% now | high |
| Sauces & Spreads | Kitchens of India Makhani Gravy Base (100 g) | 12% | 5% | Sauces, ketchup, pickles, jams and spreads (HSN 2001 / 2007 / 2008 / 2103): 12% before, 5% now | high |
| Sauces & Spreads | Dabur Hommade Makhani Gravy (200 g) | 12% | 5% | Sauces, ketchup, pickles, jams and spreads (HSN 2001 / 2007 / 2008 / 2103): 12% before, 5% now | high |
| Sauces & Spreads | Ching's Secret Schezwan Chutney (250 g) | 12% | 5% | Sauces, ketchup, pickles, jams and spreads (HSN 2001 / 2007 / 2008 / 2103): 12% before, 5% now | high |
| Sauces & Spreads | MasterChow Stir-Fry Sauce (230 g) | 12% | 5% | Sauces, ketchup, pickles, jams and spreads (HSN 2001 / 2007 / 2008 / 2103): 12% before, 5% now | high |
| Sauces & Spreads | Wingreens Farms Pesto Sauce (190 g) | 12% | 5% | Sauces, ketchup, pickles, jams and spreads (HSN 2001 / 2007 / 2008 / 2103): 12% before, 5% now | high |
| Sauces & Spreads | Naagin Hot Sauce (230 g) | 12% | 5% | Sauces, ketchup, pickles, jams and spreads (HSN 2001 / 2007 / 2008 / 2103): 12% before, 5% now | high |
| Sauces & Spreads | St Dalfour Fruit Spread (284 g) | 12% | 5% | Sauces, ketchup, pickles, jams and spreads (HSN 2001 / 2007 / 2008 / 2103): 12% before, 5% now | high |
| Sauces & Spreads | Bonne Maman Fruit Preserve (370 g) | 12% | 5% | Sauces, ketchup, pickles, jams and spreads (HSN 2001 / 2007 / 2008 / 2103): 12% before, 5% now | high |
| Sauces & Spreads | Dabur Chyawanprash (500 g) | 12% | 5% | Chyawanprash is an Ayurvedic medicine (HSN 3003 / 3004): 12% before, 5% now | medium |
| Sauces & Spreads | Baidyanath Chyawanprash (500 g) | 12% | 5% | Chyawanprash is an Ayurvedic medicine (HSN 3003 / 3004): 12% before, 5% now | medium |
| Paan Corner | Pass Pass Mouth Freshener (50 g) | 18% | 5% | Mouth freshener (food preparation, HSN 2106): 18% before, 5% now | low |
| Paan Corner | Chandan Mukhwas (200 g) | 18% | 5% | Mouth freshener (food preparation, HSN 2106): 18% before, 5% now | low |
| Paan Corner | Center Fresh Chewing Gum (40 pcs) | 18% | 5% | Sugar confectionery, candies and gum (HSN 1704): 18% before, 5% now | medium |
| Paan Corner | Orbit Chewing Gum (Pack of 10) | 18% | 5% | Sugar confectionery, candies and gum (HSN 1704): 18% before, 5% now | medium |
| Paan Corner | Chandan Sweet Saunf (200 g) | 18% | 5% | Mouth freshener (food preparation, HSN 2106): 18% before, 5% now | low |
| Paan Corner | Pass Pass Sweet Saunf (100 g) | 18% | 5% | Mouth freshener (food preparation, HSN 2106): 18% before, 5% now | low |
| Paan Corner | Kattha (Catechu) (50 g) | 12% | 5% | Kattha (catechu, HSN 1404 / 3203): 12% before, 5% now | low |
| Ice Creams & More | Amul Vanilla Ice Cream Tub (1 L) | 18% | 5% | Ice cream and frozen desserts (HSN 2105): 18% before, 5% now | high |
| Ice Creams & More | Kwality Wall's Vanilla Frozen Dessert Tub (700 ml) | 18% | 5% | Ice cream and frozen desserts (HSN 2105): 18% before, 5% now | high |
| Ice Creams & More | Baskin Robbins Chocolate Ice Cream Tub (500 ml) | 18% | 5% | Ice cream and frozen desserts (HSN 2105): 18% before, 5% now | high |
| Ice Creams & More | Naturals Fruit Ice Cream Tub (500 ml) | 18% | 5% | Ice cream and frozen desserts (HSN 2105): 18% before, 5% now | high |
| Ice Creams & More | Magnum Chocolate Coated Ice Cream Stick (80 ml) | 18% | 5% | Ice cream and frozen desserts (HSN 2105): 18% before, 5% now | high |
| Ice Creams & More | Kwality Wall's Chocolate Frozen Dessert Stick (60 ml) | 18% | 5% | Ice cream and frozen desserts (HSN 2105): 18% before, 5% now | high |
| Ice Creams & More | Cornetto Chocolate Cone (105 ml) | 18% | 5% | Ice cream and frozen desserts (HSN 2105): 18% before, 5% now | high |
| Ice Creams & More | Amul Butterscotch Cone (120 ml) | 18% | 5% | Ice cream and frozen desserts (HSN 2105): 18% before, 5% now | high |
| Ice Creams & More | Amul Cassata Ice Cream (1 pc) | 18% | 5% | Ice cream and frozen desserts (HSN 2105): 18% before, 5% now | high |
| Ice Creams & More | Vadilal Cassata Ice Cream (1 pc) | 18% | 5% | Ice cream and frozen desserts (HSN 2105): 18% before, 5% now | high |
| Ice Creams & More | Kwality Wall's Vanilla Ice Cream Sandwich (100 ml) | 18% | 5% | Ice cream and frozen desserts (HSN 2105): 18% before, 5% now | high |
| Ice Creams & More | Amul Vanilla Ice Cream Sandwich (100 ml) | 18% | 5% | Ice cream and frozen desserts (HSN 2105): 18% before, 5% now | high |
| Ice Creams & More | Amul Vanilla Ice Cream Cup (125 ml) | 18% | 5% | Ice cream and frozen desserts (HSN 2105): 18% before, 5% now | high |
| Ice Creams & More | Kwality Wall's Vanilla Frozen Dessert Cup (100 ml) | 18% | 5% | Ice cream and frozen desserts (HSN 2105): 18% before, 5% now | high |
| Ice Creams & More | Baskin Robbins Chocolate Ice Cream Cake (500 g) | 18% | 5% | Ice cream and frozen desserts (HSN 2105): 18% before, 5% now | high |
| Ice Creams & More | NIC Ice Creams Chocolate Ice Cream Cake (500 g) | 18% | 5% | Ice cream and frozen desserts (HSN 2105): 18% before, 5% now | high |
| Ice Creams & More | Amul Malai Kulfi (60 ml) | 18% | 5% | Ice cream and frozen desserts (HSN 2105): 18% before, 5% now | high |
| Ice Creams & More | Vadilal Malai Kulfi (60 ml) | 18% | 5% | Ice cream and frozen desserts (HSN 2105): 18% before, 5% now | high |
| Ice Creams & More | Amul No Added Sugar Vanilla Ice Cream (125 ml) | 18% | 5% | Ice cream and frozen desserts (HSN 2105): 18% before, 5% now | high |
| Ice Creams & More | Baskin Robbins No Added Sugar Chocolate Ice Cream (500 ml) | 18% | 5% | Ice cream and frozen desserts (HSN 2105): 18% before, 5% now | high |
| Ice Creams & More | OatMlk Plant-Based Frozen Dessert (500 ml) | 18% | 5% | Ice cream and frozen desserts (HSN 2105): 18% before, 5% now | high |
| Ice Creams & More | Naturals Artisan Ice Cream (1 L) | 18% | 5% | Ice cream and frozen desserts (HSN 2105): 18% before, 5% now | high |
| Ice Creams & More | NIC Ice Creams Natural Fruit Ice Cream (500 ml) | 18% | 5% | Ice cream and frozen desserts (HSN 2105): 18% before, 5% now | high |
| Ice Creams & More | Chocolate Gelato (500 ml) | 18% | 5% | Ice cream and frozen desserts (HSN 2105): 18% before, 5% now | high |
| Ice Creams & More | Mango Sorbet (500 ml) | 18% | 5% | Ice cream and frozen desserts (HSN 2105): 18% before, 5% now | high |
| Bath & Body | Lux Soap (4 x 100 g) | 18% | 5% | Toilet soap bars: 18% before, 5% now | high |
| Bath & Body | Lifebuoy Soap (4 x 100 g) | 18% | 5% | Toilet soap bars: 18% before, 5% now | high |
| Bath & Body | Dove Beauty Bar (3 x 100 g) | 18% | 5% | Toilet soap bars: 18% before, 5% now | high |
| Bath & Body | Pears Soap (3 x 125 g) | 18% | 5% | Toilet soap bars: 18% before, 5% now | high |
| Bath & Body | Medimix Soap (3 x 125 g) | 18% | 5% | Toilet soap bars: 18% before, 5% now | high |
| Bath & Body | Mysore Sandal Soap (3 x 125 g) | 18% | 5% | Toilet soap bars: 18% before, 5% now | high |
| Bath & Body | Dettol Soap (3 x 125 g) | 18% | 5% | Toilet soap bars: 18% before, 5% now | high |
| Bath & Body | Savlon Soap (3 x 125 g) | 18% | 5% | Toilet soap bars: 18% before, 5% now | high |
| Bath & Body | Colgate Toothpaste (200 g) | 18% | 5% | Toothpaste and toothbrushes: 18% before, 5% now | high |
| Bath & Body | Pepsodent Toothpaste (150 g) | 18% | 5% | Toothpaste and toothbrushes: 18% before, 5% now | high |
| Bath & Body | Oral-B Toothbrush (Pack of 3) | 18% | 5% | Toothpaste and toothbrushes: 18% before, 5% now | high |
| Bath & Body | Colgate Toothbrush (Pack of 4) | 18% | 5% | Toothpaste and toothbrushes: 18% before, 5% now | high |
| Bath & Body | Oral-B Dental Floss (50 m) | 18% | 5% | Dental floss (oral hygiene, HSN 3306): 18% before, 5% now | low |
| Bath & Body | Colgate Dental Floss (25 m) | 18% | 5% | Dental floss (oral hygiene, HSN 3306): 18% before, 5% now | low |
| Bath & Body | Pond's Talcum Powder (200 g) | 18% | 5% | Talcum powder: 18% before, 5% now | high |
| Bath & Body | Cinthol Talcum Powder (100 g) | 18% | 5% | Talcum powder: 18% before, 5% now | high |
| Bath & Body | Bombay Dyeing Bath Towel (1 pc) | 18% | 5% | Cotton bath towel (textile under Rs 2,500): 5% | low |
| Bath & Body | Trident Bath Towel (1 pc) | 18% | 5% | Cotton bath towel (textile under Rs 2,500): 5% | low |
| Hair | Sunsilk Shampoo (340 ml) | 18% | 5% | Shampoo: 18% before, 5% now | high |
| Hair | Clinic Plus Shampoo (355 ml) | 18% | 5% | Shampoo: 18% before, 5% now | high |
| Hair | Head & Shoulders Anti-Dandruff Shampoo (340 ml) | 18% | 5% | Shampoo: 18% before, 5% now | high |
| Hair | Clear Anti-Dandruff Shampoo (340 ml) | 18% | 5% | Shampoo: 18% before, 5% now | high |
| Hair | Himalaya Herbal Shampoo (400 ml) | 18% | 5% | Shampoo: 18% before, 5% now | high |
| Hair | Dabur Vatika Shampoo (340 ml) | 18% | 5% | Shampoo: 18% before, 5% now | high |
| Hair | Godrej Nupur Henna (500 g) | 18% | 5% | Henna powder (mehendi, HSN 1404): 5% | low |
| Hair | Patanjali Henna Powder (100 g) | 18% | 5% | Henna powder (mehendi, HSN 1404): 5% | low |
| Hair | Parachute Coconut Oil (500 ml) | 18% | 5% | Hair oil: 18% before, 5% now | high |
| Hair | Dabur Amla Hair Oil (275 ml) | 18% | 5% | Hair oil: 18% before, 5% now | high |
| Hair | Vega Hair Brush (1 pc) | 18% | 5% | Combs, hair brushes, clips and the like (HSN 9603 / 9615): 18% before, 5% now | low |
| Hair | Alan Truman Hair Brush (1 pc) | 18% | 5% | Combs, hair brushes, clips and the like (HSN 9603 / 9615): 18% before, 5% now | low |
| Hair | Miniso Hair Scrunchies (Pack of 3) | 18% | 5% | Combs, hair brushes, clips and the like (HSN 9603 / 9615): 18% before, 5% now | low |
| Hair | Accessorize Hair Clips (Pack of 2) | 18% | 5% | Combs, hair brushes, clips and the like (HSN 9603 / 9615): 18% before, 5% now | low |
| Skin & Face | Park Avenue Shaving Foam (225 ml) | 18% | 5% | Shaving foam and after-shave: 18% before, 5% now | high |
| Beauty & Cosmetics | Lakme Compact Powder (9 g) | 18% | 5% | Face powder, pressed (HSN 3304 91): 18% before, 5% now | low |
| Beauty & Cosmetics | Maybelline Compact Powder (8 g) | 18% | 5% | Face powder, pressed (HSN 3304 91): 18% before, 5% now | low |
| Beauty & Cosmetics | Shilpa Bindi (10 sheets) | 18% | 0% | Bindi is exempt (nil); the old 18% was wrong | medium |
| Beauty & Cosmetics | Glass Bangles (1 dozen) | 18% | 0% | Glass and plastic bangles are exempt (nil); the old 18% was wrong | medium |
| Beauty & Cosmetics | Plastic Bangles (1 dozen) | 18% | 0% | Glass and plastic bangles are exempt (nil); the old 18% was wrong | medium |
| Feminine Hygiene | Whisper Sanitary Pads (15 pcs) | 18% | 0% | Sanitary napkins, pantyliners and tampons have been exempt since 2018 (the old 18% was wrong) | medium |
| Feminine Hygiene | Stayfree Sanitary Pads (20 pcs) | 18% | 0% | Sanitary napkins, pantyliners and tampons have been exempt since 2018 (the old 18% was wrong) | medium |
| Feminine Hygiene | Carefree Pantyliners (20 pcs) | 18% | 0% | Sanitary napkins, pantyliners and tampons have been exempt since 2018 (the old 18% was wrong) | medium |
| Feminine Hygiene | Whisper Pantyliners (20 pcs) | 18% | 0% | Sanitary napkins, pantyliners and tampons have been exempt since 2018 (the old 18% was wrong) | medium |
| Feminine Hygiene | Tampax Tampons (10 pcs) | 18% | 0% | Sanitary napkins, pantyliners and tampons have been exempt since 2018 (the old 18% was wrong) | medium |
| Feminine Hygiene | o.b. Tampons (16 pcs) | 18% | 0% | Sanitary napkins, pantyliners and tampons have been exempt since 2018 (the old 18% was wrong) | medium |
| Feminine Hygiene | Sirona Menstrual Cup (1 pc) | 18% | 5% | Menstrual cups: 12% or 18% before, 5% now | low |
| Feminine Hygiene | Pee Safe Menstrual Cup (1 pc) | 18% | 5% | Menstrual cups: 12% or 18% before, 5% now | low |
| Feminine Hygiene | HealthFab GoPadFree Period Underwear (1 pc) | 18% | 5% | Period underwear is clothing priced under Rs 2,500: 5% | low |
| Feminine Hygiene | Mahina Period Underwear (1 pc) | 18% | 5% | Period underwear is clothing priced under Rs 2,500: 5% | low |
| Feminine Hygiene | Whisper Maternity Pads (20 pcs) | 18% | 0% | Maternity pads are sanitary towels (HSN 9619), exempt since 2018 (the old 18% was wrong) | low |
| Feminine Hygiene | Sirona Maternity Pads (10 pcs) | 18% | 0% | Maternity pads are sanitary towels (HSN 9619), exempt since 2018 (the old 18% was wrong) | low |
| Feminine Hygiene | Philips Avent Breast Pads (24 pcs) | 18% | 5% | Breast pads (HSN 9619, like baby napkins): 12% before, 5% now | low |
| Feminine Hygiene | Pigeon Breast Pads (36 pcs) | 18% | 5% | Breast pads (HSN 9619, like baby napkins): 12% before, 5% now | low |
| Stationery & Games | Classmate Ruled Notebook (Pack of 6) | 18% | 0% | Exercise books and notebooks: 12% before, nil now | high |
| Stationery & Games | Navneet Ruled Notebook (Pack of 6) | 18% | 0% | Exercise books and notebooks: 12% before, nil now | high |
| Stationery & Games | Nataraj HB Pencils (Pack of 10) | 18% | 0% | Pencils, colour pencils and crayons: 12% before, nil now | high |
| Stationery & Games | Apsara HB Pencils (Pack of 10) | 18% | 0% | Pencils, colour pencils and crayons: 12% before, nil now | high |
| Stationery & Games | Apsara Eraser (Pack of 10) | 18% | 0% | Erasers: 5% before, nil now | high |
| Stationery & Games | Nataraj Sharpener (Pack of 10) | 18% | 0% | Pencil sharpeners: 12% before, nil now | high |
| Stationery & Games | Funskool Ludo Board Game (1 set) | 18% | 5% | Toys, puzzles and board games (HSN 9503 / 9504): 12% before, 5% now | low |
| Stationery & Games | Hasbro Monopoly Board Game (1 set) | 18% | 5% | Toys, puzzles and board games (HSN 9503 / 9504): 12% before, 5% now | low |
| Stationery & Games | Lego Building Bricks Set (1 set) | 18% | 5% | Toys, puzzles and board games (HSN 9503 / 9504): 12% before, 5% now | low |
| Stationery & Games | Funskool Jigsaw Puzzle (1 set) | 18% | 5% | Toys, puzzles and board games (HSN 9503 / 9504): 12% before, 5% now | low |
| Stationery & Games | Decathlon Flying Disc (1 pc) | 18% | 5% | Toys, puzzles and board games (HSN 9503 / 9504): 12% before, 5% now | low |
| Stationery & Games | Funskool Play Ball (1 pc) | 18% | 5% | Toys, puzzles and board games (HSN 9503 / 9504): 12% before, 5% now | low |
| Stationery & Games | Camlin Geometry Box (1 set) | 18% | 5% | Geometry boxes and colour boxes: 12% before, 5% now | low |
| Stationery & Games | Classmate Geometry Box (1 set) | 18% | 5% | Geometry boxes and colour boxes: 12% before, 5% now | low |
| Stationery & Games | Camlin Wax Crayons (12 pcs) | 18% | 0% | Pencils, colour pencils and crayons: 12% before, nil now | high |
| Stationery & Games | Faber-Castell Colour Pencils (12 pcs) | 18% | 0% | Pencils, colour pencils and crayons: 12% before, nil now | high |
| Stationery & Games | Camlin Watercolour Set (1 set) | 18% | 5% | Geometry boxes and colour boxes: 12% before, 5% now | low |
| Stationery & Games | Nivia Football (1 pc) | 18% | 5% | Sports goods (HSN 9506): 12% before, 5% now | low |
| Stationery & Games | Cosco Cricket Tennis Ball (Pack of 6) | 18% | 5% | Sports goods (HSN 9506): 12% before, 5% now | low |
| Stationery & Games | Decathlon Yoga Mat (1 pc) | 18% | 5% | Sports goods (HSN 9506): 12% before, 5% now | low |
| Stationery & Games | Strauss Resistance Bands (1 set) | 18% | 5% | Sports goods (HSN 9506): 12% before, 5% now | low |
| Stationery & Games | Decathlon Sweat Bands (Pack of 2) | 18% | 5% | Sports goods (HSN 9506): 12% before, 5% now | low |

## Unchanged

The same rate before and after 22 Sep 2025 (as I recall it): fresh produce, loose staples, eggs and
fresh milk at 0%; packed staples, edible oil, spices, tea and coffee at 5%; cosmetics, cleaners,
appliances, plastic and glass household goods at 18%.

| Shelf | Product | Rate | Note |
|---|---|---|---|
| Vegetables & Fruits | Potato (1 kg) | 0% |  |
| Vegetables & Fruits | Baby Potato (500 g) | 0% |  |
| Vegetables & Fruits | Red Potato (1 kg) | 0% |  |
| Vegetables & Fruits | Onion (1 kg) | 0% |  |
| Vegetables & Fruits | White Onion (500 g) | 0% |  |
| Vegetables & Fruits | Sambar Onion (500 g) | 0% |  |
| Vegetables & Fruits | Tomato (1 kg) | 0% |  |
| Vegetables & Fruits | Hybrid Tomato (1 kg) | 0% |  |
| Vegetables & Fruits | Cherry Tomato (200 g) | 0% |  |
| Vegetables & Fruits | Long Brinjal (500 g) | 0% |  |
| Vegetables & Fruits | Round Brinjal (500 g) | 0% |  |
| Vegetables & Fruits | Green Brinjal (500 g) | 0% |  |
| Vegetables & Fruits | Tender Lady Finger (250 g) | 0% |  |
| Vegetables & Fruits | Lady Finger (500 g) | 0% |  |
| Vegetables & Fruits | Carrot (500 g) | 0% |  |
| Vegetables & Fruits | Red Carrot (500 g) | 0% |  |
| Vegetables & Fruits | Baby Carrot (200 g) | 0% |  |
| Vegetables & Fruits | Cucumber (500 g) | 0% |  |
| Vegetables & Fruits | English Cucumber (500 g) | 0% |  |
| Vegetables & Fruits | Mini Cucumber (250 g) | 0% |  |
| Vegetables & Fruits | Green Capsicum (500 g) | 0% |  |
| Vegetables & Fruits | Red Capsicum (250 g) | 0% |  |
| Vegetables & Fruits | Yellow Capsicum (250 g) | 0% |  |
| Vegetables & Fruits | French Beans (500 g) | 0% |  |
| Vegetables & Fruits | Cluster Beans (500 g) | 0% |  |
| Vegetables & Fruits | Broad Beans (500 g) | 0% |  |
| Vegetables & Fruits | Cabbage (1 pc) | 0% |  |
| Vegetables & Fruits | Purple Cabbage (1 pc) | 0% |  |
| Vegetables & Fruits | Cauliflower (1 pc) | 0% |  |
| Vegetables & Fruits | Compact Cauliflower (1 pc) | 0% |  |
| Vegetables & Fruits | Bottle Gourd (1 pc) | 0% |  |
| Vegetables & Fruits | Round Bottle Gourd (1 pc) | 0% |  |
| Vegetables & Fruits | Bitter Gourd (500 g) | 0% |  |
| Vegetables & Fruits | Small Bitter Gourd (250 g) | 0% |  |
| Vegetables & Fruits | Ridge Gourd (500 g) | 0% |  |
| Vegetables & Fruits | Sponge Gourd (500 g) | 0% |  |
| Vegetables & Fruits | Yellow Pumpkin (500 g) | 0% |  |
| Vegetables & Fruits | Green Pumpkin (500 g) | 0% |  |
| Vegetables & Fruits | Beetroot (500 g) | 0% |  |
| Vegetables & Fruits | Baby Beetroot (250 g) | 0% |  |
| Vegetables & Fruits | Radish (500 g) | 0% |  |
| Vegetables & Fruits | Red Radish (250 g) | 0% |  |
| Vegetables & Fruits | Sweet Potato (500 g) | 0% |  |
| Vegetables & Fruits | Orange Sweet Potato (500 g) | 0% |  |
| Vegetables & Fruits | Green Peas (500 g) | 0% |  |
| Vegetables & Fruits | Shelled Green Peas (200 g) | 0% |  |
| Vegetables & Fruits | Spinach (1 bunch) | 0% |  |
| Vegetables & Fruits | Amaranth Leaves (1 bunch) | 0% |  |
| Vegetables & Fruits | Fenugreek Leaves (1 bunch) | 0% |  |
| Vegetables & Fruits | Drumstick (250 g) | 0% |  |
| Vegetables & Fruits | Raw Banana (500 g) | 0% |  |
| Vegetables & Fruits | Raw Papaya (1 pc) | 0% |  |
| Vegetables & Fruits | Kashmiri Apple (1 kg) | 0% |  |
| Vegetables & Fruits | Fuji Apple (1 kg) | 0% |  |
| Vegetables & Fruits | Granny Smith Apple (1 kg) | 0% |  |
| Vegetables & Fruits | Robusta Banana (1 dozen) | 0% |  |
| Vegetables & Fruits | Yelakki Banana (500 g) | 0% |  |
| Vegetables & Fruits | Nendran Banana (1 kg) | 0% |  |
| Vegetables & Fruits | Green Seedless Grapes (500 g) | 0% |  |
| Vegetables & Fruits | Black Seedless Grapes (500 g) | 0% |  |
| Vegetables & Fruits | Red Globe Grapes (500 g) | 0% |  |
| Vegetables & Fruits | Banganapalli Mango (1 kg) | 0% |  |
| Vegetables & Fruits | Alphonso Mango (6 pcs) | 0% |  |
| Vegetables & Fruits | Kesar Mango (1 kg) | 0% |  |
| Vegetables & Fruits | Nagpur Orange (1 kg) | 0% |  |
| Vegetables & Fruits | Kinnow (1 kg) | 0% |  |
| Vegetables & Fruits | Navel Orange (1 kg) | 0% |  |
| Vegetables & Fruits | Mosambi (1 kg) | 0% |  |
| Vegetables & Fruits | Premium Mosambi (1 kg) | 0% |  |
| Vegetables & Fruits | Bhagwa Pomegranate (500 g) | 0% |  |
| Vegetables & Fruits | Ganesh Pomegranate (500 g) | 0% |  |
| Vegetables & Fruits | Guava (500 g) | 0% |  |
| Vegetables & Fruits | Pink Guava (500 g) | 0% |  |
| Vegetables & Fruits | Red Lady Papaya (1 pc) | 0% |  |
| Vegetables & Fruits | Papaya (1 kg) | 0% |  |
| Vegetables & Fruits | Watermelon (1 pc) | 0% |  |
| Vegetables & Fruits | Seedless Watermelon (1 pc) | 0% |  |
| Vegetables & Fruits | Muskmelon (1 pc) | 0% |  |
| Vegetables & Fruits | Cantaloupe (1 pc) | 0% |  |
| Vegetables & Fruits | Queen Pineapple (1 pc) | 0% |  |
| Vegetables & Fruits | Kew Pineapple (1 pc) | 0% |  |
| Vegetables & Fruits | Cricket Ball Chikoo (500 g) | 0% |  |
| Vegetables & Fruits | Kalipatti Chikoo (500 g) | 0% |  |
| Vegetables & Fruits | Indian Pear (500 g) | 0% |  |
| Vegetables & Fruits | Chinese Pear (500 g) | 0% |  |
| Vegetables & Fruits | Imported Pear (500 g) | 0% |  |
| Vegetables & Fruits | Lime (250 g) | 0% |  |
| Vegetables & Fruits | Yellow Lemon (250 g) | 0% |  |
| Vegetables & Fruits | Coconut (1 pc) | 0% |  |
| Vegetables & Fruits | Custard Apple (500 g) | 0% |  |
| Vegetables & Fruits | Jamun (250 g) | 0% |  |
| Vegetables & Fruits | Fig (200 g) | 0% |  |
| Vegetables & Fruits | Hass Avocado (1 pc) | 0% |  |
| Vegetables & Fruits | Green Avocado (1 pc) | 0% |  |
| Vegetables & Fruits | Green Kiwi (Pack of 3) | 0% |  |
| Vegetables & Fruits | Golden Kiwi (Pack of 3) | 0% |  |
| Vegetables & Fruits | White Dragon Fruit (1 pc) | 0% |  |
| Vegetables & Fruits | Red Dragon Fruit (1 pc) | 0% |  |
| Vegetables & Fruits | Strawberry (200 g) | 0% |  |
| Vegetables & Fruits | Blueberry (125 g) | 0% |  |
| Vegetables & Fruits | Blackberry (125 g) | 0% |  |
| Vegetables & Fruits | Imported Green Seedless Grapes (500 g) | 0% |  |
| Vegetables & Fruits | Imported Red Seedless Grapes (500 g) | 0% |  |
| Vegetables & Fruits | Peach (500 g) | 0% |  |
| Vegetables & Fruits | Plum (500 g) | 0% |  |
| Vegetables & Fruits | Nectarine (500 g) | 0% |  |
| Vegetables & Fruits | Cherries (250 g) | 0% |  |
| Vegetables & Fruits | Passion Fruit (4 pcs) | 0% |  |
| Vegetables & Fruits | Persimmon (2 pcs) | 0% |  |
| Vegetables & Fruits | Broccoli (1 pc) | 0% |  |
| Vegetables & Fruits | Zucchini (500 g) | 0% |  |
| Vegetables & Fruits | Asparagus (250 g) | 0% |  |
| Vegetables & Fruits | Button Mushroom (200 g) | 0% |  |
| Vegetables & Fruits | Oyster Mushroom (200 g) | 0% |  |
| Vegetables & Fruits | Shiitake Mushroom (100 g) | 0% |  |
| Vegetables & Fruits | Iceberg Lettuce (1 pc) | 0% |  |
| Vegetables & Fruits | Romaine Lettuce (200 g) | 0% |  |
| Vegetables & Fruits | Celery (250 g) | 0% |  |
| Vegetables & Fruits | Coriander Leaves (100 g) | 0% |  |
| Vegetables & Fruits | Cleaned Coriander Leaves (100 g) | 0% |  |
| Vegetables & Fruits | Mint Leaves (1 bunch) | 0% |  |
| Vegetables & Fruits | Cleaned Mint Leaves (100 g) | 0% |  |
| Vegetables & Fruits | Curry Leaves (1 bunch) | 0% |  |
| Vegetables & Fruits | Green Chilli (100 g) | 0% |  |
| Vegetables & Fruits | Long Green Chilli (250 g) | 0% |  |
| Vegetables & Fruits | Ginger (250 g) | 0% |  |
| Vegetables & Fruits | Tender Ginger (250 g) | 0% |  |
| Vegetables & Fruits | Garlic (250 g) | 0% |  |
| Vegetables & Fruits | Large Clove Garlic (250 g) | 0% |  |
| Vegetables & Fruits | Lemongrass (1 bunch) | 0% |  |
| Vegetables & Fruits | Basil (50 g) | 0% |  |
| Vegetables & Fruits | Parsley (50 g) | 0% |  |
| Vegetables & Fruits | Dill Leaves (1 bunch) | 0% |  |
| Vegetables & Fruits | Spring Onion (1 bunch) | 0% |  |
| Vegetables & Fruits | Curry Cut Vegetable Mix (250 g) | 0% |  |
| Vegetables & Fruits | Stir-Fry Vegetable Mix (250 g) | 0% |  |
| Vegetables & Fruits | Sambar Vegetable Mix (250 g) | 0% |  |
| Vegetables & Fruits | Cut Watermelon (250 g) | 0% |  |
| Vegetables & Fruits | Cut Papaya (250 g) | 0% |  |
| Vegetables & Fruits | Cut Pineapple (250 g) | 0% |  |
| Vegetables & Fruits | Mixed Seasonal Fruit Bowl (250 g) | 0% |  |
| Vegetables & Fruits | Tropical Fruit Bowl (250 g) | 0% |  |
| Vegetables & Fruits | Moong Sprouts (200 g) | 0% |  |
| Vegetables & Fruits | Matki Sprouts (200 g) | 0% |  |
| Vegetables & Fruits | Mixed Sprouts (200 g) | 0% |  |
| Vegetables & Fruits | Tata Sampann Whole Moong (500 g) | 5% |  |
| Vegetables & Fruits | 24 Mantra Organic Whole Moong (500 g) | 5% |  |
| Vegetables & Fruits | Peeled Garlic (100 g) | 0% |  |
| Vegetables & Fruits | Peeled Shallots (200 g) | 0% |  |
| Vegetables & Fruits | Grated Coconut (200 g) | 0% |  |
| Vegetables & Fruits | Organic Tomato (500 g) | 0% |  |
| Vegetables & Fruits | Organic Potato (1 kg) | 0% |  |
| Vegetables & Fruits | Organic Spinach (1 bunch) | 0% |  |
| Vegetables & Fruits | Organic Banana (6 pcs) | 0% |  |
| Vegetables & Fruits | Organic Apple (1 kg) | 0% |  |
| Vegetables & Fruits | Organic Papaya (1 pc) | 0% |  |
| Vegetables & Fruits | Organic Coriander (100 g) | 0% |  |
| Vegetables & Fruits | Organic Mint (100 g) | 0% |  |
| Vegetables & Fruits | Organic Curry Leaves (1 bunch) | 0% |  |
| Vegetables & Fruits | 24 Mantra Organic Moong Dal (500 g) | 5% |  |
| Vegetables & Fruits | Organic Tattva Moong Dal (500 g) | 5% |  |
| Vegetables & Fruits | Marigold Flowers (250 g) | 0% |  |
| Vegetables & Fruits | Jasmine Flowers (100 g) | 0% |  |
| Vegetables & Fruits | Rose Flowers (100 g) | 0% |  |
| Vegetables & Fruits | Marigold Garland (1 pc) | 0% |  |
| Vegetables & Fruits | Jasmine Garland (1 pc) | 0% |  |
| Vegetables & Fruits | Mixed Flower Garland (1 pc) | 0% |  |
| Vegetables & Fruits | Mango Leaves (1 bunch) | 0% |  |
| Vegetables & Fruits | Betel Leaves (10 pcs) | 0% |  |
| Vegetables & Fruits | Tulsi Leaves (1 bunch) | 0% |  |
| Vegetables & Fruits | Banana Leaf (5 pcs) | 0% |  |
| Vegetables & Fruits | Cut Banana Leaves (10 pcs) | 0% |  |
| Vegetables & Fruits | Pooja Coconut (1 pc) | 0% |  |
| Vegetables & Fruits | Rose Bunch (1 bunch) | 0% |  |
| Vegetables & Fruits | Chrysanthemum Bunch (1 bunch) | 0% |  |
| Vegetables & Fruits | Tuberose Bunch (1 bunch) | 0% |  |
| Vegetables & Fruits | Colocasia (500 g) | 0% |  |
| Vegetables & Fruits | Sugarcane (1 pc) | 0% |  |
| Vegetables & Fruits | Sweet Corn (2 pcs) | 0% |  |
| Vegetables & Fruits | Litchi (500 g) | 0% |  |
| Vegetables & Fruits | Ber (250 g) | 0% |  |
| Vegetables & Fruits | Wood Apple (2 pcs) | 0% |  |
| Vegetables & Fruits | Safal Frozen Peas (500 g) | 5% |  |
| Vegetables & Fruits | Sumeru Frozen Peas (500 g) | 5% |  |
| Vegetables & Fruits | Safal Frozen Sweet Corn (500 g) | 5% |  |
| Vegetables & Fruits | Sumeru Frozen Sweet Corn (500 g) | 5% |  |
| Vegetables & Fruits | Safal Frozen Mixed Vegetables (500 g) | 5% |  |
| Vegetables & Fruits | Sumeru Frozen Mixed Vegetables (500 g) | 5% |  |
| Vegetables & Fruits | Safal Frozen Cut Beans (500 g) | 5% |  |
| Vegetables & Fruits | Sumeru Frozen Cut Beans (500 g) | 5% |  |
| Vegetables & Fruits | Sumeru Frozen Spinach (500 g) | 5% |  |
| Vegetables & Fruits | Safal Frozen Spinach (500 g) | 5% |  |
| Vegetables & Fruits | Yam (Loose) (500 g) | 0% |  |
| Vegetables & Fruits | Tindora (Loose) (500 g) | 0% |  |
| Vegetables & Fruits | Knol-Khol (Loose) (500 g) | 0% |  |
| Vegetables & Fruits | Amla (Loose) (500 g) | 0% |  |
| Vegetables & Fruits | Jackfruit (Loose) (1 kg) | 0% |  |
| Vegetables & Fruits | Whole Moong for Sprouting (Loose) (1 kg) | 0% |  |
| Vegetables & Fruits | Black Chana for Sprouting (Loose) (1 kg) | 0% |  |
| Vegetables & Fruits | Organic Sona Masoori Rice (Loose) (1 kg) | 0% |  |
| Vegetables & Fruits | Organic Toor Dal (Loose) (1 kg) | 0% |  |
| Vegetables & Fruits | Organic Whole Wheat Atta (Loose) (1 kg) | 0% |  |
| Vegetables & Fruits | Frozen Green Peas (Unbranded) (500 g) | 5% |  |
| Vegetables & Fruits | Frozen Green Peas (Unbranded) (1 kg) | 5% |  |
| Vegetables & Fruits | Frozen Sweet Corn Kernels (Unbranded) (500 g) | 5% |  |
| Vegetables & Fruits | Frozen Sweet Corn Kernels (Unbranded) (1 kg) | 5% |  |
| Vegetables & Fruits | Frozen Corn on the Cob (Unbranded) (500 g) | 5% |  |
| Vegetables & Fruits | Frozen Mixed Vegetables (Unbranded) (500 g) | 5% |  |
| Vegetables & Fruits | Frozen Mixed Vegetables (Unbranded) (1 kg) | 5% |  |
| Vegetables & Fruits | Frozen Stir-Fry Vegetable Mix (Unbranded) (500 g) | 5% |  |
| Vegetables & Fruits | Frozen Cut Beans (Unbranded) (500 g) | 5% |  |
| Vegetables & Fruits | Frozen Diced Carrot (Unbranded) (500 g) | 5% |  |
| Vegetables & Fruits | Frozen Spinach (Unbranded) (500 g) | 5% |  |
| Vegetables & Fruits | Frozen Broccoli Florets (Unbranded) (500 g) | 5% |  |
| Atta, Rice & Dal | Aashirvaad Whole Wheat Atta (5 kg) | 5% |  |
| Atta, Rice & Dal | Pillsbury Whole Wheat Atta (5 kg) | 5% |  |
| Atta, Rice & Dal | Aashirvaad Sharbati Atta (5 kg) | 5% |  |
| Atta, Rice & Dal | Pillsbury Specialty Wheat Flour (5 kg) | 5% |  |
| Atta, Rice & Dal | Aashirvaad Multigrain Atta (5 kg) | 5% |  |
| Atta, Rice & Dal | Pillsbury Multigrain Atta (5 kg) | 5% |  |
| Atta, Rice & Dal | Daawat Sona Masoori Rice (5 kg) | 5% |  |
| Atta, Rice & Dal | Fortune Sona Masoori Rice (5 kg) | 5% |  |
| Atta, Rice & Dal | HMT Rice (1 kg) | 0% |  |
| Atta, Rice & Dal | HMT Steam Rice (1 kg) | 0% |  |
| Atta, Rice & Dal | bb Royal Kolam Rice (5 kg) | 5% |  |
| Atta, Rice & Dal | Double Horse Ponni Rice (5 kg) | 5% |  |
| Atta, Rice & Dal | Telangana Fine Rice (1 kg) | 0% |  |
| Atta, Rice & Dal | White Rice (1 kg) | 0% |  |
| Atta, Rice & Dal | India Gate Basmati Rice (1 kg) | 5% |  |
| Atta, Rice & Dal | Daawat Basmati Rice (1 kg) | 5% |  |
| Atta, Rice & Dal | India Gate Brown Rice (1 kg) | 5% |  |
| Atta, Rice & Dal | Daawat Brown Rice (1 kg) | 5% |  |
| Atta, Rice & Dal | Double Horse Idli Rice (5 kg) | 5% |  |
| Atta, Rice & Dal | bb Royal Idli Rice (5 kg) | 5% |  |
| Atta, Rice & Dal | 24 Mantra Organic Red Rice (1 kg) | 5% |  |
| Atta, Rice & Dal | Organic Tattva Black Rice (500 g) | 5% |  |
| Atta, Rice & Dal | Tata Sampann Toor Dal (1 kg) | 5% |  |
| Atta, Rice & Dal | Fortune Toor Dal (1 kg) | 5% |  |
| Atta, Rice & Dal | Tata Sampann Moong Dal (1 kg) | 5% |  |
| Atta, Rice & Dal | Fortune Moong Dal (1 kg) | 5% |  |
| Atta, Rice & Dal | Tata Sampann Masoor Dal (1 kg) | 5% |  |
| Atta, Rice & Dal | Fortune Masoor Dal (1 kg) | 5% |  |
| Atta, Rice & Dal | Tata Sampann Urad Dal (1 kg) | 5% |  |
| Atta, Rice & Dal | Fortune Urad Dal (1 kg) | 5% |  |
| Atta, Rice & Dal | Tata Sampann Chana Dal (1 kg) | 5% |  |
| Atta, Rice & Dal | Fortune Chana Dal (1 kg) | 5% |  |
| Atta, Rice & Dal | Horse Gram (500 g) | 0% |  |
| Atta, Rice & Dal | Cowpea (500 g) | 0% |  |
| Atta, Rice & Dal | Moth Beans (500 g) | 0% |  |
| Atta, Rice & Dal | Fortune Besan (1 kg) | 5% |  |
| Atta, Rice & Dal | Aashirvaad Besan (1 kg) | 5% |  |
| Atta, Rice & Dal | Aashirvaad Sooji (1 kg) | 5% |  |
| Atta, Rice & Dal | Fortune Sooji (500 g) | 5% |  |
| Atta, Rice & Dal | Aashirvaad Maida (1 kg) | 5% |  |
| Atta, Rice & Dal | Fortune Maida (1 kg) | 5% |  |
| Atta, Rice & Dal | Double Horse Rice Flour (1 kg) | 5% |  |
| Atta, Rice & Dal | MTR Rice Flour (500 g) | 5% |  |
| Atta, Rice & Dal | Tata Sampann Rajma (500 g) | 5% |  |
| Atta, Rice & Dal | Fortune Rajma (500 g) | 5% |  |
| Atta, Rice & Dal | Tata Sampann Kabuli Chana (1 kg) | 5% |  |
| Atta, Rice & Dal | Fortune Kabuli Chana (1 kg) | 5% |  |
| Atta, Rice & Dal | Tata Sampann Kala Chana (1 kg) | 5% |  |
| Atta, Rice & Dal | Fortune Kala Chana (1 kg) | 5% |  |
| Atta, Rice & Dal | 24 Mantra Organic Lobia (500 g) | 5% |  |
| Atta, Rice & Dal | bb Royal Lobia (500 g) | 5% |  |
| Atta, Rice & Dal | bb Royal White Peas (1 kg) | 5% |  |
| Atta, Rice & Dal | Nutrela Soya Chunks (200 g) | 5% |  |
| Atta, Rice & Dal | Fortune Soya Chunks (200 g) | 5% |  |
| Atta, Rice & Dal | Manna Ragi (500 g) | 5% |  |
| Atta, Rice & Dal | 24 Mantra Organic Jowar (500 g) | 5% |  |
| Atta, Rice & Dal | Manna Ragi Flour (500 g) | 5% |  |
| Atta, Rice & Dal | 24 Mantra Organic Bajra Flour (500 g) | 5% |  |
| Atta, Rice & Dal | Makki Atta (500 g) | 0% |  |
| Atta, Rice & Dal | Kuttu Atta (500 g) | 0% |  |
| Atta, Rice & Dal | Singhara Atta (500 g) | 0% |  |
| Atta, Rice & Dal | 24 Mantra Organic Whole Wheat Atta (5 kg) | 5% |  |
| Atta, Rice & Dal | Organic Tattva Whole Wheat Atta (5 kg) | 5% |  |
| Atta, Rice & Dal | 24 Mantra Organic Sona Masoori Rice (1 kg) | 5% |  |
| Atta, Rice & Dal | Organic Tattva Basmati Rice (1 kg) | 5% |  |
| Atta, Rice & Dal | 24 Mantra Organic Toor Dal (1 kg) | 5% |  |
| Atta, Rice & Dal | Organic Tattva Moong Dal (1 kg) | 5% |  |
| Atta, Rice & Dal | 24 Mantra Organic Ragi (500 g) | 5% |  |
| Atta, Rice & Dal | Organic Tattva Quinoa (500 g) | 5% |  |
| Atta, Rice & Dal | Tata Sampann Poha (1 kg) | 5% |  |
| Atta, Rice & Dal | 24 Mantra Organic Poha (1 kg) | 5% |  |
| Atta, Rice & Dal | Tata Sampann Daliya (500 g) | 5% |  |
| Atta, Rice & Dal | Rajdhani Daliya (500 g) | 5% |  |
| Atta, Rice & Dal | Rajdhani Sabudana (500 g) | 5% |  |
| Atta, Rice & Dal | Tata Sampann Sabudana (500 g) | 5% |  |
| Atta, Rice & Dal | Haldiram's Murmura (200 g) | 5% |  |
| Atta, Rice & Dal | Manna Ragi Flakes (250 g) | 5% |  |
| Atta, Rice & Dal | 24 Mantra Organic Red Poha (500 g) | 5% |  |
| Atta, Rice & Dal | Organic Tattva Sabja Seeds (100 g) | 5% |  |
| Atta, Rice & Dal | 24 Mantra Organic Sabja Seeds (100 g) | 5% |  |
| Atta, Rice & Dal | Rajdhani Sattu (500 g) | 5% |  |
| Atta, Rice & Dal | Patanjali Sattu (500 g) | 5% |  |
| Atta, Rice & Dal | Haldiram's Roasted Chana (200 g) | 5% |  |
| Atta, Rice & Dal | 24 Mantra Organic Jaggery Powder (500 g) | 5% |  |
| Atta, Rice & Dal | Organic Tattva Jaggery Powder (500 g) | 5% |  |
| Atta, Rice & Dal | Chakki Atta (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Sharbati Atta (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Local Multigrain Atta (1 kg) | 0% |  |
| Atta, Rice & Dal | Sona Masoori Raw Rice (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Sona Masoori Steam Rice (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Aged Sona Masoori Rice (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Kolam Rice (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Aged Kolam Rice (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Ponni Raw Rice (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Ponni Boiled Rice (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Basmati Rice (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Everyday Basmati Rice (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | 1121 Basmati Rice (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Brown Basmati Rice (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Brown Rice (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Idli Rice (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Parboiled Rice (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Red Matta Rice (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Black Rice (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Premium Toor Dal (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Moong Dal (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Split Green Moong Dal (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Masoor Dal (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Whole Masoor (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Urad Dal (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Whole Black Urad (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Split Black Urad Dal (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Chana Dal (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Besan (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Coarse Besan (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Fine Sooji (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Coarse Sooji (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Roasted Rava (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Maida (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Bakery Maida (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Rice Flour (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Fine Rice Flour (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Corn Starch (Loose) (1 kg) | 5% | Corn flour is a starch (HSN 1108): 5% |
| Atta, Rice & Dal | Chitra Rajma (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Red Rajma (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Jammu Rajma (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Kabuli Chana (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Bold Kabuli Chana (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | White Peas (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Split White Peas (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Soya Chunks (Loose) (1 kg) | 5% |  |
| Atta, Rice & Dal | Mini Soya Chunks (Loose) (1 kg) | 5% |  |
| Atta, Rice & Dal | Soya Granules (Loose) (1 kg) | 5% |  |
| Atta, Rice & Dal | Ragi (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Jowar (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Bajra (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Ragi Flour (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Jowar Flour (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Bajra Flour (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Local Multimillet Atta (1 kg) | 0% |  |
| Atta, Rice & Dal | Local Millet Idli Dosa Mix (1 kg) | 0% |  |
| Atta, Rice & Dal | Organic Multigrain Atta (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Organic Brown Rice (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Organic Basmati Rice (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Organic Moong Dal (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Organic Chana Dal (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Organic Ragi (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Organic Jowar (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Organic Quinoa (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Thin Poha (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Medium Poha (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Thick Poha (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Fine Daliya (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Coarse Daliya (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Small Sabudana (Loose) (1 kg) | 5% |  |
| Atta, Rice & Dal | Large Sabudana (Loose) (1 kg) | 5% |  |
| Atta, Rice & Dal | Murmura (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Red Poha (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Ragi Flakes (Loose) (1 kg) | 5% |  |
| Atta, Rice & Dal | Sabja Seeds (Loose) (250 g) | 5% |  |
| Atta, Rice & Dal | Sattu (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Multigrain Sattu (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Sprouted Ragi Flour (Loose) (1 kg) | 0% |  |
| Atta, Rice & Dal | Roasted Chana Dal (Loose) (1 kg) | 5% |  |
| Oil, Ghee & Masala | Fortune Sunflower Oil (1 L) | 5% |  |
| Oil, Ghee & Masala | Freedom Sunflower Oil (1 L) | 5% |  |
| Oil, Ghee & Masala | Fortune Groundnut Oil (1 L) | 5% |  |
| Oil, Ghee & Masala | Dhara Groundnut Oil (1 L) | 5% |  |
| Oil, Ghee & Masala | Fortune Mustard Oil (1 L) | 5% |  |
| Oil, Ghee & Masala | Dhara Mustard Oil (1 L) | 5% |  |
| Oil, Ghee & Masala | Fortune Rice Bran Oil (1 L) | 5% |  |
| Oil, Ghee & Masala | Saffola Rice Bran Oil (1 L) | 5% |  |
| Oil, Ghee & Masala | Parachute Coconut Oil (1 L) | 5% | Hair oil: 5% |
| Oil, Ghee & Masala | KLF Coconad Coconut Oil (1 L) | 5% |  |
| Oil, Ghee & Masala | Idhayam Sesame Oil (1 L) | 5% |  |
| Oil, Ghee & Masala | Anveshan Sesame Oil (1 L) | 5% |  |
| Oil, Ghee & Masala | Figaro Olive Oil (500 ml) | 5% |  |
| Oil, Ghee & Masala | Borges Olive Oil (500 ml) | 5% |  |
| Oil, Ghee & Masala | Saffola Blended Oil (1 L) | 5% |  |
| Oil, Ghee & Masala | Fortune Blended Oil (1 L) | 5% |  |
| Oil, Ghee & Masala | Everest Turmeric Powder (200 g) | 5% |  |
| Oil, Ghee & Masala | MDH Red Chilli Powder (100 g) | 5% |  |
| Oil, Ghee & Masala | Everest Garam Masala (100 g) | 5% |  |
| Oil, Ghee & Masala | MDH Kitchen King Masala (100 g) | 5% |  |
| Oil, Ghee & Masala | Aachi Sambar Powder (200 g) | 5% |  |
| Oil, Ghee & Masala | MTR Rasam Powder (200 g) | 5% |  |
| Oil, Ghee & Masala | Everest Chicken Masala (100 g) | 5% |  |
| Oil, Ghee & Masala | Aachi Chicken Masala (200 g) | 5% |  |
| Oil, Ghee & Masala | Everest Mutton Masala (100 g) | 5% |  |
| Oil, Ghee & Masala | Aachi Mutton Masala (200 g) | 5% |  |
| Oil, Ghee & Masala | Aachi Fish Masala (200 g) | 5% |  |
| Oil, Ghee & Masala | Eastern Fish Masala (100 g) | 5% |  |
| Oil, Ghee & Masala | Everest Biryani Masala (50 g) | 5% |  |
| Oil, Ghee & Masala | Shan Biryani Masala (50 g) | 5% |  |
| Oil, Ghee & Masala | Shan Tandoori Masala (50 g) | 5% |  |
| Oil, Ghee & Masala | Everest Tandoori Chicken Masala (100 g) | 5% |  |
| Oil, Ghee & Masala | Tata Salt (1 kg) | 0% |  |
| Oil, Ghee & Masala | Aashirvaad Salt (1 kg) | 0% |  |
| Oil, Ghee & Masala | Madhur Sugar (1 kg) | 5% |  |
| Oil, Ghee & Masala | Dhampur Sugar (1 kg) | 5% |  |
| Oil, Ghee & Masala | 24 Mantra Organic Jaggery (1 kg) | 5% |  |
| Oil, Ghee & Masala | Organic Tattva Jaggery (1 kg) | 5% |  |
| Oil, Ghee & Masala | Sugar Free Sugar Substitute (300 pcs) | 18% | Sugar substitutes: not in the cuts as I recall them; the CA checks |
| Oil, Ghee & Masala | Equal Sugar Substitute (100 sachets) | 18% | Sugar substitutes: not in the cuts as I recall them; the CA checks |
| Oil, Ghee & Masala | Tata Sampann Cumin Seeds (100 g) | 5% |  |
| Oil, Ghee & Masala | Catch Mustard Seeds (100 g) | 5% |  |
| Oil, Ghee & Masala | Catch Cloves (50 g) | 5% |  |
| Oil, Ghee & Masala | Everest Cinnamon (50 g) | 5% |  |
| Oil, Ghee & Masala | Star Anise (50 g) | 5% |  |
| Oil, Ghee & Masala | Bay Leaf (50 g) | 5% |  |
| Oil, Ghee & Masala | Kalonji (100 g) | 5% |  |
| Oil, Ghee & Masala | Aachi Dry Red Chilli (250 g) | 5% |  |
| Oil, Ghee & Masala | Eastern Dry Turmeric (200 g) | 5% |  |
| Oil, Ghee & Masala | Keya Oregano (20 g) | 5% | Pastes, purees, gravy mixes and seasonings (HSN 2001 / 2002 / 2103): 5% |
| Oil, Ghee & Masala | Catch Basil Leaves (15 g) | 5% | Pastes, purees, gravy mixes and seasonings (HSN 2001 / 2002 / 2103): 5% |
| Oil, Ghee & Masala | Keya Chilli Flakes (40 g) | 5% | Pastes, purees, gravy mixes and seasonings (HSN 2001 / 2002 / 2103): 5% |
| Oil, Ghee & Masala | Catch Black Pepper Powder (100 g) | 5% | Pastes, purees, gravy mixes and seasonings (HSN 2001 / 2002 / 2103): 5% |
| Oil, Ghee & Masala | 24 Mantra Organic Turmeric Powder (100 g) | 5% |  |
| Oil, Ghee & Masala | Organic Tattva Chilli Powder (100 g) | 5% |  |
| Oil, Ghee & Masala | 24 Mantra Organic Black Pepper (100 g) | 5% |  |
| Oil, Ghee & Masala | Organic Tattva Cumin Seeds (100 g) | 5% |  |
| Oil, Ghee & Masala | Anveshan Coconut Oil (1 L) | 5% |  |
| Oil, Ghee & Masala | Iodised Salt (Loose) (1 kg) | 0% |  |
| Oil, Ghee & Masala | Rock Salt (Loose) (1 kg) | 0% |  |
| Oil, Ghee & Masala | Sugar (Loose) (1 kg) | 5% |  |
| Oil, Ghee & Masala | Brown Sugar (Loose) (1 kg) | 5% |  |
| Oil, Ghee & Masala | Caster Sugar (Loose) (1 kg) | 5% |  |
| Oil, Ghee & Masala | Jaggery (Loose) (1 kg) | 0% |  |
| Oil, Ghee & Masala | Jaggery Powder (Loose) (1 kg) | 0% |  |
| Oil, Ghee & Masala | Cumin Seeds (Loose) (100 g) | 5% |  |
| Oil, Ghee & Masala | Mustard Seeds (Loose) (100 g) | 5% |  |
| Oil, Ghee & Masala | Coriander Seeds (Loose) (100 g) | 5% |  |
| Oil, Ghee & Masala | Fenugreek Seeds (Loose) (100 g) | 5% |  |
| Oil, Ghee & Masala | Cloves (Loose) (100 g) | 5% |  |
| Oil, Ghee & Masala | Cinnamon (Loose) (100 g) | 5% |  |
| Oil, Ghee & Masala | Green Cardamom (Loose) (50 g) | 5% |  |
| Oil, Ghee & Masala | Black Pepper (Loose) (100 g) | 5% |  |
| Oil, Ghee & Masala | Nutmeg (Loose) (100 g) | 5% |  |
| Oil, Ghee & Masala | Mace (Loose) (50 g) | 5% |  |
| Oil, Ghee & Masala | Dry Red Chilli (Loose) (100 g) | 5% |  |
| Oil, Ghee & Masala | Turmeric Fingers (Loose) (100 g) | 5% |  |
| Oil, Ghee & Masala | Organic Turmeric Powder (Loose) (100 g) | 5% |  |
| Oil, Ghee & Masala | Organic Chilli Powder (Loose) (100 g) | 5% |  |
| Oil, Ghee & Masala | Organic Coriander Powder (Loose) (100 g) | 5% |  |
| Oil, Ghee & Masala | Organic Black Pepper (Loose) (100 g) | 5% |  |
| Oil, Ghee & Masala | Organic Cumin Seeds (Loose) (100 g) | 5% |  |
| Oil, Ghee & Masala | Organic Green Cardamom (Loose) (50 g) | 5% |  |
| Dairy, Bread & Eggs | Amul Toned Milk (500 ml) | 0% |  |
| Dairy, Bread & Eggs | Heritage Full Cream Milk (500 ml) | 0% |  |
| Dairy, Bread & Eggs | Akshayakalpa Organic Milk (500 ml) | 0% |  |
| Dairy, Bread & Eggs | Country Delight Cow Milk (1 L) | 0% |  |
| Dairy, Bread & Eggs | Britannia Sandwich Bread (400 g) | 0% |  |
| Dairy, Bread & Eggs | Harvest Gold Sandwich Bread (400 g) | 0% |  |
| Dairy, Bread & Eggs | The Baker's Dozen Sourdough Bread (300 g) | 0% |  |
| Dairy, Bread & Eggs | English Oven Brown Bread (400 g) | 0% |  |
| Dairy, Bread & Eggs | Britannia Pav (6 pcs) | 0% |  |
| Dairy, Bread & Eggs | English Oven Burger Buns (4 pcs) | 0% |  |
| Dairy, Bread & Eggs | English Oven Garlic Bread (200 g) | 5% |  |
| Dairy, Bread & Eggs | The Baker's Dozen Pita Bread (4 pcs) | 0% |  |
| Dairy, Bread & Eggs | Eggoz Brown Eggs (6 pcs) | 0% |  |
| Dairy, Bread & Eggs | Keggs Chicken Eggs (12 pcs) | 0% |  |
| Dairy, Bread & Eggs | Eggoz Desi Eggs (6 pcs) | 0% |  |
| Dairy, Bread & Eggs | Keggs Omega-3 Eggs (6 pcs) | 0% |  |
| Dairy, Bread & Eggs | Quail Eggs (12 pcs) | 0% |  |
| Dairy, Bread & Eggs | Amul Curd (400 g) | 5% | Curd and yogurt, packed: 5% |
| Dairy, Bread & Eggs | Heritage Curd (500 g) | 5% | Curd and yogurt, packed: 5% |
| Dairy, Bread & Eggs | Epigamia Greek Yogurt (90 g) | 5% | Curd and yogurt, packed: 5% |
| Dairy, Bread & Eggs | Milky Mist Greek Yogurt (100 g) | 5% | Curd and yogurt, packed: 5% |
| Dairy, Bread & Eggs | iD Fresh Idli Dosa Batter (1 kg) | 5% |  |
| Dairy, Bread & Eggs | MTR Idli Dosa Batter (1 kg) | 5% |  |
| Dairy, Bread & Eggs | iD Fresh Ragi Dosa Batter (1 kg) | 5% |  |
| Dairy, Bread & Eggs | Soyfit Tofu (200 g) | 5% |  |
| Dairy, Bread & Eggs | Health On Plants Tofu (200 g) | 5% |  |
| Dairy, Bread & Eggs | Amul Khoa (200 g) | 5% |  |
| Dairy, Bread & Eggs | Milky Mist Khoa (200 g) | 5% |  |
| Dairy, Bread & Eggs | Amul Lassi (200 ml) | 5% | Lassi and buttermilk (HSN 0403): 5% |
| Dairy, Bread & Eggs | Heritage Lassi (200 ml) | 5% | Lassi and buttermilk (HSN 0403): 5% |
| Dairy, Bread & Eggs | Amul Buttermilk (200 ml) | 5% | Lassi and buttermilk (HSN 0403): 5% |
| Dairy, Bread & Eggs | Heritage Buttermilk (200 ml) | 5% | Lassi and buttermilk (HSN 0403): 5% |
| Dairy, Bread & Eggs | Amul Fresh Cream (250 ml) | 5% |  |
| Dairy, Bread & Eggs | Milky Mist Fresh Cream (200 ml) | 5% |  |
| Dairy, Bread & Eggs | Nestle Everyday Dairy Whitener (400 g) | 5% |  |
| Dairy, Bread & Eggs | Amul Skimmed Milk Powder (500 g) | 5% |  |
| Dairy, Bread & Eggs | Local Bakery White Bread (400 g) | 0% |  |
| Dairy, Bread & Eggs | Local Bakery Multigrain Bread (400 g) | 0% |  |
| Dairy, Bread & Eggs | Local Bakery Sourdough Bread (400 g) | 0% |  |
| Dairy, Bread & Eggs | Local Bakery Rye Bread (400 g) | 0% |  |
| Dairy, Bread & Eggs | Local Bakery Ladi Pav (6 pcs) | 0% |  |
| Dairy, Bread & Eggs | Local Bakery Burger Buns (4 pcs) | 0% |  |
| Dairy, Bread & Eggs | Local Bakery Hot Dog Buns (4 pcs) | 0% |  |
| Dairy, Bread & Eggs | Local Bakery Pita Bread (4 pcs) | 0% |  |
| Dairy, Bread & Eggs | Local Bakery Tortilla Wraps (6 pcs) | 5% |  |
| Dairy, Bread & Eggs | Local Bakery Garlic Bread (1 pc) | 5% |  |
| Dairy, Bread & Eggs | Farm Eggs (White) (12 pcs) | 0% |  |
| Dairy, Bread & Eggs | Farm Eggs (Brown) (12 pcs) | 0% |  |
| Dairy, Bread & Eggs | Farm Eggs (Free-Range) (12 pcs) | 0% |  |
| Dairy, Bread & Eggs | Farm Eggs (Country) (12 pcs) | 0% |  |
| Dairy, Bread & Eggs | Local Idli Dosa Batter (1 kg) | 5% |  |
| Dairy, Bread & Eggs | Local Multigrain Dosa Batter (1 kg) | 5% |  |
| Dairy, Bread & Eggs | Local Ragi Dosa Batter (1 kg) | 5% |  |
| Dairy, Bread & Eggs | Local Millet Dosa Batter (1 kg) | 5% |  |
| Bakery & Biscuits | Britannia Rusk (300 g) | 5% | Biscuits, cakes, pastries and rusks (HSN 1905): 5% |
| Bakery & Biscuits | Parle Rusk (300 g) | 5% | Biscuits, cakes, pastries and rusks (HSN 1905): 5% |
| Bakery & Biscuits | The Baker's Dozen Sourdough Bread (400 g) | 0% |  |
| Dry Fruits & Cereals | Happilo Cashews (500 g) | 5% | Dry fruits, nuts and dates (HSN 0801-0813 / 2008): 5% |
| Dry Fruits & Cereals | Farmley Cashews (250 g) | 5% | Dry fruits, nuts and dates (HSN 0801-0813 / 2008): 5% |
| Dry Fruits & Cereals | Happilo Raisins (250 g) | 5% | Dry fruits, nuts and dates (HSN 0801-0813 / 2008): 5% |
| Dry Fruits & Cereals | Farmley Raisins (250 g) | 5% | Dry fruits, nuts and dates (HSN 0801-0813 / 2008): 5% |
| Dry Fruits & Cereals | Quaker Oats (1 kg) | 5% |  |
| Dry Fruits & Cereals | Saffola Oats (1 kg) | 5% |  |
| Dry Fruits & Cereals | Tata Sampann Broken Wheat Daliya (500 g) | 5% |  |
| Dry Fruits & Cereals | Rajdhani Broken Wheat Daliya (500 g) | 5% |  |
| Dry Fruits & Cereals | True Elements Chia Seeds (250 g) | 5% |  |
| Dry Fruits & Cereals | Yoga Bar Chia Seeds (200 g) | 5% |  |
| Dry Fruits & Cereals | True Elements Sunflower Seeds (250 g) | 5% |  |
| Dry Fruits & Cereals | Farmley Sunflower Seeds (200 g) | 5% |  |
| Dry Fruits & Cereals | Tata Sampann Poha (500 g) | 5% |  |
| Dry Fruits & Cereals | 24 Mantra Organic Poha (500 g) | 5% |  |
| Dry Fruits & Cereals | Bagrry's Steel Cut Oats (1 kg) | 5% | Dry fruits, nuts and dates (HSN 0801-0813 / 2008): 5% |
| Dry Fruits & Cereals | True Elements Steel Cut Oats (1 kg) | 5% | Dry fruits, nuts and dates (HSN 0801-0813 / 2008): 5% |
| Dry Fruits & Cereals | True Elements Hemp Seeds (150 g) | 5% | Dry fruits, nuts and dates (HSN 0801-0813 / 2008): 5% |
| Dry Fruits & Cereals | Urban Platter Hemp Seeds (200 g) | 5% | Dry fruits, nuts and dates (HSN 0801-0813 / 2008): 5% |
| Dry Fruits & Cereals | California Almonds (Loose) (250 g) | 5% | Dry fruits, nuts and dates (HSN 0801-0813 / 2008): 5% |
| Dry Fruits & Cereals | Mamra Almonds (Loose) (250 g) | 5% | Dry fruits, nuts and dates (HSN 0801-0813 / 2008): 5% |
| Dry Fruits & Cereals | Gurbandi Almonds (Loose) (250 g) | 5% | Dry fruits, nuts and dates (HSN 0801-0813 / 2008): 5% |
| Dry Fruits & Cereals | W240 Cashews (Loose) (250 g) | 5% | Dry fruits, nuts and dates (HSN 0801-0813 / 2008): 5% |
| Dry Fruits & Cereals | W320 Cashews (Loose) (250 g) | 5% | Dry fruits, nuts and dates (HSN 0801-0813 / 2008): 5% |
| Dry Fruits & Cereals | Split Cashews (Loose) (250 g) | 5% | Dry fruits, nuts and dates (HSN 0801-0813 / 2008): 5% |
| Dry Fruits & Cereals | Green Raisins (Loose) (250 g) | 5% | Dry fruits, nuts and dates (HSN 0801-0813 / 2008): 5% |
| Dry Fruits & Cereals | Golden Raisins (Loose) (250 g) | 5% | Dry fruits, nuts and dates (HSN 0801-0813 / 2008): 5% |
| Dry Fruits & Cereals | Black Raisins (Loose) (250 g) | 5% | Dry fruits, nuts and dates (HSN 0801-0813 / 2008): 5% |
| Dry Fruits & Cereals | Roasted Salted Pistachios (Loose) (250 g) | 5% | Dry fruits, nuts and dates (HSN 0801-0813 / 2008): 5% |
| Dry Fruits & Cereals | Pistachio Kernels (Loose) (250 g) | 5% | Dry fruits, nuts and dates (HSN 0801-0813 / 2008): 5% |
| Dry Fruits & Cereals | Walnut Kernels (Loose) (250 g) | 5% | Dry fruits, nuts and dates (HSN 0801-0813 / 2008): 5% |
| Dry Fruits & Cereals | In-Shell Walnuts (Loose) (250 g) | 5% | Dry fruits, nuts and dates (HSN 0801-0813 / 2008): 5% |
| Dry Fruits & Cereals | Dried Figs (Loose) (250 g) | 5% | Dry fruits, nuts and dates (HSN 0801-0813 / 2008): 5% |
| Dry Fruits & Cereals | Dried Apricots (Loose) (250 g) | 5% | Dry fruits, nuts and dates (HSN 0801-0813 / 2008): 5% |
| Dry Fruits & Cereals | Macadamia Nuts (Loose) (250 g) | 5% | Dry fruits, nuts and dates (HSN 0801-0813 / 2008): 5% |
| Dry Fruits & Cereals | Pecan Nuts (Loose) (250 g) | 5% | Dry fruits, nuts and dates (HSN 0801-0813 / 2008): 5% |
| Dry Fruits & Cereals | Hazelnuts (Loose) (250 g) | 5% | Dry fruits, nuts and dates (HSN 0801-0813 / 2008): 5% |
| Dry Fruits & Cereals | Corn Flakes (Loose) (500 g) | 5% | Corn flakes, muesli and other cereal preparations (HSN 1904): 5% |
| Dry Fruits & Cereals | Honey Corn Flakes (Loose) (500 g) | 5% | Corn flakes, muesli and other cereal preparations (HSN 1904): 5% |
| Dry Fruits & Cereals | Organic Almonds (Loose) (250 g) | 5% | Dry fruits, nuts and dates (HSN 0801-0813 / 2008): 5% |
| Dry Fruits & Cereals | Organic Cashews (Loose) (250 g) | 5% | Dry fruits, nuts and dates (HSN 0801-0813 / 2008): 5% |
| Dry Fruits & Cereals | Organic Raisins (Loose) (250 g) | 5% | Dry fruits, nuts and dates (HSN 0801-0813 / 2008): 5% |
| Dry Fruits & Cereals | Steel-Cut Oats (Loose) (500 g) | 5% | Dry fruits, nuts and dates (HSN 0801-0813 / 2008): 5% |
| Dry Fruits & Cereals | Granola (Loose) (500 g) | 5% | Dry fruits, nuts and dates (HSN 0801-0813 / 2008): 5% |
| Dry Fruits & Cereals | Chia Seeds (Loose) (250 g) | 5% | Dry fruits, nuts and dates (HSN 0801-0813 / 2008): 5% |
| Dry Fruits & Cereals | Hemp Seeds (Loose) (250 g) | 5% | Dry fruits, nuts and dates (HSN 0801-0813 / 2008): 5% |
| Dry Fruits & Cereals | Pumpkin Seeds (Loose) (250 g) | 5% | Dry fruits, nuts and dates (HSN 0801-0813 / 2008): 5% |
| Dry Fruits & Cereals | Local Mixed Dry Fruit Gift Box (500 g) | 5% | Dry fruits, nuts and dates (HSN 0801-0813 / 2008): 5% |
| Dry Fruits & Cereals | Local Roasted Nut Gift Hamper (500 g) | 5% | Dry fruits, nuts and dates (HSN 0801-0813 / 2008): 5% |
| Dry Fruits & Cereals | Local Dry Fruit Gift Tin (400 g) | 5% | Dry fruits, nuts and dates (HSN 0801-0813 / 2008): 5% |
| Chicken, Meat & Fish | Licious Chicken Curry Cut (500 g) | 0% |  |
| Chicken, Meat & Fish | FreshToHome Chicken Boneless (500 g) | 0% |  |
| Chicken, Meat & Fish | Licious Chicken Liver (250 g) | 0% |  |
| Chicken, Meat & Fish | FreshToHome Chicken Gizzard (250 g) | 0% |  |
| Chicken, Meat & Fish | Duck (1 kg) | 0% |  |
| Chicken, Meat & Fish | Turkey (1 kg) | 0% |  |
| Chicken, Meat & Fish | Licious Rohu Fish (500 g) | 0% |  |
| Chicken, Meat & Fish | FreshToHome Catla Fish (500 g) | 0% |  |
| Chicken, Meat & Fish | Licious Seer Fish (500 g) | 0% |  |
| Chicken, Meat & Fish | FreshToHome Pomfret (500 g) | 0% |  |
| Chicken, Meat & Fish | Licious Prawns (250 g) | 0% |  |
| Chicken, Meat & Fish | FreshToHome Squid (250 g) | 0% |  |
| Chicken, Meat & Fish | ITC Master Chef Frozen Prawns (250 g) | 5% |  |
| Chicken, Meat & Fish | Licious Frozen Fish Fillets (250 g) | 5% |  |
| Chicken, Meat & Fish | Licious Goat Meat Curry Cut (500 g) | 0% |  |
| Chicken, Meat & Fish | FreshToHome Goat Meat Mince (500 g) | 0% |  |
| Chicken, Meat & Fish | Sheep Meat Curry Cut (500 g) | 0% |  |
| Chicken, Meat & Fish | Sheep Meat Boneless (500 g) | 0% |  |
| Chicken, Meat & Fish | Mutton Liver (250 g) | 0% |  |
| Chicken, Meat & Fish | Mutton Trotters (Pack of 4) | 0% |  |
| Kitchenware & Appliances | Cello Plastic Water Bottles (Pack of 3) | 18% |  |
| Kitchenware & Appliances | Milton Vacuum Flask (1 pc) | 18% |  |
| Kitchenware & Appliances | Cello Vacuum Flask (1 pc) | 18% |  |
| Kitchenware & Appliances | Milton Kitchen Funnel (1 pc) | 18% |  |
| Kitchenware & Appliances | Wonderchef Measuring Spoons (1 set) | 18% |  |
| Kitchenware & Appliances | Borosil Glass Tumblers (6 pcs) | 18% |  |
| Kitchenware & Appliances | Borosil Glass Coffee Mugs (Pack of 2) | 18% |  |
| Kitchenware & Appliances | Cello Travel Mug (1 pc) | 18% |  |
| Kitchenware & Appliances | Cello Plastic Storage Containers (Pack of 3) | 18% |  |
| Kitchenware & Appliances | Borosil Glass Storage Jars (Pack of 3) | 18% |  |
| Kitchenware & Appliances | Cello Spice Jars (6 pcs) | 18% |  |
| Kitchenware & Appliances | Ocean Highball Glasses (6 pcs) | 18% |  |
| Kitchenware & Appliances | Borosil Shot Glasses (6 pcs) | 18% |  |
| Kitchenware & Appliances | Milton Ice Bucket (1 pc) | 18% |  |
| Kitchenware & Appliances | Cello Ice Cube Trays (Pack of 2) | 18% |  |
| Kitchenware & Appliances | Milton Kids Lunch Box (1 pc) | 18% |  |
| Kitchenware & Appliances | Cello Kids Lunch Box (1 pc) | 18% |  |
| Kitchenware & Appliances | Victorinox Paring Knife (1 pc) | 18% |  |
| Kitchenware & Appliances | Prestige Utility Knife (1 pc) | 18% |  |
| Kitchenware & Appliances | Joseph Joseph Chopping Board (1 pc) | 18% |  |
| Kitchenware & Appliances | Pigeon Manual Chopper (1 pc) | 18% |  |
| Kitchenware & Appliances | Prestige Electric Chopper (1 pc) | 18% |  |
| Kitchenware & Appliances | La Opala Dinner Set (1 set) | 18% |  |
| Kitchenware & Appliances | Corelle Dinner Set (1 set) | 18% |  |
| Kitchenware & Appliances | Milton Casserole (1 pc) | 18% |  |
| Kitchenware & Appliances | Borosil Glass Serving Bowl (1 pc) | 18% |  |
| Kitchenware & Appliances | Preethi Mixer Grinder (1 pc) | 18% |  |
| Kitchenware & Appliances | Philips Mixer Grinder (1 pc) | 18% |  |
| Kitchenware & Appliances | Prestige Induction Cooktop (1 pc) | 18% |  |
| Kitchenware & Appliances | Pigeon Electric Kettle (1 pc) | 18% |  |
| Kitchenware & Appliances | Philips Toaster (1 pc) | 18% |  |
| Kitchenware & Appliances | Bajaj Sandwich Maker (1 pc) | 18% |  |
| Kitchenware & Appliances | Prestige Juicer (1 pc) | 18% |  |
| Kitchenware & Appliances | Origami Kitchen Towel (2 rolls) | 18% |  |
| Kitchenware & Appliances | Premier Facial Tissues (200 sheets) | 18% |  |
| Kitchenware & Appliances | CHUK Disposable Plates (25 pcs) | 18% |  |
| Kitchenware & Appliances | Ecoware Disposable Bowls (25 pcs) | 18% |  |
| Kitchenware & Appliances | Freshwrapp Aluminium Foil (9 m) | 18% |  |
| Kitchenware & Appliances | Oddy Cling Wrap (30 m) | 18% |  |
| Chips & Namkeen | ACT II Popcorn Kernels (500 g) | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 5% |
| Chips & Namkeen | Urban Platter Mushroom Popcorn Kernels (500 g) | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 5% |
| Chips & Namkeen | Lijjat Urad Papad (200 g) | 0% |  |
| Chips & Namkeen | Haldiram's Moong Papad (200 g) | 0% |  |
| Chips & Namkeen | Bambino Fryums (400 g) | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 5% |
| Chips & Namkeen | Local Salted Potato Wafers (250 g) | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 5% |
| Chips & Namkeen | Local Masala Potato Wafers (250 g) | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 5% |
| Chips & Namkeen | Local Cream & Onion Potato Wafers (250 g) | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 5% |
| Chips & Namkeen | Kerala-Style Banana Chips (Loose) (250 g) | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 5% |
| Chips & Namkeen | Chilli Banana Chips (Loose) (250 g) | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 5% |
| Chips & Namkeen | Tapioca Chips (Loose) (250 g) | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 5% |
| Chips & Namkeen | Local Puffed Rice Snack (250 g) | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 5% |
| Chips & Namkeen | Local Masala Corn Puffs (250 g) | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 5% |
| Chips & Namkeen | Aloo Bhujia (Loose) (250 g) | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 5% |
| Chips & Namkeen | Bikaneri Bhujia (Loose) (250 g) | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 5% |
| Chips & Namkeen | Bombay Mixture (Loose) (250 g) | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 5% |
| Chips & Namkeen | South Indian Mixture (Loose) (250 g) | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 5% |
| Chips & Namkeen | Navratan Mixture (Loose) (250 g) | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 5% |
| Chips & Namkeen | Plain Sev (Loose) (250 g) | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 5% |
| Chips & Namkeen | Ratlami Sev (Loose) (250 g) | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 5% |
| Chips & Namkeen | Masala Sev (Loose) (250 g) | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 5% |
| Chips & Namkeen | Fried Moong Dal (Loose) (250 g) | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 5% |
| Chips & Namkeen | Fried Chana Dal (Loose) (250 g) | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 5% |
| Chips & Namkeen | Masala Peanuts (Loose) (250 g) | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 5% |
| Chips & Namkeen | Murukku (Loose) (250 g) | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 5% |
| Chips & Namkeen | Local Salted Tortilla Chips (250 g) | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 5% |
| Chips & Namkeen | Local Cheese Tortilla Chips (250 g) | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 5% |
| Chips & Namkeen | Local Chilli Tortilla Chips (250 g) | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 5% |
| Chips & Namkeen | Roasted Makhana (Loose) (100 g) | 5% | Roasted makhana snack: 5% |
| Chips & Namkeen | Roasted Chana (Loose) (250 g) | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 5% |
| Chips & Namkeen | Roasted Peanuts (Loose) (250 g) | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 5% |
| Chips & Namkeen | Local Jowar Puffs (100 g) | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 5% |
| Chips & Namkeen | Local Ragi Chips (250 g) | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 5% |
| Chips & Namkeen | Trail Mix (Loose) (250 g) | 5% | Roasted nuts and nut mixes (HSN 2008): 5% |
| Chips & Namkeen | Roasted Seed Mix (Loose) (250 g) | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 5% |
| Chips & Namkeen | Local Salted Popcorn (100 g) | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 5% |
| Chips & Namkeen | Local Cheese Popcorn (100 g) | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 5% |
| Chips & Namkeen | Local Caramel Popcorn (100 g) | 5% | Ready or microwave popcorn (prepared cereal, HSN 1904 / 2008): 5% |
| Chips & Namkeen | Popcorn Kernels (Loose) (1 kg) | 0% |  |
| Chips & Namkeen | Mushroom Popcorn Kernels (Loose) (1 kg) | 0% |  |
| Chips & Namkeen | Local Urad Papad (250 g) | 0% |  |
| Chips & Namkeen | Local Moong Papad (250 g) | 0% |  |
| Chips & Namkeen | Local Rice Papad (250 g) | 0% |  |
| Chips & Namkeen | Wheel Fryums (Loose) (250 g) | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 5% |
| Chips & Namkeen | Tube Fryums (Loose) (250 g) | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 5% |
| Chips & Namkeen | Alphabet Fryums (Loose) (250 g) | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 5% |
| Chips & Namkeen | Local Kettle-Cooked Potato Chips (250 g) | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 5% |
| Chips & Namkeen | Local Baked Potato Chips (250 g) | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 5% |
| Chips & Namkeen | Chilli Roasted Cashews (Loose) (250 g) | 5% | Roasted nuts and nut mixes (HSN 2008): 5% |
| Chips & Namkeen | Rosemary Roasted Almonds (Loose) (250 g) | 5% | Roasted nuts and nut mixes (HSN 2008): 5% |
| Chips & Namkeen | Local Namkeen Gift Box (4 x 250 g) | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 5% |
| Chips & Namkeen | Local Snack Combo Pack (Pack of 3) | 5% | Chips, namkeen, bhujia and extruded snacks (HSN 2005 / 2106 / 1904): 5% |
| Sweets & Chocolates | Haldiram's Peda (250 g) | 5% |  |
| Sweets & Chocolates | Bikanervala Peda (250 g) | 5% |  |
| Sweets & Chocolates | Haldiram's Gulab Jamun (1 kg) | 5% |  |
| Sweets & Chocolates | Bikanervala Gulab Jamun (1 kg) | 5% |  |
| Sweets & Chocolates | Haldiram's Soan Papdi (500 g) | 5% |  |
| Sweets & Chocolates | Bikaji Soan Papdi (500 g) | 5% |  |
| Sweets & Chocolates | Pulla Reddy Ariselu (250 g) | 5% |  |
| Sweets & Chocolates | Almond House Boondi Laddu (250 g) | 5% |  |
| Drinks & Juices | Ice Cubes (1 kg) | 5% |  |
| Drinks & Juices | Fresh Tender Coconut (1 pc) | 0% |  |
| Drinks & Juices | Large Fresh Tender Coconut (1 pc) | 0% |  |
| Tea, Coffee & Milk Drinks | Tata Tea CTC Black Tea (500 g) | 5% | Tea and coffee beans or powder: 5% before and after |
| Tea, Coffee & Milk Drinks | Brooke Bond Red Label Black Tea (500 g) | 5% | Tea and coffee beans or powder: 5% before and after |
| Tea, Coffee & Milk Drinks | Tata Tea Masala Tea (250 g) | 5% | Tea and coffee beans or powder: 5% before and after |
| Tea, Coffee & Milk Drinks | Wagh Bakri Masala Tea (250 g) | 5% | Tea and coffee beans or powder: 5% before and after |
| Tea, Coffee & Milk Drinks | Cothas Filter Coffee Powder (500 g) | 5% | Tea and coffee beans or powder: 5% before and after |
| Tea, Coffee & Milk Drinks | Narasu's Filter Coffee Powder (500 g) | 5% | Tea and coffee beans or powder: 5% before and after |
| Tea, Coffee & Milk Drinks | Blue Tokai Whole Bean Coffee (250 g) | 5% | Tea and coffee beans or powder: 5% before and after |
| Tea, Coffee & Milk Drinks | Third Wave Coffee Whole Bean Coffee (250 g) | 5% | Tea and coffee beans or powder: 5% before and after |
| Tea, Coffee & Milk Drinks | Lipton Green Tea (25 pcs) | 5% | Tea and coffee beans or powder: 5% before and after |
| Tea, Coffee & Milk Drinks | Tetley Green Tea (30 pcs) | 5% | Tea and coffee beans or powder: 5% before and after |
| Tea, Coffee & Milk Drinks | Tea Trunk Matcha (30 g) | 5% | Tea and coffee beans or powder: 5% before and after |
| Tea, Coffee & Milk Drinks | Vahdam Matcha (50 g) | 5% | Tea and coffee beans or powder: 5% before and after |
| Tea, Coffee & Milk Drinks | Taj Mahal Tea Bags (50 pcs) | 5% | Tea and coffee beans or powder: 5% before and after |
| Tea, Coffee & Milk Drinks | Tetley Tea Bags (50 pcs) | 5% | Tea and coffee beans or powder: 5% before and after |
| Tea, Coffee & Milk Drinks | Vahdam Whole Leaf Black Tea (100 g) | 5% | Tea and coffee beans or powder: 5% before and after |
| Tea, Coffee & Milk Drinks | Tea Trunk Whole Leaf Black Tea (100 g) | 5% | Tea and coffee beans or powder: 5% before and after |
| Tea, Coffee & Milk Drinks | Blue Tokai Single-Origin Ground Coffee (250 g) | 5% | Tea and coffee beans or powder: 5% before and after |
| Tea, Coffee & Milk Drinks | Third Wave Coffee Single-Origin Ground Coffee (250 g) | 5% | Tea and coffee beans or powder: 5% before and after |
| Instant Food | iD Fresh Idli & Dosa Batter (1 kg) | 5% | Instant and ready food: noodles, pasta, soups, frozen snacks and mixes (HSN 1902 / 2004 / 2104 / 2106): 5% |
| Instant Food | MTR Idli & Dosa Batter (1 kg) | 5% | Instant and ready food: noodles, pasta, soups, frozen snacks and mixes (HSN 1902 / 2004 / 2104 / 2106): 5% |
| Instant Food | Local Veg Ramen Meal Kit (250 g) | 5% | Instant and ready food: noodles, pasta, soups, frozen snacks and mixes (HSN 1902 / 2004 / 2104 / 2106): 5% |
| Instant Food | Local Mushroom Risotto Kit (250 g) | 5% | Instant and ready food: noodles, pasta, soups, frozen snacks and mixes (HSN 1902 / 2004 / 2104 / 2106): 5% |
| Instant Food | Local Pasta Sauce (500 g) | 5% | Instant and ready food: noodles, pasta, soups, frozen snacks and mixes (HSN 1902 / 2004 / 2104 / 2106): 5% |
| Sauces & Spreads | Dabur Honey (500 g) | 5% |  |
| Sauces & Spreads | Patanjali Honey (500 g) | 5% |  |
| Paan Corner | Prestige Kitchen Lighter (1 pc) | 18% |  |
| Paan Corner | Pigeon Kitchen Lighter (1 pc) | 18% |  |
| Paan Corner | Paan Chuna (Slaked Lime) (50 g) | 5% |  |
| Bath & Body | Dove Body Wash (250 ml) | 18% |  |
| Bath & Body | Nivea Body Wash (250 ml) | 18% |  |
| Bath & Body | mCaffeine Coffee Body Scrub (100 g) | 18% |  |
| Bath & Body | The Body Shop Body Scrub (200 ml) | 18% |  |
| Bath & Body | Listerine Mouthwash (250 ml) | 18% | Mouthwash: not in the cuts as I recall them (only toothpaste, tooth powder and toothbrushes); the CA checks |
| Bath & Body | Colgate Plax Mouthwash (250 ml) | 18% | Mouthwash: not in the cuts as I recall them (only toothpaste, tooth powder and toothbrushes); the CA checks |
| Bath & Body | Dettol Liquid Handwash (200 ml) | 18% |  |
| Bath & Body | Lifebuoy Liquid Handwash (190 ml) | 18% |  |
| Bath & Body | Dettol Handwash Refill (750 ml) | 18% |  |
| Bath & Body | Lifebuoy Handwash Refill (750 ml) | 18% |  |
| Bath & Body | Fogg Body Spray (150 ml) | 18% |  |
| Bath & Body | Engage Deodorant (150 ml) | 18% |  |
| Bath & Body | Bella Vita Perfume (100 ml) | 18% |  |
| Bath & Body | Skinn by Titan Perfume (50 ml) | 18% |  |
| Bath & Body | Vega Bath Loofah (1 pc) | 18% |  |
| Bath & Body | The Body Shop Bath Sponge (1 pc) | 18% |  |
| Bath & Body | Cello Soap Case (1 pc) | 18% |  |
| Bath & Body | Milton Soap Dispenser (1 pc) | 18% |  |
| Bath & Body | Nivea Roll-On Deodorant (50 ml) | 18% |  |
| Bath & Body | Dove Roll-On Deodorant (50 ml) | 18% |  |
| Bath & Body | Vaseline Petroleum Jelly (100 g) | 18% |  |
| Bath & Body | Moisturex Moisturising Cream (100 g) | 18% |  |
| Bath & Body | The Body Shop Bath Gift Set (1 set) | 18% |  |
| Bath & Body | Nivea Bath Gift Set (1 set) | 18% |  |
| Bath & Body | Skinn by Titan Fragrance Gift Set (1 set) | 18% |  |
| Bath & Body | Bella Vita Fragrance Gift Set (1 set) | 18% |  |
| Hair | Dove Conditioner (180 ml) | 18% |  |
| Hair | Pantene Conditioner (180 ml) | 18% |  |
| Hair | L'Oreal Paris Hair Mask (200 ml) | 18% |  |
| Hair | Matrix Hair Mask (200 g) | 18% |  |
| Hair | Godrej Expert Hair Colour (1 pack) | 18% |  |
| Hair | Garnier Color Naturals Hair Colour (1 pack) | 18% |  |
| Hair | L'Oreal Paris Root Touch-Up Spray (75 ml) | 18% |  |
| Hair | BBlunt Temporary Hair Colour (100 ml) | 18% |  |
| Hair | Brylcreem Hair Cream (100 ml) | 18% |  |
| Hair | Set Wet Hair Cream (100 ml) | 18% |  |
| Hair | Livon Hair Serum (100 ml) | 18% |  |
| Hair | Streax Hair Serum (100 ml) | 18% |  |
| Hair | Minimalist Scalp Serum (30 ml) | 18% |  |
| Hair | The Ordinary Scalp Serum (60 ml) | 18% |  |
| Hair | Set Wet Hair Gel (100 ml) | 18% |  |
| Hair | Gatsby Hair Wax (75 g) | 18% |  |
| Hair | L'Oreal Paris Hair Spray (250 ml) | 18% |  |
| Hair | TRESemme Hair Spray (200 ml) | 18% |  |
| Hair | Philips Hair Dryer (1 pc) | 18% |  |
| Hair | Havells Hair Dryer (1 pc) | 18% |  |
| Hair | Philips Hair Straightener (1 pc) | 18% |  |
| Hair | Vega Hair Straightener (1 pc) | 18% |  |
| Hair | Philips Beard Trimmer (1 pc) | 18% |  |
| Hair | Braun Beard Trimmer (1 pc) | 18% |  |
| Skin & Face | Pond's Face Moisturiser (100 ml) | 18% |  |
| Skin & Face | Nivea Face Cream (100 ml) | 18% |  |
| Skin & Face | CeraVe Moisturising Cream (177 ml) | 18% |  |
| Skin & Face | Cetaphil Moisturising Cream (80 g) | 18% |  |
| Skin & Face | Vaseline Body Lotion (400 ml) | 18% |  |
| Skin & Face | Nivea Body Lotion (400 ml) | 18% |  |
| Skin & Face | Parachute Body Oil (250 ml) | 18% |  |
| Skin & Face | Dabur Massage Oil (200 ml) | 18% |  |
| Skin & Face | Neutrogena Sunscreen Lotion (88 ml) | 18% |  |
| Skin & Face | Lakme Sunscreen (50 ml) | 18% |  |
| Skin & Face | Neutrogena Sunscreen Spray (150 ml) | 18% |  |
| Skin & Face | Minimalist Sunscreen Stick (20 g) | 18% |  |
| Skin & Face | Cetaphil Gentle Skin Cleanser (125 ml) | 18% |  |
| Skin & Face | Simple Face Wash (150 ml) | 18% |  |
| Skin & Face | Garnier Micellar Water (125 ml) | 18% |  |
| Skin & Face | Bioderma Micellar Water (100 ml) | 18% |  |
| Skin & Face | Minimalist Niacinamide Face Serum (30 ml) | 18% |  |
| Skin & Face | The Ordinary Hyaluronic Acid Serum (30 ml) | 18% |  |
| Skin & Face | The Ordinary Squalane Face Oil (30 ml) | 18% |  |
| Skin & Face | Minimalist Face Oil (30 ml) | 18% |  |
| Skin & Face | Nivea Lip Balm (4.8 g) | 18% |  |
| Skin & Face | Vaseline Lip Balm (8 g) | 18% |  |
| Skin & Face | The Derma Co. Under Eye Cream (15 ml) | 18% |  |
| Skin & Face | Plum Under Eye Gel (15 ml) | 18% |  |
| Skin & Face | Himalaya Face Pack (100 g) | 18% |  |
| Skin & Face | Mamaearth Face Mask (100 g) | 18% |  |
| Skin & Face | Garnier Sheet Mask (1 pc) | 18% |  |
| Skin & Face | The Face Shop Sheet Mask (1 pc) | 18% |  |
| Skin & Face | Khadi Natural Multani Mitti (200 g) | 18% |  |
| Skin & Face | Patanjali Multani Mitti (100 g) | 18% |  |
| Skin & Face | Plum Face Toner (200 ml) | 18% |  |
| Skin & Face | Minimalist Face Toner (120 ml) | 18% |  |
| Skin & Face | Dabur Gulabari Rose Water (250 ml) | 18% |  |
| Skin & Face | Kama Ayurveda Rose Water (200 ml) | 18% |  |
| Skin & Face | Minimalist Salicylic Acid Face Wash (100 ml) | 18% |  |
| Skin & Face | The Derma Co. Salicylic Acid Face Wash (100 ml) | 18% |  |
| Skin & Face | COSRX Pimple Patches (24 pcs) | 18% |  |
| Skin & Face | The Derma Co. Pimple Patches (24 pcs) | 18% |  |
| Skin & Face | Bioré Blackhead Strips (6 pcs) | 18% |  |
| Skin & Face | HipHop Blackhead Strips (6 pcs) | 18% |  |
| Skin & Face | Beardo Beard Oil (30 ml) | 18% |  |
| Skin & Face | Ustraa Beard Oil (35 ml) | 18% |  |
| Skin & Face | Gillette Razor (1 pc) | 18% |  |
| Skin & Face | Garnier Men Face Wash (100 g) | 18% |  |
| Skin & Face | Nivea Men Face Wash (100 g) | 18% |  |
| Skin & Face | Vega Tweezers (1 pc) | 18% |  |
| Skin & Face | Kai Facial Razor (Pack of 3) | 18% |  |
| Beauty & Cosmetics | Lakme Lipstick (3.6 g) | 18% |  |
| Beauty & Cosmetics | Maybelline Lipstick (3.9 g) | 18% |  |
| Beauty & Cosmetics | Maybelline Lip Gloss (5.4 ml) | 18% |  |
| Beauty & Cosmetics | Lakme Lip Gloss (5 ml) | 18% |  |
| Beauty & Cosmetics | Maybelline Foundation (30 ml) | 18% |  |
| Beauty & Cosmetics | Lakme Foundation (30 ml) | 18% |  |
| Beauty & Cosmetics | Maybelline Blush (4.5 g) | 18% |  |
| Beauty & Cosmetics | Lakme Blush (6 g) | 18% |  |
| Beauty & Cosmetics | Maybelline Highlighter (8 g) | 18% |  |
| Beauty & Cosmetics | Lakme Highlighter (5 g) | 18% |  |
| Beauty & Cosmetics | Lakme Face Primer (30 ml) | 18% |  |
| Beauty & Cosmetics | Maybelline Face Primer (30 ml) | 18% |  |
| Beauty & Cosmetics | Maybelline Concealer (6 ml) | 18% |  |
| Beauty & Cosmetics | LA Girl Concealer (8 g) | 18% |  |
| Beauty & Cosmetics | Lakme Eyeconic Kajal (0.35 g) | 18% | Kajal pencil sticks stay 18% (only loose kajal is exempt) |
| Beauty & Cosmetics | Maybelline Colossal Kajal (0.35 g) | 18% | Kajal pencil sticks stay 18% (only loose kajal is exempt) |
| Beauty & Cosmetics | Lakme Eyeliner (4.5 ml) | 18% |  |
| Beauty & Cosmetics | Maybelline Eyeliner (3 ml) | 18% |  |
| Beauty & Cosmetics | Maybelline Mascara (9.2 ml) | 18% |  |
| Beauty & Cosmetics | Lakme Mascara (9 ml) | 18% |  |
| Beauty & Cosmetics | Metal Bangles (4 pcs) | 18% | Imitation jewellery is 3% GST, a rate the system does not take: kept at 18% for the CA to decide |
| Beauty & Cosmetics | Artificial Hair Flowers (1 pc) | 18% |  |
| Beauty & Cosmetics | Decorative Forehead Stickers (Pack of 5) | 18% |  |
| Beauty & Cosmetics | Lakme Nail Polish (9 ml) | 18% |  |
| Beauty & Cosmetics | Colorbar Nail Polish (12 ml) | 18% |  |
| Beauty & Cosmetics | Lakme Nail Polish Remover (27 ml) | 18% |  |
| Beauty & Cosmetics | Colorbar Nail Polish Remover (110 ml) | 18% |  |
| Beauty & Cosmetics | Vega Nail Clipper (1 pc) | 18% |  |
| Beauty & Cosmetics | Miniso Nail File (Pack of 2) | 18% |  |
| Beauty & Cosmetics | Vega Makeup Brush Set (1 set) | 18% |  |
| Beauty & Cosmetics | Swiss Beauty Makeup Brush Set (1 set) | 18% |  |
| Beauty & Cosmetics | PAC Makeup Sponge (1 pc) | 18% |  |
| Beauty & Cosmetics | Vega Makeup Sponge (1 pc) | 18% |  |
| Beauty & Cosmetics | Miniso Makeup Mirror (1 pc) | 18% |  |
| Beauty & Cosmetics | IKEA Cosmetic Organiser (1 pc) | 18% |  |
| Beauty & Cosmetics | Lakme Makeup Gift Kit (1 set) | 18% |  |
| Beauty & Cosmetics | Maybelline Makeup Gift Kit (1 set) | 18% |  |
| Feminine Hygiene | Sirona Heat Patches (Pack of 5) | 18% | Heat patches and hot water bags: not in the cuts as I recall them; the CA checks |
| Feminine Hygiene | Pee Safe Heat Patches (Pack of 5) | 18% | Heat patches and hot water bags: not in the cuts as I recall them; the CA checks |
| Feminine Hygiene | Flamingo Hot Water Bag (1 pc) | 18% | Heat patches and hot water bags: not in the cuts as I recall them; the CA checks |
| Feminine Hygiene | Tynor Hot Water Bag (1 pc) | 18% | Heat patches and hot water bags: not in the cuts as I recall them; the CA checks |
| Feminine Hygiene | VWash Intimate Wash (100 ml) | 18% |  |
| Feminine Hygiene | Pee Safe Intimate Wash (100 ml) | 18% |  |
| Feminine Hygiene | Pee Safe Intimate Wipes (10 pcs) | 18% |  |
| Feminine Hygiene | Sirona Intimate Wipes (10 pcs) | 18% |  |
| Feminine Hygiene | Veet Hair Removal Cream (50 g) | 18% |  |
| Feminine Hygiene | Anne French Hair Removal Cream (50 g) | 18% |  |
| Feminine Hygiene | Veet Wax Strips (20 pcs) | 18% |  |
| Feminine Hygiene | Rica Wax (800 ml) | 18% |  |
| Feminine Hygiene | Gillette Venus Razor (1 pc) | 18% |  |
| Feminine Hygiene | Philips Body Trimmer (1 pc) | 18% |  |
| Feminine Hygiene | Palmer's Belly Butter (125 g) | 18% |  |
| Feminine Hygiene | Mamaearth Belly Butter (100 ml) | 18% |  |
| Cleaners & Repellents | Goodknight Mosquito Repellent Liquid Vaporiser Refill (45 ml) | 18% |  |
| Cleaners & Repellents | All Out Mosquito Repellent Liquid Vaporiser Refill (45 ml) | 18% |  |
| Cleaners & Repellents | Dettol Disinfectant Liquid (500 ml) | 18% |  |
| Cleaners & Repellents | Savlon Disinfectant Spray (200 ml) | 18% |  |
| Cleaners & Repellents | Hit Cockroach Spray (400 ml) | 18% |  |
| Cleaners & Repellents | Mortein Cockroach Spray (400 ml) | 18% |  |
| Cleaners & Repellents | Surf Excel Detergent Powder (1 kg) | 18% |  |
| Cleaners & Repellents | Ariel Detergent Powder (1 kg) | 18% |  |
| Cleaners & Repellents | Rin Detergent Bar (4 x 250 g) | 18% |  |
| Cleaners & Repellents | Tide Detergent Bar (4 x 250 g) | 18% |  |
| Cleaners & Repellents | Surf Excel Matic Front Load Liquid Detergent (1 L) | 18% |  |
| Cleaners & Repellents | Ariel Matic Top Load Liquid Detergent (1 L) | 18% |  |
| Cleaners & Repellents | Godrej Ezee Gentle Wash Liquid (1 kg) | 18% |  |
| Cleaners & Repellents | Genteel Gentle Wash Liquid (1 kg) | 18% |  |
| Cleaners & Repellents | Comfort Fabric Conditioner (800 ml) | 18% |  |
| Cleaners & Repellents | Downy Fabric Conditioner (1 L) | 18% |  |
| Cleaners & Repellents | Vanish Stain Remover Powder (400 g) | 18% |  |
| Cleaners & Repellents | Rin Ala Fabric Whitener (500 ml) | 18% |  |
| Cleaners & Repellents | Ujala Liquid Fabric Whitener (250 ml) | 18% |  |
| Cleaners & Repellents | Revive Instant Starch (200 g) | 18% |  |
| Cleaners & Repellents | Vim Dishwash Bar (3 x 200 g) | 18% |  |
| Cleaners & Repellents | Pril Dishwash Bar (3 x 200 g) | 18% |  |
| Cleaners & Repellents | Vim Dishwash Liquid Gel (750 ml) | 18% |  |
| Cleaners & Repellents | Pril Dishwash Liquid (750 ml) | 18% |  |
| Cleaners & Repellents | Finish Dishwasher Detergent Tablets (30 tabs) | 18% |  |
| Cleaners & Repellents | IFB Essentials Dishwasher Detergent Powder (1 kg) | 18% |  |
| Cleaners & Repellents | Scotch-Brite Scrub Pad (Pack of 3) | 18% |  |
| Cleaners & Repellents | Gala Scrub Sponge (Pack of 3) | 18% |  |
| Cleaners & Repellents | Pigeon Bottle Brush (1 pc) | 18% |  |
| Cleaners & Repellents | Chicco Bottle Brush (1 pc) | 18% |  |
| Cleaners & Repellents | Scotch-Brite Microfiber Kitchen Cloth (Pack of 3) | 18% |  |
| Cleaners & Repellents | Gala Microfiber Dishcloth (Pack of 3) | 18% |  |
| Cleaners & Repellents | Harpic Toilet Cleaner Liquid (1 L) | 18% |  |
| Cleaners & Repellents | Domex Toilet Cleaner (1 L) | 18% |  |
| Cleaners & Repellents | Harpic Cistern Toilet Block (1 pc) | 18% |  |
| Cleaners & Repellents | Domex Toilet Rim Block (1 pc) | 18% |  |
| Cleaners & Repellents | Lizol Citrus Floor Cleaner (975 ml) | 18% |  |
| Cleaners & Repellents | Dettol Floor Cleaner (500 ml) | 18% |  |
| Cleaners & Repellents | Gainda Phenyl (1 L) | 18% |  |
| Cleaners & Repellents | Gala Broom (1 pc) | 18% |  |
| Cleaners & Repellents | Scotch-Brite Broom (1 pc) | 18% |  |
| Cleaners & Repellents | Gala Spin Mop (1 set) | 18% |  |
| Cleaners & Repellents | Scotch-Brite Flat Mop (1 pc) | 18% |  |
| Cleaners & Repellents | Gala Toilet Brush (1 pc) | 18% |  |
| Cleaners & Repellents | Scotch-Brite Floor Cleaning Brush (1 pc) | 18% |  |
| Cleaners & Repellents | Beco Garbage Bags (Medium) (30 pcs) | 18% |  |
| Cleaners & Repellents | Ezee Garbage Bags (Large) (30 pcs) | 18% |  |
| Cleaners & Repellents | Beco Compostable Garbage Bags (Small) (30 pcs) | 18% |  |
| Cleaners & Repellents | Ecoware Compostable Garbage Bags (30 pcs) | 18% |  |
| Cleaners & Repellents | Colin Glass Cleaner Spray (500 ml) | 18% |  |
| Cleaners & Repellents | Cif Glass Cleaner Spray (500 ml) | 18% |  |
| Cleaners & Repellents | Pitambari Shining Powder (200 g) | 18% |  |
| Cleaners & Repellents | Brasso Metal Polish (100 ml) | 18% |  |
| Cleaners & Repellents | Kiwi Shoe Polish (Black) (40 g) | 18% |  |
| Cleaners & Repellents | Cherry Blossom Shoe Polish (Brown) (40 g) | 18% |  |
| Cleaners & Repellents | Helios Shoe Cleaner (100 ml) | 18% |  |
| Cleaners & Repellents | Sneakare Sneaker Cleaning Foam (150 ml) | 18% |  |
| Cleaners & Repellents | Kiwi Shoe Brush (1 pc) | 18% |  |
| Cleaners & Repellents | Helios Shoe Brush (1 pc) | 18% |  |
| Cleaners & Repellents | 3M Car Shampoo (250 ml) | 18% |  |
| Cleaners & Repellents | Wavex Waterless Car Wash (350 ml) | 18% |  |
| Cleaners & Repellents | 3M Car Wash Sponge (1 pc) | 18% |  |
| Cleaners & Repellents | Wavex Microfiber Cloth (Pack of 2) | 18% |  |
| Cleaners & Repellents | WD-40 Multipurpose Spray (170 g) | 18% |  |
| Cleaners & Repellents | 3M Multipurpose Lubricant Spray (250 ml) | 18% |  |
| Cleaners & Repellents | IFB Essentials Washing Machine Cleaner (500 g) | 18% |  |
| Cleaners & Repellents | Bosch Washing Machine Cleaner (4 tabs) | 18% |  |
| Cleaners & Repellents | Philips Coffee Machine Descaler (250 ml) | 18% |  |
| Cleaners & Repellents | Bosch Appliance Descaler (6 tabs) | 18% |  |
| Cleaners & Repellents | Cif Kitchen Degreaser Spray (500 ml) | 18% |  |
| Cleaners & Repellents | Mr Muscle Kitchen Cleaner (450 ml) | 18% |  |
| Cleaners & Repellents | Detergent Powder (Unbranded) (1 kg) | 18% |  |
| Cleaners & Repellents | Machine Wash Detergent Powder (Unbranded) (1 kg) | 18% |  |
| Cleaners & Repellents | Laundry Bar (Unbranded) (1 pc) | 18% |  |
| Cleaners & Repellents | Multipurpose Washing Bar (Unbranded) (1 pc) | 18% |  |
| Cleaners & Repellents | Front Load Liquid Detergent (Unbranded) (1 L) | 18% |  |
| Cleaners & Repellents | Top Load Liquid Detergent (Unbranded) (1 L) | 18% |  |
| Cleaners & Repellents | Delicate Wash Liquid (Unbranded) (500 ml) | 18% |  |
| Cleaners & Repellents | Baby Garment Wash (Unbranded) (500 ml) | 18% |  |
| Cleaners & Repellents | Wool Wash Liquid (Unbranded) (500 ml) | 18% |  |
| Cleaners & Repellents | Floral Fabric Softener (Unbranded) (1 L) | 18% |  |
| Cleaners & Repellents | Light-Scent Fabric Softener (Unbranded) (1 L) | 18% |  |
| Cleaners & Repellents | Liquid Laundry Blue (Unbranded) (250 ml) | 18% |  |
| Cleaners & Repellents | Laundry Starch (Unbranded) (500 g) | 18% |  |
| Cleaners & Repellents | Scrub Pad (Unbranded) (Pack of 3) | 18% |  |
| Cleaners & Repellents | Sponge Scrubber (Unbranded) (Pack of 3) | 18% |  |
| Cleaners & Repellents | Bottle Brush (Unbranded) (1 pc) | 18% |  |
| Cleaners & Repellents | Baby Bottle Brush (Unbranded) (1 pc) | 18% |  |
| Cleaners & Repellents | Microfibre Dishcloth (Unbranded) (Pack of 3) | 18% |  |
| Cleaners & Repellents | Cotton Dishcloth (Unbranded) (Pack of 3) | 18% |  |
| Stationery & Games | Paperkraft Undated Diary (1 pc) | 18% |  |
| Stationery & Games | Factor Notes Weekly Planner (1 pc) | 18% |  |
| Stationery & Games | Reynolds Ball Pen (Blue) (Pack of 10) | 18% |  |
| Stationery & Games | Cello Gel Pen (Black) (Pack of 5) | 18% |  |
| Stationery & Games | Camlin Permanent Marker (Black) (Pack of 4) | 18% |  |
| Stationery & Games | Faber-Castell Highlighters (Pack of 5) | 18% |  |
| Stationery & Games | Fevicol White Glue (100 g) | 18% |  |
| Stationery & Games | Fevistik Glue Stick (15 g) | 18% |  |
| Stationery & Games | Scotch Transparent Tape (2 rolls) | 18% |  |
| Stationery & Games | 3M Masking Tape (2 rolls) | 18% |  |
| Stationery & Games | Penguin Random House Fiction Paperback (English) (1 pc) | 0% |  |
| Stationery & Games | HarperCollins Non-Fiction Paperback (English) (1 pc) | 0% |  |
| Stationery & Games | India Today Magazine (1 pc) | 0% |  |
| Stationery & Games | Outlook Magazine (1 pc) | 0% |  |
| Stationery & Games | Skybags School Backpack (1 pc) | 18% |  |
| Stationery & Games | American Tourister School Backpack (1 pc) | 18% |  |
| Stationery & Games | Cello Pencil Box (1 pc) | 18% |  |
| Stationery & Games | Milton School Water Bottle (1 pc) | 18% |  |
| Stationery & Games | Scholastic Children's Story Book (English) (1 pc) | 0% |  |
| Stationery & Games | Penguin Children's Board Book (English) (1 pc) | 0% |  |
| Stationery & Games | Dreamland Publications Activity Book (1 pc) | 0% |  |
| Stationery & Games | Navneet Colouring Activity Book (1 pc) | 0% |  |
| Stationery & Games | Fevicryl Acrylic Colours (1 set) | 18% |  |
| Stationery & Games | Fevicryl Craft Glitter (1 set) | 18% |  |
| Stationery & Games | Funskool Modelling Clay (1 set) | 18% |  |
| Stationery & Games | JK Copier A4 Paper (500 sheets) | 18% |  |
| Stationery & Games | Century A4 Copier Paper (500 sheets) | 18% |  |
| Stationery & Games | Kangaro Stapler (1 pc) | 18% |  |
| Stationery & Games | Deli Paper Punch (1 pc) | 18% |  |
| Stationery & Games | Post-it Sticky Notes (100 sheets) | 18% |  |
| Stationery & Games | Oddy Sticky Notes (Pack of 4) | 18% |  |
| Stationery & Games | Hallmark Gift Wrapping Paper (5 sheets) | 18% |  |
| Stationery & Games | Archies Gift Wrapping Roll (1 pc) | 18% |  |
| Stationery & Games | Archies Paper Gift Bag (1 pc) | 18% |  |
| Stationery & Games | Hallmark Gift Box (1 pc) | 18% |  |
| Stationery & Games | Itsy Bitsy Satin Ribbon (10 m) | 18% |  |
| Stationery & Games | Hobby Ideas Gift Bows (Pack of 10) | 18% |  |
| Stationery & Games | Boldfit Gym Shaker Bottle (1 pc) | 18% |  |
