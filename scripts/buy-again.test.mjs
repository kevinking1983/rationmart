// "Buy again" (packages/api/src/buyAgain.ts, app and website): what the customer ordered before
// (customer_buy_again, 0083; checked in supabase/tests/custa.sql) with today's price and stock at the
// location being shopped. Run: node --test scripts/buy-again.test.mjs
import assert from "node:assert/strict";
import { register } from "node:module";
import { test } from "node:test";

register(
  "data:text/javascript," +
    encodeURIComponent(
      `export async function resolve(s, c, n) { try { return await n(s, c); } catch (e) { if (s.startsWith(".") && !/\\.[cm]?[jt]s$/.test(s)) { try { return await n(s + ".ts", c); } catch { return n(s + "/index.ts", c); } } throw e; } }`,
    ),
);
process.removeAllListeners("warning");
const B = await import("../packages/api/src/buyAgain.ts");

const row = (id, extra) => ({ product_id: id, name: `Old ${id}`, unit_label: "1 kg", image_url: null, times_ordered: 1, last_ordered_at: "2026-11-20T10:00:00Z", last_quantity: 1, ...extra });
const product = (id, extra) => ({ id, slug: id, name: `Now ${id}`, description: null, unit_label: "1 kg", mrp: 100, price: 90, images: [`${id}.jpg`], is_veg: null, category_id: "c", brand_name: null, available: 5, orderable: true, ...extra });

test("in stock first, the server's order (newest first) kept within each group", () => {
  const rows = [row("milk"), row("soap"), row("dal"), row("rice")];
  const items = B.buyAgainList(rows, [product("milk", { available: 0 }), product("dal"), product("rice", { orderable: false })]);
  assert.deepEqual(items.map((i) => i.product_id), ["dal", "milk", "soap", "rice"]);
  assert.deepEqual(items.map(B.buyAgainInStock), [true, false, false, false]);
});

test("today's name and photo when sold here, as last ordered when not", () => {
  const [sold, gone] = B.buyAgainList([row("milk", { times_ordered: 3, last_quantity: 2 }), row("soap", { image_url: "old.jpg" })], [product("milk")]);
  assert.equal(sold.name, "Now milk");
  assert.equal(sold.image, "milk.jpg");
  assert.equal(sold.times_ordered, 3);
  assert.equal(sold.last_quantity, 2);
  assert.equal(gone.product, null);
  assert.equal(gone.name, "Old soap");
  assert.equal(gone.image, "old.jpg");
});

test("nothing ordered yet", () => {
  assert.deepEqual(B.buyAgainList([], [product("milk")]), []);
});
