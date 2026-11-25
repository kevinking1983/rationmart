// Explore from the default list before a location is set (0098; packages/api/src/explore.ts and
// catalog.ts): which catalogue the screens read (a store, or the section's default list, never for
// B2B), the cart moving to a store instead of emptying (each line at the store's price, out of stock
// or not sold there marked and kept, checkout waiting until they are removed), and the catalogue
// reading the default list's functions with the list price and no stock.
// Run: node --test scripts/explore.test.mjs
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
const E = await import("../packages/api/src/explore.ts");
const C = await import("../packages/api/src/catalog.ts");

const STORE = "6a1f2b8e-0000-4000-8000-000000000001";

test("the catalogue source: the store, else the section's default list, never B2B", () => {
  assert.equal(E.catalogSource("ten_min", { id: STORE }, true), STORE);
  assert.equal(E.catalogSource("ten_min", null, false), "list:dark_store");
  assert.equal(E.catalogSource("two_day", null, false), "list:godown");
  assert.equal(E.catalogSource("b2b", null, false), null);
  // A location set but not served (or still resolving): no list, the screens explain it.
  assert.equal(E.catalogSource("ten_min", null, true), null);
  assert.equal(E.listSectionOf("list:godown"), "godown");
  assert.equal(E.listSectionOf("list:retailer"), null);
  assert.equal(E.listSectionOf(STORE), null);
  assert.equal(E.storeIdOf("list:dark_store"), null);
  assert.equal(E.storeIdOf(STORE), STORE);
  assert.equal(E.storeIdOf(null), null);
});

const line = (id, extra = {}) => ({ productId: id, slug: id, name: id, unit_label: "1 kg", image: null, price: 1000, mrp: 1200, quantity: 3, available: 50, ...extra });
const product = (id, extra = {}) => ({ id, name: id, price: 900, mrp: 1200, available: 10, listed: true, orderable: true, ...extra });

test("the cart moves to the store: its prices, marked lines kept", () => {
  const lines = { a: line("a"), b: line("b"), c: line("c"), d: line("d"), e: line("e"), f: line("f", { quantity: 20 }) };
  const { lines: moved, changed } = E.linesAt(lines, [
    product("a", { price: 950 }),
    product("b", { available: 0 }),
    product("d", { listed: false }),
    product("e", { orderable: false }),
    product("f", { available: 4 }),
  ]);
  assert.equal(changed, true);
  assert.deepEqual([moved.a.price, moved.a.available, moved.a.issue, moved.a.quantity], [950, 10, null, 3]);
  assert.deepEqual([moved.b.available, moved.b.issue, moved.b.quantity], [0, "out_of_stock", 3], "out of stock there: kept, marked");
  assert.deepEqual([moved.c.available, moved.c.issue, moved.c.price], [0, "not_sold", 1000], "not in its inventory: not sold there");
  assert.equal(moved.d.issue, "not_sold", "in its inventory but not offered");
  assert.equal(moved.e.issue, "not_sold", "coming soon there");
  assert.equal(moved.f.quantity, 4, "never more than the store has");
  assert.equal(Object.keys(moved).length, 6, "nothing leaves the cart");
  // Back in stock: the mark goes.
  const again = E.linesAt(moved, [product("b")]);
  assert.equal(again.lines.b.issue, null);
  assert.equal(again.lines.b.available, 10);
  // Nothing new: unchanged.
  assert.equal(E.linesAt({ a: moved.a }, [product("a", { price: 950 })]).changed, false);
});

test("the marks and the checkout block", () => {
  assert.equal(E.cartLineIssueText({ available: 0, issue: "out_of_stock" }), "Out of stock at your store");
  assert.equal(E.cartLineIssueText({ available: 0, issue: "not_sold" }), "Not available at your store");
  assert.equal(E.cartLineIssueText({ available: 0, issue: null }), "Out of stock at your store");
  assert.equal(E.cartLineIssueText({ available: 0, issue: "not_sold" }, false), "No longer available");
  assert.equal(E.cartLineIssueText({ available: 3, issue: null }), null);
  assert.equal(E.cartIssuesBlock([{ available: 2 }]), null);
  assert.equal(E.cartIssuesBlock([{ available: 0, issue: "out_of_stock" }]), "Remove the items that are out of stock.");
  assert.equal(E.cartIssuesBlock([{ available: 0, issue: "not_sold" }]), "Remove the items not available at your store.");
  assert.equal(E.cartIssuesBlock([{ available: 0, issue: "not_sold" }, { available: 0, issue: "out_of_stock" }]), "Remove the items that are out of stock or not available at your store.");
});

/** A stand-in for the Supabase client: records the calls, answers from `rpcs` and `rows`. */
const fakeClient = (rpcs, rows) => {
  const calls = [];
  const query = (table) => {
    const filters = [];
    const q = {
      select: () => q,
      in: (col, vals) => (filters.push((r) => vals.includes(r[col])), q),
      eq: (col, val) => (filters.push((r) => r[col] === val), q),
      order: () => q,
      limit: () => q,
      maybeSingle: async () => ({ data: (rows[table] ?? []).filter((r) => filters.every((f) => f(r)))[0] ?? null, error: null }),
      then: (ok, bad) => Promise.resolve({ data: (rows[table] ?? []).filter((r) => filters.every((f) => f(r))), error: null }).then(ok, bad),
    };
    calls.push({ table });
    return q;
  };
  return {
    calls,
    rpc: async (name, args) => (calls.push({ rpc: name, args }), { data: typeof rpcs[name] === "function" ? rpcs[name](args) : rpcs[name], error: null }),
    from: query,
  };
};

const row = (id, extra = {}) => ({
  id, slug: id, name: id.toUpperCase(), description: null, unit_label: "1 kg", mrp: 2000, price: 1500, images: [], is_veg: true, category_id: "cat",
  orderable: true, image_credit: null, rating_avg: null, rating_count: 0, brands: null, group_id: null, size_sort: null, size_amount: null, product_groups: null, is_active: true, ...extra,
});

test("the catalogue reads the default list without a store: list price, no stock", async () => {
  const prices = { a: 1200, b: 1500 };
  const client = fakeClient(
    {
      default_list_prices: ({ p_section, p_product_ids }) => (p_section === "dark_store" ? p_product_ids.filter((id) => id in prices).map((id) => ({ product_id: id, price: prices[id] })) : []),
      default_list_categories: [{ id: "cat", parent_id: null, name: "Dal", slug: "dal", image_url: null, sort_order: 1, icon: null, description: null, own: false, hidden: false, ration_name: "Dal" }],
      default_list_browse: { ids: ["b", "a"], total: 2, brands: [], has_veg: true },
      customer_banners: [],
      product_details: null,
    },
    { products: [row("a"), row("b"), row("c")] },
  );
  const api = C.createCatalogApi(client);
  const got = await api.byIds("list:dark_store", ["a", "b", "c"]);
  assert.deepEqual(got.map((p) => [p.id, p.price, p.available, p.listed]).sort(), [["a", 1200, 50, true], ["b", 1500, 50, true]], "c is not on the list");
  const page = await api.browse("list:dark_store", ["cat"], { sort: "price_asc" }, 0, 40);
  assert.deepEqual(page.products.map((p) => p.id), ["b", "a"], "in the list's order");
  assert.equal(page.nextOffset, null);
  assert.equal(client.calls.find((c) => c.rpc === "default_list_browse").args.p_sort, "price_asc");
  const cats = await api.categories("list:dark_store");
  assert.equal(cats[0].slug, "dal");
  assert.ok(client.calls.some((c) => c.rpc === "default_list_categories" && c.args.p_section === "dark_store"));
  const p = await api.product("list:dark_store", "a");
  assert.equal(p?.price, 1200);
  assert.equal(await api.product("list:dark_store", "c"), null, "a product off the list is not shown");
  await api.banners("list:dark_store");
  assert.equal(client.calls.find((c) => c.rpc === "customer_banners").args.p_store_id, null);
  await api.details("list:dark_store", "a");
  assert.equal(client.calls.find((c) => c.rpc === "product_details").args.p_store_id, null);
  // The 2-day list is its own.
  assert.deepEqual(await api.byIds("list:godown", ["a"]), []);
});
