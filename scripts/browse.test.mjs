// Browsing polish, ratings shown and the website's links (packages/api/src/browse.ts and the
// website's lib): stars only from the minimum count for the price, search results sorted and
// filtered (in stock first), recent searches, website links opened in the app, Google's product
// data (rating only when shown), the image hosts resized for the screen, and assetlinks.json.
// Run: node --test scripts/browse.test.mjs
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
const B = await import("../packages/api/src/browse.ts");
const I = await import("../apps/web/src/lib/images.ts");
const L = await import("../apps/web/src/lib/assetLinks.ts");
const N = await import("../packages/shared/src/next-security.ts");

const p = (id, price, extra = {}) => ({ id, slug: id, name: id, price, mrp: price, available: 5, orderable: true, is_veg: true, brand_name: null, images: [], rating_avg: 4.26, rating_count: 0, ...extra });

test("stars show only from the minimum count for the price band", () => {
  assert.equal(B.ratingShown(p("a", 19900, { rating_count: 4 })), false);
  assert.equal(B.ratingShown(p("a", 19900, { rating_count: 5 })), true);
  assert.equal(B.ratingShown(p("a", 20000, { rating_count: 3 })), true);
  assert.equal(B.ratingShown(p("a", 100000, { rating_count: 2 })), false);
  assert.equal(B.ratingShown(p("a", 100001, { rating_count: 2 })), true);
  assert.equal(B.ratingShown(p("a", 150000, { rating_count: 9, rating_avg: null })), false);
  // The owner's numbers win.
  assert.equal(B.ratingShown(p("a", 19900, { rating_count: 2 }), { ...B.DEFAULT_CATALOG_SETTINGS, rating_min_low: 2 }), true);
  assert.equal(B.ratingText(4.26), "4.3");
});

test("search results: in stock first, then the chosen order; veg and brand filters", () => {
  const list = [p("a", 300, { brand_name: "X" }), p("b", 100, { available: 0 }), p("c", 200, { is_veg: false, brand_name: "Y", rating_count: 9 }), p("d", 50, { brand_name: "X" })];
  assert.deepEqual(B.sortAndFilter(list, {}).map((x) => x.id), ["a", "c", "d", "b"]);
  assert.deepEqual(B.sortAndFilter(list, { sort: "price_asc" }).map((x) => x.id), ["d", "c", "a", "b"]);
  assert.deepEqual(B.sortAndFilter(list, { sort: "price_desc" }).map((x) => x.id), ["a", "c", "d", "b"]);
  assert.deepEqual(B.sortAndFilter(list, { sort: "popular" }).map((x) => x.id)[0], "c");
  assert.deepEqual(B.sortAndFilter(list, { veg: true, brand: "X" }).map((x) => x.id), ["a", "d"]);
  assert.deepEqual(B.sortAndFilter(list, { veg: false }).map((x) => x.id), ["c"]);
  assert.deepEqual(B.brandsOf(list), [{ name: "X", count: 2 }, { name: "Y", count: 1 }]);
  assert.equal(B.activeFilters({ veg: false, brand: "X", sort: "popular" }), 2);
});

test("recent searches: newest first, once whatever the case, at most eight", () => {
  let r = [];
  for (const q of ["milk", "atta", "Milk ", "x", "  dal   makhani "]) r = B.rememberSearch(r, q);
  assert.deepEqual(r, ["dal makhani", "Milk", "atta"]);
  for (let i = 0; i < 12; i++) r = B.rememberSearch(r, `q${i}`);
  assert.equal(r.length, B.RECENT_SEARCHES_MAX);
  assert.equal(r[0], "q11");
});

test("website links open the matching app screen; the app's own links pass through", () => {
  assert.equal(B.appPathFor("https://rationmart.in/product/toor-dal-1kg"), "/product/toor-dal-1kg");
  assert.equal(B.appPathFor("https://rationmart.in/product/toor-dal-1kg?utm=wa"), "/product/toor-dal-1kg");
  assert.equal(B.appPathFor("https://rationmart.in/account/orders/0b0e9a4e-6c1d-4f7e-9d7b-0d8c5c4a1e22"), "/order/0b0e9a4e-6c1d-4f7e-9d7b-0d8c5c4a1e22");
  assert.equal(B.appPathFor("https://rationmart.in/account/orders/not-an-id"), "/");
  assert.equal(B.appPathFor("ration://payment?x=1"), "ration://payment?x=1");
  assert.equal(B.appPathFor("/order/abc"), "/order/abc");
  assert.equal(B.productUrl("https://rationmart.in/", "a b"), "https://rationmart.in/product/a%20b");
});

test("Google's product data: price in rupees, availability, rating only when shown", () => {
  const seo = { id: "p1", slug: "dal", name: "Toor Dal", description: null, unit_label: "1 kg", brand_name: "Tata", price: 15900, mrp: 17000, images: ["https://x/1.jpg"], rating_avg: 4.5, rating_count: 3, in_stock: true };
  const d = B.productStructuredData(seo, "https://rationmart.in/product/dal");
  assert.equal(d["@type"], "Product");
  assert.equal(d.offers.price, "159.00");
  assert.equal(d.offers.priceCurrency, "INR");
  assert.equal(d.offers.availability, "https://schema.org/InStock");
  assert.equal(d.aggregateRating, undefined, "3 ratings under Rs 200 are not enough");
  const shown = B.productStructuredData({ ...seo, rating_count: 5, in_stock: false }, "u");
  assert.equal(shown.aggregateRating.ratingValue, "4.5");
  assert.equal(shown.offers.availability, "https://schema.org/OutOfStock");
  assert.equal(B.previewDescription(seo, "₹159"), "₹159 · 1 kg · Tata");
});

test("photos resized for the screen only from the photo store and the open libraries", () => {
  assert.equal(I.canOptimize("https://images.openfoodfacts.org/a.jpg", "https://api.rationmart.in"), true);
  assert.equal(I.canOptimize("https://api.rationmart.in/storage/v1/object/public/product-images/a.jpg", "https://api.rationmart.in"), true);
  assert.equal(I.canOptimize("http://127.0.0.1:54321/storage/v1/object/public/a.jpg", "http://127.0.0.1:54321"), false);
  assert.equal(I.canOptimize("https://evil.example/a.jpg", "https://api.rationmart.in"), false);
  assert.deepEqual(I.optimizedHosts("http://127.0.0.1:54321"), I.PHOTO_LIBRARY_HOSTS);
});

test("every host the website resizes is one the image server may fetch (photosoffline)", () => {
  // A host resized here but missing from next.config's list is refused by the image server, and the
  // photo falls back to the basket placeholder: what thumb.wikimedia.org links did (27 Nov 2026).
  for (const host of I.PHOTO_LIBRARY_HOSTS) assert.ok(N.CATALOGUE_IMAGE_HOSTS.includes(host), `${host} is resized but next.config does not allow it`);
  assert.equal(I.canOptimize("https://thumb.wikimedia.org/wikipedia/commons/thumb/0/01/A.jpg/500px-A.jpg", "https://api.rationmart.in"), false);
  assert.equal(I.canOptimize("https://upload.wikimedia.org/wikipedia/commons/0/01/A.jpg", "https://api.rationmart.in"), true);
});

test("assetlinks.json: the app and its fingerprints, or nothing until one is set", () => {
  const fp = Array.from({ length: 32 }, (_, i) => i.toString(16).padStart(2, "0")).join(":");
  assert.deepEqual(L.assetLinks("com.zrainbowpride.ration", ""), []);
  assert.deepEqual(L.assetLinks("com.zrainbowpride.ration", "not-a-fingerprint"), []);
  const links = L.assetLinks("com.zrainbowpride.ration", ` ${fp} ,junk`);
  assert.equal(links.length, 1);
  assert.equal(links[0].target.package_name, "com.zrainbowpride.ration");
  assert.deepEqual(links[0].target.sha256_cert_fingerprints, [fp.toUpperCase()]);
  assert.deepEqual(links[0].relation, ["delegate_permission/common.handle_all_urls"]);
});
