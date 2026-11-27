// Product details the law requires on the website and in the app (packages/api, 0109): the price per
// kg, litre or piece from a size label, the details block's rows (a packed item's maker with its label,
// a loose item packed by RationMart with the basin's date as its best before), and how the Console
// words a researched value and finds the link in its source.
// Run: node --test scripts/details.test.mjs
import assert from "node:assert/strict";
import { register } from "node:module";
import { test } from "node:test";

register(
  "data:text/javascript," +
    encodeURIComponent(
      `export async function resolve(s, c, n) { try { return await n(s, c); } catch (e) { if (s.startsWith(".") && !/\\.[cm]?[jt]s$/.test(s)) return n(s + ".ts", c); throw e; } }`,
    ),
);
process.removeAllListeners("warning");
const C = await import("../packages/api/src/catalog.ts");
const D = await import("../packages/api/src/productDetails.ts");

test("the price per kg, litre or piece", () => {
  assert.deepEqual(C.sizeAmount("500 g"), { amount: 500, unit: "g" });
  assert.deepEqual(C.sizeAmount("1.5 kg"), { amount: 1500, unit: "g" });
  assert.deepEqual(C.sizeAmount("2 x 500 ml"), { amount: 1000, unit: "ml" });
  assert.deepEqual(C.sizeAmount("1 L"), { amount: 1000, unit: "ml" });
  assert.deepEqual(C.sizeAmount("Pack of 4"), { amount: 4, unit: "piece" });
  assert.deepEqual(C.sizeAmount("1 dozen"), { amount: 12, unit: "piece" });
  assert.equal(C.sizeAmount("1 set"), null);
  assert.equal(C.unitPriceText(6000, "500 g"), "₹120 per kg");
  assert.equal(C.unitPriceText(4500, "200 ml"), "₹225 per litre");
  assert.equal(C.unitPriceText(12500, "1 kg"), "₹125 per kg");
  assert.equal(C.unitPriceText(9999, "750 ml"), "₹133.32 per litre");
  assert.equal(C.unitPriceText(6000, "12 pcs"), "₹5 per piece");
  assert.equal(C.unitPriceText(6000, "1 pc"), null, "one piece: the price is the price per piece");
  assert.equal(C.unitPriceText(6000, "1 bunch"), null);
  assert.equal(C.unitPriceText(6000, "1 set"), null);
});

test("the details block: a packed item's maker with its label; a loose item packed by RationMart", () => {
  const packed = {
    kind: "packed", packed_by: "brand", maker_label: "Marketer", manufacturer: "Sresta Natural Bioproducts Pvt Ltd", manufacturer_address: "Banjara Hills, Hyderabad",
    country_of_origin: "India", net_quantity: "500 g", best_before: "9 months from packing", customer_care: "1800 123 4567", basin_best_before: null, store_fssai: null,
  };
  assert.deepEqual(C.productDetailRows(packed), [
    ["Marketer", "Sresta Natural Bioproducts Pvt Ltd"], ["Address", "Banjara Hills, Hyderabad"], ["Country of origin", "India"], ["Net quantity", "500 g"],
    ["Best before", "9 months from packing"], ["Customer care", "1800 123 4567"],
  ]);
  const loose = { ...packed, kind: "loose", packed_by: "we_pack", maker_label: "Packed by", manufacturer: "RationMart", manufacturer_address: "GD01, Medchal", country_of_origin: null, best_before: "6 months from packing", customer_care: "support@rationmart.in" };
  assert.deepEqual(C.productDetailRows(loose, "3 Jan 2027").map((r) => r.join(": ")), ["Packed by: RationMart", "Address: GD01, Medchal", "Net quantity: 500 g", "Best before: 3 Jan 2027", "Customer care: support@rationmart.in"]);
  assert.equal(C.productDetailRows(loose).find((r) => r[0] === "Best before")[1], "6 months from packing", "no basin date: the shelf life");
});

test("a researched value as the Console shows it, and the link in its source", () => {
  assert.equal(D.markValueText("price", "4500"), "₹45");
  assert.equal(D.markValueText("price", "4550"), "₹45.50");
  assert.equal(D.markValueText("tax_rate", "5.00"), "5%");
  assert.equal(D.markValueText("shelf_life_days", "180"), "180 days");
  assert.equal(D.markValueText("maker_kind", "importer"), "Importer");
  assert.equal(D.sourceUrl("https://www.tofler.in/sresta/company/U01122TG2004PLC042837"), "https://www.tofler.in/sresta/company/U01122TG2004PLC042837");
  assert.equal(D.sourceUrl("GST: nil list (1404 90 40): https://gstgyaan.com/notification-no-02-2017 (checked 26 Nov 2026)"), "https://gstgyaan.com/notification-no-02-2017");
  assert.equal(D.sourceUrl("Shortest researched shelf life of the 2 loose products"), null);
  assert.equal(D.describeDetailsError("BAD_DAYS"), "The shelf life is a whole number of days, from 1 to 3650.");
});
