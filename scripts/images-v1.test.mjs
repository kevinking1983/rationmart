// node --test scripts/images-v1.test.mjs: the photo set images-v1 (scripts/catalog/images-v1.mjs): the
// zips read in place, photo sizes from their bytes, the names and their batches, matching names to the
// catalogue (a branded product only ever gets its own pack), and the batch files' checks (every batch
// file in supabase/catalog/images-v1 must pass them).
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import zlib from "node:zlib";

import * as V from "./catalog/images-v1.mjs";

test("labels: brand, product and variant, whatever the dashes; Folder 1's names without a dash after the brand", () => {
  assert.deepEqual(V.parseLabel("Fortune - Besan — Regular"), { brand: "Fortune", product: "Besan", variant: "Regular" });
  assert.deepEqual(V.parseLabel("India Gate - Basmati Rice  - Everyday"), { brand: "India Gate", product: "Basmati Rice", variant: "Everyday" });
  assert.deepEqual(V.parseLabel("Aashirvaad Whole Wheat Atta - Regular", ["Aashirvaad", "Aashirvaad Svasti"]), { brand: "Aashirvaad", product: "Whole Wheat Atta", variant: "Regular" });
  assert.deepEqual(V.parseLabel("Rajdhani – Makki", ["Rajdhani"]), { brand: "Rajdhani", product: "Makki", variant: "" });
  assert.deepEqual(V.parseLabel("Frozen Peas"), { brand: null, product: "Frozen Peas", variant: "" });
  assert.equal(V.parseLabel("Unbranded / Wholesale - Paan condiments — Supplier-verified").brand, null);
  assert.equal(V.parseLabel("Indian Gate - Basmati Rice  - Classic").brand, "India Gate", "the set's spelling mistakes are fixed");
  assert.equal(V.parseLabel("Sakhti - Regional Powders – Rasam").brand, "Sakthi");
  assert.equal(V.nameKey("Tata  Sampann - Everyday Powder – Cumin"), V.nameKey("tata sampann - everyday powder - cumin"));
});

test("matching: same brand and the same words match; a name that says more is only possible; two names on one product conflict", () => {
  const catalogue = [
    { slug: "fortune-besan-1kg", name: "Fortune Besan", brand: "Fortune" },
    { slug: "fortune-sooji-500g", name: "Fortune Sooji", brand: "Fortune" },
    { slug: "tata-sampann-toor-dal-1kg", name: "Tata Sampann Toor Dal", brand: "Tata Sampann" },
    { slug: "aashirvaad-besan-1kg", name: "Aashirvaad Besan", brand: "Aashirvaad" },
    { slug: "parachute-coconut-oil-500ml", name: "Parachute Coconut Oil", brand: "Parachute" },
    { slug: "parachute-coconut-oil-1l", name: "Parachute Coconut Oil", brand: "Parachute" },
  ];
  const names = [
    { key: "a", brand: "Fortune", product: "Besan", variant: "Regular" },
    { key: "b", brand: "Fortune", product: "Besan", variant: "Coarse" },
    { key: "c", brand: "Patanjali", product: "Besan", variant: "Regular" },
    { key: "d", brand: "Tata Sampann", product: "Toor Dal", variant: "Regular" },
    { key: "e", brand: "Tata Sampann", product: "Toor Dal", variant: "" },
    { key: "f", brand: "Parachute", product: "Coconut Oil", variant: "Regular" },
    { key: "g", brand: "Fortune", product: "Sooji/rava", variant: "Roasted" },
  ];
  const { byKey, conflicts } = V.matchCatalogue(names, catalogue);
  assert.deepEqual([byKey.a.status, byKey.a.slugs], ["match", ["fortune-besan-1kg"]]);
  assert.deepEqual([byKey.b.status, byKey.b.possible], ["possible", ["fortune-besan-1kg"]], "a variant the product does not name is for a person");
  assert.equal(byKey.c.status, "none", "never another brand's product");
  assert.equal(byKey.d.status, "conflict");
  assert.equal(byKey.e.status, "conflict");
  assert.deepEqual(conflicts.map((c) => c.slug), ["tata-sampann-toor-dal-1kg"]);
  assert.deepEqual(byKey.f.slugs, ["parachute-coconut-oil-500ml", "parachute-coconut-oil-1l"], "sizes of one product are one match");
  assert.deepEqual(byKey.g.possible, ["fortune-sooji-500g"], "sooji and rava are one word");
});

test("the names plan: Folder 1 first, then the reports' order; one name once with its best photo; 500 a batch", () => {
  const rows = [
    { label: "B - Dal – Toor", result: "Missing", file: "", batch: "Folder 2/Grocery_Photos_Batch_01.zip", line: 5 },
    { label: "A Atta - Regular", result: "Folder1", file: "A Atta - Regular.jpg", batch: "Folder 1", line: null },
    { label: "C - Oil – Mustard", result: "Approximate", file: "C - Oil – Mustard.jpg", batch: "Folder 2/Grocery_Photos_Batch_02.zip", line: 9, details: "close" },
    { label: "C - Oil – Mustard", result: "Matched", file: "C - Oil – Mustard.jpg", batch: "Folder 2/Grocery_Photos_Batch_03.zip", line: 12 },
    { label: "B  -  Dal – toor", result: "Matched", file: "B  -  Dal – toor.jpg", batch: "Folder 2/Grocery_Photos_Batch_04.zip", line: 20 },
  ];
  const sizes = { "Folder 1|Folder 1/A Atta - Regular.jpg": { w: 200, h: 250, type: "image/jpeg" } };
  const names = V.planNames(rows, sizes);
  assert.deepEqual(names.map((n) => n.label), ["A Atta - Regular", "B - Dal – Toor", "C - Oil – Mustard"]);
  assert.equal(names[0].w, 200);
  assert.deepEqual([names[1].result, names[1].file, names[1].also], ["Matched", "Matched/B  -  Dal – toor.jpg", ["B  -  Dal – toor"]], "the spelling with a photo wins");
  assert.deepEqual([names[2].result, names[2].zip], ["Matched", "Folder 2/Grocery_Photos_Batch_03.zip"]);
  assert.equal(V.photoReview({ file: "x", result: "Folder1", w: 200, h: 250 }), "small");
  assert.equal(V.photoReview({ file: "x", result: "Approximate", w: 800, h: 800 }), "approximate");
  assert.equal(V.photoReview({ file: "x", result: "Matched", w: 800, h: 800 }), null);
  const many = Array.from({ length: 1001 }, (_, i) => ({ label: `N${i} - X – Y`, result: "Missing", file: "", batch: "Folder 2/x.zip", line: i }));
  assert.deepEqual([...new Set(V.planNames(many).map((n) => n.batch))], [1, 2, 3]);
});

test("zips are read in place, inner zips too; photo types and sizes come from the bytes", () => {
  const jpeg = V.fakeJpeg(800, 600);
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]), Buffer.from("IHDR"), Buffer.from([0, 0, 1, 44, 0, 0, 0, 200]), Buffer.alloc(20)]);
  const webp = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBPVP8X"), Buffer.alloc(8), Buffer.from([0x1f, 0x03, 0x00, 0xd3, 0x02, 0x00]), Buffer.alloc(10)]);
  assert.deepEqual(V.imageInfo(jpeg), { type: "image/jpeg", ext: ".jpg", w: 800, h: 600 });
  assert.deepEqual(V.imageInfo(png), { type: "image/png", ext: ".png", w: 300, h: 200 });
  assert.deepEqual(V.imageInfo(webp), { type: "image/webp", ext: ".webp", w: 800, h: 724 });
  assert.equal(V.imageInfo(Buffer.from("<html>not a photo at all</html>")), null);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "images v1 "));
  try {
    const inner = V.makeZip([["Matched/Fortune - Besan — Regular.jpg", jpeg], ["Batch_01_Report.md", Buffer.from("| Line |")]]);
    fs.writeFileSync(path.join(dir, "Folder2.zip"), V.makeZip([["Folder 2/Grocery_Photos_Batch_01.zip", inner]]));
    fs.writeFileSync(path.join(dir, "Folder1.zip"), V.makeZip([["Folder 1/Frozen Mixed Vegetables.webp", webp]]));
    const set = V.openPhotoSet(dir);
    assert.deepEqual(set.photo({ zip: "Folder 2/Grocery_Photos_Batch_01.zip", file: "Matched/Fortune - Besan — Regular.jpg" }), jpeg);
    assert.deepEqual(set.photo({ zip: "Folder 1", file: "Folder 1/Frozen Mixed Vegetables.webp" }), webp);
    assert.throws(() => set.photo({ zip: "Folder 1", file: "Folder 1/nothing.jpg" }), /not in the zip/);
    set.close();
    assert.deepEqual(V.photoSizes(dir), {
      "Folder 1|Folder 1/Frozen Mixed Vegetables.webp": { w: 800, h: 724, type: "image/webp", bytes: webp.length },
      "Folder 2/Grocery_Photos_Batch_01.zip|Matched/Fortune - Besan — Regular.jpg": { w: 800, h: 600, type: "image/jpeg", bytes: jpeg.length },
    });
    // A damaged entry is refused, not half-read.
    const bad = Buffer.from(V.makeZip([["a.jpg", jpeg]]));
    bad[40] ^= 0xff;
    assert.throws(() => V.openZip(V.bufferSource(bad)).read("a.jpg"), /damaged|invalid|incorrect/i);
    assert.throws(() => V.openZip(V.bufferSource(Buffer.from("not a zip"))), /not a zip/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  assert.ok(zlib.crc32, "Node has zlib.crc32");
});

const entry = (over = {}) => ({
  label: "Fortune - Besan — Coarse",
  zip: "Folder 2/Grocery_Photos_Batch_01.zip",
  file: "Approximate/Fortune - Besan — Coarse.jpg",
  result: "Approximate",
  photo: { review: "approximate: close" },
  slug: "fortune-coarse-besan",
  existing_slug: null,
  name: "Fortune Coarse Besan",
  brand: "Fortune",
  subcategory: "atta-rice-dal-besan-sooji-maida",
  description: "Coarsely ground gram flour for boondi, ladoo and crisp pakoras.",
  is_veg: true,
  tax_rate: 5,
  tags: ["besan", "gram flour"],
  exists: "doubtful",
  basis: Object.fromEntries(["name", "subcategory", "description", "is_veg", "tax_rate", "tags"].map((f) => [f, { source: "test", confidence: "medium" }])),
  sizes: [
    { unit_label: "500 g", slug: "fortune-coarse-besan-500g", mrp: 7000, price: 7000, source: "estimate", confidence: "low" },
    { unit_label: "1 kg", slug: "fortune-coarse-besan-1kg", mrp: 13500, price: 13500, source: "estimate", confidence: "low" },
  ],
  ...over,
});

test("batch checks: the name and photo as in names.json, sizes with source and confidence, no clash with the catalogue", () => {
  const names = [
    { batch: 1, label: "Fortune - Besan — Coarse", zip: "Folder 2/Grocery_Photos_Batch_01.zip", file: "Approximate/Fortune - Besan — Coarse.jpg" },
    { batch: 1, label: "Fortune - Besan — Regular", zip: null, file: null },
  ];
  const catalogue = [{ slug: "fortune-besan-1kg", name: "Fortune Besan", brand: "Fortune", unit_label: "1 kg" }];
  const ctx = () => ({ names, subcategories: new Set(["atta-rice-dal-besan-sooji-maida"]), catalogue, taken: new Map(), productNames: new Map() });
  const linked = entry({
    label: "Fortune - Besan — Regular", zip: null, file: null, result: "Missing", photo: { review: null }, slug: "fortune-besan", existing_slug: "fortune-besan-1kg", name: "Fortune Besan",
    sizes: [{ unit_label: "500 g", slug: "fortune-besan-500g", mrp: 7000, price: 7000, source: "estimate", confidence: "low" }, { unit_label: "1 kg", slug: "fortune-besan-1kg", existing: true, mrp: 14000, price: 13000, source: "catalogue", confidence: "low" }],
  });
  const good = { set: "images-v1", batch: 1, entries: [entry(), linked] };
  assert.deepEqual(V.checkBatch(good, ctx()), []);
  const errs = (b) => V.checkBatch(b, ctx()).join("\n");
  assert.match(errs({ ...good, entries: [entry({ label: "Fortune - Besan - Coarse" }), linked] }), /not a name of this batch/);
  assert.match(errs({ ...good, entries: [entry(), { ...linked, name: "Fortune Besan Regular" }] }), /keeps its name "Fortune Besan"/);
  assert.match(errs({ ...good, entries: [entry({ name: "Fortune Besan" }), linked] }), /also at/);
  assert.match(errs({ ...good, entries: [entry({ tax_rate: 12 }), linked] }), /tax_rate/);
  assert.match(errs({ ...good, entries: [entry({ sizes: [{ unit_label: "500 g", slug: "fortune-coarse-besan-500g", mrp: 7000, price: 7100, source: "x", confidence: "low" }] }), linked] }), /not above mrp/);
  assert.match(errs({ ...good, entries: [entry({ sizes: [{ unit_label: "1 kg", slug: "fortune-besan-1kg", mrp: 7000, price: 7000, source: "x", confidence: "sure" }] }), linked] }), /confidence[\s\S]*catalogue product/);
  assert.match(errs({ ...good, entries: [entry()] }), /missing from the file/);
  assert.match(errs({ ...good, entries: [entry({ zip: null, file: null }), linked] }), /photo in names.json/);
  assert.deepEqual(V.checkBatch({ ...good, entries: [entry(), { label: linked.label, zip: null, file: null, result: "Missing", skip: "No brand: not a product to sell." }] }, ctx()), []);

  const products = V.batchProducts(good);
  assert.deepEqual(products.map((p) => p.sizes.map((s) => [s.slug, Boolean(s.row)])), [[["fortune-coarse-besan-500g", true], ["fortune-coarse-besan-1kg", true]], [["fortune-besan-500g", true], ["fortune-besan-1kg", false]]]);
  assert.deepEqual(products[0].sizes[0].row, { slug: "fortune-coarse-besan-500g", name: "Fortune Coarse Besan", brand: "Fortune", subcategories: ["atta-rice-dal-besan-sooji-maida"], unit_label: "500 g", mrp: 7000, price: 7000, tax_rate: 5, description: entry().description, tags: ["besan", "gram flour"], is_veg: true, orderable: true, is_active: true });
  assert.deepEqual(products[0].photo, { zip: "Folder 2/Grocery_Photos_Batch_01.zip", file: "Approximate/Fortune - Besan — Coarse.jpg", review: "approximate: close", result: "Approximate" });
});

// catalogdata build (26 Nov 2026): sizes sold as a set, a pack or by the metre link to their catalogue
// products; an entry can be held back for a licence check ("park").
test("batch checks: '1 set', '1 pack' and metre sizes link to the catalogue; park says why", () => {
  const names = [{ batch: 1, label: "Oddy - Wraps — Cling wrap", zip: null, file: null }];
  const catalogue = [{ slug: "oddy-cling-wrap-30m", name: "Oddy Cling Wrap", brand: "Oddy", unit_label: "30 m" }];
  const ctx = () => ({ names, subcategories: new Set(["atta-rice-dal-besan-sooji-maida"]), catalogue, taken: new Map(), productNames: new Map() });
  const wrap = (sizes, over = {}) => ({
    set: "images-v1",
    batch: 1,
    entries: [entry({ label: "Oddy - Wraps — Cling wrap", zip: null, file: null, result: "Missing", photo: { review: null }, brand: "Oddy", slug: "oddy-cling-wrap", existing_slug: "oddy-cling-wrap-30m", name: "Oddy Cling Wrap", sizes, ...over })],
  });
  const linked = { unit_label: "30 m", slug: "oddy-cling-wrap-30m", existing: true, mrp: 20000, price: 18900, source: "catalogue", confidence: "low" };
  const more = (unit, slug) => ({ unit_label: unit, slug, mrp: 30000, price: 30000, source: "estimate", confidence: "low" });
  assert.deepEqual(V.checkBatch(wrap([linked, more("1 set", "oddy-cling-wrap-1set"), more("2 packs", "oddy-cling-wrap-2packs"), more("1 pack", "oddy-cling-wrap-1pack"), more("1 sachet", "oddy-cling-wrap-1sachet")]), ctx()), []);
  assert.match(V.checkBatch(wrap([linked, more("1 roll of 30", "oddy-cling-wrap-roll")]), ctx()).join("\n"), /unit_label like/);
  assert.match(V.checkBatch(wrap([{ ...linked, unit_label: "1 set" }]), ctx()).join("\n"), /existing oddy-cling-wrap-30m is 30 m/);
  assert.equal(V.sizeSlugPart("30 m"), "30m");
  assert.equal(V.sizeSlugPart("1 set"), "1set");
  const park = { kind: "licence_check", reason: "needs a licence check" };
  assert.deepEqual(V.checkBatch(wrap([linked], { park }), ctx()), []);
  assert.match(V.checkBatch(wrap([linked], { park: { kind: "maybe", reason: "needs a licence check" } }), ctx()).join("\n"), /park must be/);
  assert.match(V.checkBatch(wrap([linked], { park: { kind: "licence_check" } }), ctx()).join("\n"), /park must be/);
  assert.deepEqual(V.batchProducts(wrap([linked], { park })).map((p) => p.park), [park]);
  assert.deepEqual(V.batchProducts(wrap([linked])).map((p) => p.park), [null]);
});

test("every batch file in the repository passes the checks, and covers its names", () => {
  assert.deepEqual(V.checkAll(), []);
  const names = V.readNames();
  assert.equal(new Set(names.map((n) => n.label)).size, names.length, "a name once");
  for (const n of V.batchNumbers()) {
    const b = V.readBatch(n);
    assert.equal(b.entries.length, names.filter((x) => x.batch === n).length, `batch ${n} has every name`);
    for (const e of b.entries.filter((x) => x.sizes)) for (const s of e.sizes) assert.ok(s.existing || s.price === s.mrp, `${s.slug}: selling price = MRP for now`);
  }
});
