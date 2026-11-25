# Filling a batch of images-v1 (brief for whoever fills the next batch)

The owner's photo set images-v1 (25 Nov 2026) has 5,823 names. Every name becomes a catalogue product
with every size sold in the Indian market for it, on all three default lists (10-minute, 2-day, B2B).
The names are split into batches of 500, staples first, in `names.json`. You fill one batch at a time
into `batch-NN.json`, in exactly the format below, from your own knowledge (and the brand's own website
where you can reach it). The owner gave a one-time permission for these values to go straight into the
test system's default lists (an exception to "AI never decides", for this catalogue load only), so
**every value carries its source and how sure you are**, and the owner reviews it all before launch.

## Files

| File | What it is |
|---|---|
| `names.json` | Every name once, in batch order: `n`, `batch`, `label` (exactly as the set writes it), other spellings (`also`), the photo's `result` (Matched, Approximate, Representative, Folder1, Missing), `zip` and `file` (where the photo is; null when Missing), its size `w` x `h`, the set's own `details` and `source` notes. Made by `node scripts/catalog/images-v1.mjs plan --rows <zip-rows.json> --zips <folder>`. |
| `matches.json`, `MATCHES.md` | Each name's brand, product and variant as parsed, and the catalogue products it matches (`match`), might be (`possible`: you decide) or clashes with (`conflict`). Made by `... images-v1.mjs match`. |
| `batch-NN.json` | The filled batch. |

## A batch file

```json
{
"set": "images-v1", "batch": 2, "filled_by": "...", "filled_on": "YYYY-MM-DD",
"entries": [
{"label": "Fortune - Besan — Coarse", "zip": "Folder 2/Grocery_Photos_Batch_01.zip", "file": "Approximate/Fortune - Besan — Coarse.jpg", "result": "Approximate",
 "photo": {"review": "approximate: Standard besan pack. Coarse variant unverified."},
 "slug": "fortune-coarse-besan", "existing_slug": null,
 "name": "Fortune Coarse Besan", "brand": "Fortune", "subcategory": "atta-rice-dal-besan-sooji-maida",
 "description": "Coarsely ground gram flour for boondi, ladoo and crisp pakoras. Keep it in an airtight container in a cool, dry place once opened.",
 "is_veg": true, "tax_rate": 5, "tags": ["besan", "gram flour", "mota besan"],
 "sizes": [
   {"unit_label": "500 g", "slug": "fortune-coarse-besan-500g", "mrp": 7000, "price": 7000, "source": "estimate: ...", "confidence": "low"},
   {"unit_label": "1 kg", "slug": "fortune-coarse-besan-1kg", "mrp": 13500, "price": 13500, "source": "estimate: ...", "confidence": "low"}],
 "exists": "doubtful",
 "basis": {"name": {"source": "...", "confidence": "medium"}, "subcategory": {...}, "description": {...}, "is_veg": {...}, "tax_rate": {...}, "tags": {...}},
 "notes": "Not sure this brand sells this exact variant: check before launch."}
]}
```

- **One entry per name of the batch, in `names.json` order**: `label`, `zip`, `file` and `result` copied
  exactly from `names.json` (the checks compare them).
- **`photo.review`**: null when the photo is used as it is (Matched, Folder 1), else why it goes to the
  owner's review sheet: `approximate: <the set's details>`, `representative photo: ...`, `small: W x H px`
  (shorter side under 300 px), and anything you see on a look at the photo (a watermark, a promotional
  picture with text, a different variant, the same pack used for two names). Look at the photos of your
  batch (contact sheets): a branded product only ever shows its own pack.
- **`slug`**: kebab-case of the name; each size's `slug` is `<slug>-<size>` (`-500g`, `-1kg`, `-1l`,
  `-200ml`). Never a catalogue product's slug unless that size *is* that product (below).
- **The catalogue's own products** (`matches.json`: `match`, or a `possible` you checked): the size that
  is that product gets `"existing": true` and its catalogue slug, unit and price (it is kept as it is);
  the entry takes the catalogue product's `name` (sizes of one product share brand and name) and its
  slug stem; `existing_slug` names it. Never link another brand's product.
- **`name`**: as a shop shows it, "<Brand> <Product> <Variant>" without "Regular" ("Fortune Besan",
  "Tata Sampann Whole Black Urad", "Saffola Gold Blended Oil"). Different products never share a name
  (Find sizes would make them one product); the checks refuse it.
- **`subcategory`**: one existing subcategory slug (`../assortment.json`).
- **`sizes`**: every size sold in the Indian market for this product (main retail packs; bulk packs
  where common), `unit_label` like `500 g`, `1 kg`, `1 L`, `200 ml`, `6 pcs`, `Pack of 3`; **MRP in paise,
  price = MRP** (strategic pricing comes later). Each size has its `source` and `confidence`.
- **`tax_rate`**: GST since 22 Sep 2025: 0, 5, 18 or 40 (packaged staples, edible oil, ghee, spices,
  most packaged foods 5; cosmetics, cleaners, appliances 18; aerated and caffeinated drinks 40).
- **`is_veg`**: true, false (meat, fish, egg) or null (not food).
- **`description`**: plain English, 40 to 300 characters, like the existing catalogue: what it is, how it
  is used, a storage tip. No health claims, no copied marketing text.
- **`tags`**: 2 to 6 lowercase search words, with common Indian names (atta, dal, haldi, jeera).
- **`exists`**: `known` (the photo shows this pack), `likely`, or `doubtful` (you are not sure the brand
  sells this exact variant: say so in `notes`).
- **`basis`**: source and confidence for name, subcategory, description, is_veg, tax_rate and tags.
- **Confidence**: `high` (you checked it on the pack or the brand's website), `medium` (well-known),
  `low` (an estimate). Say plainly in `source` what it is: "estimate: typical retail MRP ...", "brand
  website, <page>, <date>". Never present an estimate as checked.
- **Two names for one product** (the set has some: "Mixed Masala – Rasam" and "Regional Powders –
  Rasam" of one brand): keep the one with the better photo; the other gets only `label`, `zip`, `file`,
  `result`, `"same_as": "<the kept entry's slug>"` and a note. `same_as` may also name a product of an
  earlier batch (the set repeats some names: "Jaggery for Summer Drinks – Powder" in batch 1 and
  "Jaggery – Powder" in batch 2).
- **Sizes of a catalogue product**: price the new sizes from that product's own MRP (a little cheaper
  per unit for a bigger pack), so one product's sizes agree with each other.
- **A name that cannot be a product** (no brand and a generic description, repeated rows): `"skip":
  "<why>"` with `label`, `zip`, `file`, `result`. Keep these rare.

## Checking and importing

```bash
node scripts/catalog/images-v1.mjs check                 # every batch file (the tests run it too)
node --test scripts/images-v1.test.mjs
```

On the owner's computer the test system imports a batch: `node test-system/run.mjs catalog-import
<folder with the zips> --batch N` (`--dry-run` first). See ration-test's `catalog.mjs`.
