// Home in two prepared packages (home build, 0148; packages/api/src/home.ts): the hero's day on
// India's clock, the "nothing changed" answer, the rows in the customer's order with our own blocks
// between them, Easy mode, the categories grid per customer, kitchen basics' groups, the per-kg
// price, the stored package's 24 hours and the free-delivery line.
// Run: node --test scripts/home-next.test.mjs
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
const H = await import("../packages/api/src/home.ts");

test("the hero's day follows India's clock: festival week, new month, morning, weekend, other", () => {
  // 2 Dec 2026 is a Wednesday. 9:00 am IST = 03:30 UTC.
  assert.equal(H.homeDayKind(new Date("2026-12-02T03:30:00Z"), null), "new_month");
  // 5 Dec, 11:59 pm IST is still the new month; a minute later (6 Dec, a Sunday) is the weekend.
  assert.equal(H.homeDayKind(new Date("2026-12-05T18:29:00Z"), null), "new_month");
  assert.equal(H.homeDayKind(new Date("2026-12-05T18:30:00Z"), null), "weekend");
  // 9 Dec (Wednesday): 6:59 am other, 7:00 am morning, 9:59 am morning, 10:00 am other.
  assert.equal(H.homeDayKind(new Date("2026-12-09T01:29:00Z"), null), "other");
  assert.equal(H.homeDayKind(new Date("2026-12-09T01:30:00Z"), null), "morning");
  assert.equal(H.homeDayKind(new Date("2026-12-09T04:29:00Z"), null), "morning");
  assert.equal(H.homeDayKind(new Date("2026-12-09T04:30:00Z"), null), "other");
  // The weekend in the morning is the morning.
  assert.equal(H.homeDayKind(new Date("2026-12-12T02:00:00Z"), null), "morning");
  assert.equal(H.homeDayKind(new Date("2026-12-12T06:00:00Z"), null), "weekend");
  // Festival week: the festival's day within the next 7 days, India's date (11 pm UTC on 7 Jan is 8 Jan in India).
  assert.equal(H.homeDayKind(new Date("2027-01-07T18:30:00Z"), "2027-01-15"), "festival");
  assert.equal(H.homeDayKind(new Date("2027-01-07T18:29:00Z"), "2027-01-15"), "other"); // 7 Jan, 11:59 pm IST (a Thursday)
  assert.equal(H.homeDayKind(new Date("2027-01-15T10:00:00Z"), "2027-01-15"), "festival");
  assert.equal(H.homeDayKind(new Date("2027-01-16T10:00:00Z"), "2027-01-15"), "weekend");
  // Festival beats the new month.
  assert.equal(H.homeDayKind(new Date("2027-01-02T10:00:00Z"), "2027-01-05"), "festival");
  // A shorter festival week from Settings.
  assert.equal(H.homeDayKind(new Date("2027-01-10T10:00:00Z"), "2027-01-15", 3), "weekend");
  assert.equal(H.istDay(new Date("2026-12-02T18:30:00Z")), "2026-12-03");
});

test("the hero falls back to the other days' words", () => {
  const days = { other: { title: "Kitchen basics, a tap away.", line: null, action_label: "Take a look", action_link: "/monthly", tiles: [] } };
  const h = H.pickHero({ hero: { days, festival_day: null, week_days: 7 } }, new Date("2026-12-02T03:30:00Z"));
  assert.equal(h.kind, "other");
  assert.equal(h.title, "Kitchen basics, a tap away.");
  assert.equal(H.pickHero({ hero: { days: {}, festival_day: null, week_days: 7 } }, new Date()), null);
});

test("'nothing changed' keeps the package held, and only that version", () => {
  const have = { version: "v1", places: [] };
  assert.equal(H.isUnchanged({ unchanged: true, version: "v1" }), true);
  assert.equal(H.isUnchanged(have), false);
  assert.equal(H.settleAnswer({ unchanged: true, version: "v1" }, have), have);
  assert.equal(H.settleAnswer({ unchanged: true, version: "v2" }, have), null);
  const fresh = { version: "v2", places: [] };
  assert.equal(H.settleAnswer(fresh, have), fresh);
});

const prod = (id, category_id = "c-rice") => ({ id, name: id, price: 1000, category_id });
const store = (places) => ({ row_min_items: 3, places, fees: null });
const place = (kind, n, extra = {}) => ({ kind, title: kind, subtitle: null, link: `/row/${kind}`, items: Array.from({ length: n }, (_, i) => prod(`${kind}-${i}`)), ...extra });

test("the rows in the boards' order with our blocks between them; thin rows left out", () => {
  const s = store([place("kitchen", 4), place("popular", 2), place("big_packs", 3), place("deals", 5), place("brands", 2)]);
  const blocks = H.arrangeHome(s, null);
  const names = blocks.map((b) => (b.type === "place" ? b.place.kind : `[${b.name}]`));
  assert.deepEqual(names, [
    "kitchen",
    "big_packs",
    "[order_your_way]",
    "[morning]",
    "[two_day]",
    "[festival]",
    "[season]",
    "deals",
    "[savings]",
    "brands",
    "[family]",
    "[business]",
  ]);
});

test("the customer's order: rows, items, and their own places in place of the store's", () => {
  const s = store([place("kitchen", 4), place("popular", 4), place("deals", 4), place("different", 4)]);
  const personal = {
    place_order: ["deals", "kitchen", "popular", "different"],
    order: { deals: ["deals-3", "deals-1"] },
    places: [place("different", 1, { title: "Something different this week." }), place("kitchen", 2, { title: "mine" })],
  };
  const blocks = H.arrangeHome(s, personal).filter((b) => b.type === "place");
  assert.deepEqual(blocks.map((b) => b.place.kind), ["deals", "kitchen", "popular", "different"]);
  assert.deepEqual(blocks[0].place.items.map((i) => i.id), ["deals-3", "deals-1", "deals-0", "deals-2"]);
  // The customer's own kitchen basics (two of their regulars) show even under the row minimum.
  assert.equal(blocks[1].place.title, "mine");
  assert.equal(blocks[3].place.items.length, 1);
});

test("Easy mode keeps kitchen basics, big packs, good value, the banners and the end", () => {
  const s = store(["kitchen", "popular", "big_packs", "combos", "new", "regional", "different", "deals", "brands"].map((k) => place(k, 4)));
  const names = H.arrangeHome(s, null, { easy: true }).map((b) => (b.type === "place" ? b.place.kind : `[${b.name}]`));
  assert.deepEqual(names, ["kitchen", "big_packs", "[order_your_way]", "[morning]", "[two_day]", "[festival]", "deals", "[savings]"]);
  // A block that cannot show here is left out.
  const noMorning = H.arrangeHome(s, null, { ours: { morning: false, two_day: false } }).map((b) => (b.type === "ours" ? b.name : null)).filter(Boolean);
  assert.equal(noMorning.includes("morning"), false);
  assert.equal(noMorning.includes("two_day"), false);
});

test("the categories grid follows the customer; without them the store's order", () => {
  const deps = [
    { slug: "snacks", children: [{ slug: "chips" }, { slug: "sweets" }] },
    { slug: "grocery", children: [{ slug: "oil" }, { slug: "atta-rice-dal" }, { slug: "dairy" }] },
  ];
  assert.equal(H.arrangeCategories(deps, null), deps);
  const out = H.arrangeCategories(deps, { category_order: ["grocery"], tile_order: { grocery: ["atta-rice-dal"] } });
  assert.deepEqual(out.map((d) => d.slug), ["grocery", "snacks"]);
  assert.deepEqual(out[0].children.map((c) => c.slug), ["atta-rice-dal", "oil", "dairy"]);
  assert.deepEqual(out[1].children.map((c) => c.slug), ["chips", "sweets"]);
});

test("kitchen basics' groups by the shelves above each item", () => {
  const cats = [
    { id: "g", parent_id: null, slug: "grocery-kitchen" },
    { id: "a", parent_id: "g", slug: "atta-rice-dal" },
    { id: "a1", parent_id: "a", slug: "atta-rice-dal-rice" },
    { id: "v", parent_id: "g", slug: "vegetables-fruits" },
    { id: "v1", parent_id: "v", slug: "vegetables-fruits-fresh-vegetables" },
    { id: "s", parent_id: null, slug: "snacks-drinks" },
  ];
  assert.deepEqual(H.categoryUp(cats, "a1"), ["atta-rice-dal-rice", "atta-rice-dal", "grocery-kitchen"]);
  const groups = H.kitchenGroups([prod("rice", "a1"), prod("tomato", "v1"), prod("chips", "s")], cats);
  assert.deepEqual(groups.map((g) => [g.label, g.items.map((i) => i.id)]), [["Monthly essentials", ["rice"]], ["Fresh", ["tomato"]]]);
});

test("big packs' price per kg or litre", () => {
  assert.equal(H.perUnitPrice(148000, "26 kg", 26000), "₹57/kg");
  assert.equal(H.perUnitPrice(69000, "5 L", 5000), "₹138/L");
  assert.equal(H.perUnitPrice(69000, "5 L", null), null);
});

test("the area in the popular row's title", () => {
  assert.equal(H.areaTitle("Popular in {area} this week.", "Kondapur"), "Popular in Kondapur this week.");
  assert.equal(H.areaTitle("Popular in {area} this week.", ""), "Popular here this week.");
});

test("the store's package opens Home for up to 24 hours", () => {
  const now = Date.parse("2026-12-03T10:00:00Z");
  assert.equal(H.storedPackageUsable(now - 23 * 3600_000, now), true);
  assert.equal(H.storedPackageUsable(now - 24 * 3600_000, now), false);
  assert.equal(H.storedPackageUsable(null, now), false);
  // A clock set far ahead never keeps a package forever.
  assert.equal(H.storedPackageUsable(now + 3600_000, now), false);
});

test("the search hint turns, and one shows the assistant", () => {
  const hints = H.searchHints(null);
  assert.ok(hints.includes("Ask for 'breakfast for 4'"));
  assert.ok(hints.includes("Search for 'toor dal'"));
  const s = store([place("popular", 3)]);
  assert.deepEqual(H.searchHints(s).slice(0, 3), ["Search for 'popular-0'", "Search for 'popular-1'", "Search for 'popular-2'"]);
});

test("the free-delivery line under the cart bar", () => {
  const fees = { delivery_fee: 2500, free_delivery_from: 34900 };
  assert.equal(H.freeDeliveryLeft(fees, 22900), 12000);
  assert.equal(H.freeDeliveryLeft(fees, 34900), null);
  assert.equal(H.freeDeliveryLeft({ delivery_fee: 0, free_delivery_from: 34900 }, 100), null);
  assert.equal(H.freeDeliveryLeft(fees, 0), null);
  assert.equal(H.topUpTotal([{ price: 10000, quantity: 2 }, { price: 500, quantity: 0 }]), 20500);
});

test("the website: which sources a package is served for, its cache rule and its links", () => {
  assert.equal(H.isHomeSource("list:dark_store"), true);
  assert.equal(H.isHomeSource("list:godown"), true);
  assert.equal(H.isHomeSource("6a1f2b8e-0000-4000-8000-000000000001"), true);
  assert.equal(H.isHomeSource("list:b2b"), false);
  assert.equal(H.isHomeSource("../etc"), false);
  assert.equal(H.isHomeSource(""), false);
  // Prices at Cloudflare never more than 30 seconds behind; the browser always re-asks.
  const cc = Object.fromEntries(H.HOME_PACKAGE_CACHE_CONTROL.split(",").map((x) => x.trim().split("=")));
  assert.equal(cc["max-age"], "0");
  assert.ok(Number(cc["s-maxage"]) + Number(cc["stale-while-revalidate"]) <= 60);
  assert.equal(H.homeLinkForWeb("/buy-again"), "/account/buy-again");
  assert.equal(H.homeLinkForWeb("/account/morning-book"), "/account/morning/book");
  assert.equal(H.homeLinkForWeb("/festival?id=abc"), "/festival?f=abc");
  assert.equal(H.homeLinkForWeb("/category/atta-rice-dal"), "/category/atta-rice-dal");
  assert.equal(H.homeLinkForWeb("/monthly-list"), "/monthly-list");
});

test("the privacy policy says how Home is arranged (one text for the website and the app)", async () => {
  const L = await import("../packages/shared/src/legal.ts");
  const C = await import("../packages/shared/src/company.ts");
  const page = L.legalPage("privacy", C.COMPANY);
  const lines = page.sections.flatMap((s) => s.body);
  assert.ok(lines.includes("We arrange your Home once a day from what you buy, view and search on RationMart, so the things you use come first."));
});
