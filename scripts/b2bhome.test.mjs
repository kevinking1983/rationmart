// The Business Home (b2bhome build, 0154; packages/api/src/b2bHome.ts): the rows in the business's order with the
// popular row of its type and the bulk row under its type's title, our blocks between them, Easy mode, the hero
// (festival weeks first), the chips and search hints by type, the standing order card's words, the shop's minimum
// line, kitchen basics' business groups, and the Console's error words.
// Run: node --test scripts/b2bhome.test.mjs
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
const B = await import("../packages/api/src/b2bHome.ts");

const card = (id, extra = {}) => ({ id, name: id, price: 10000, category_id: null, ...extra });
const place = (kind, ids, extra = {}) => ({ kind, title: `${kind} title`, subtitle: null, items: ids.map((i) => card(i)), link: `/row/${kind}`, ...extra });

const shop = {
  row_min_items: 3,
  hero: { days: {}, festival_day: null, week_days: 7 },
  chips: [{ kind: "festival", label: "Sankranti", link: "/festival?id=f" }],
  places: [
    place("kitchen", ["k1", "k2", "k3"]),
    place("bulk", ["b1", "b2", "b3"], { title: "Bulk packs.", subtitle: "Sacks, tins and cases, with the price per kg" }),
    place("popular", ["p1", "p2", "p3"], { title: "Popular at the shop this week.", subtitle: "Ordered more by businesses here this week", type: null }),
    place("popular", ["t1", "t2", "t3"], { title: "Popular with {area} {noun} this week.", subtitle: "Ordered more by {noun} here this week", type: "tiffin" }),
    place("new", ["n1", "n2", "n3"]),
    place("deals", ["d1", "d2"]),
    place("brands", ["br1", "br2"]),
  ],
};
const mine = {
  mode: "own",
  profile: {
    type: "tiffin",
    noun: "kitchens",
    bulk_title: "Bulk packs for kitchens.",
    hero: { title: "Fresh stock for breakfast kitchens.", line: "Rava, dals and oil are in, in kitchen sizes.", action_label: "Take a look", action_link: "/row/bulk", tiles: [] },
    chips: [{ kind: "type", label: "Bulk packs", link: "/row/bulk" }, { kind: "type", label: "Rava and dals", link: "/search?q=rava" }],
    hints: ["idli rava 25 kg", "urad dal 30 kg"],
  },
  place_order: ["bulk", "kitchen", "popular", "new", "deals", "brands"],
  order: { bulk: ["b3", "b1"] },
  places: [{ kind: "kitchen", title: "Kitchen basics, a tap away.", subtitle: null, items: [card("mine1", { quantity: 2 })], link: "/buy-again" }],
};

test("the rows in the business's order: its own kitchen basics, its type's popular row and bulk title, thin rows left out", () => {
  const blocks = B.arrangeBusinessHome(shop, mine, { area: "Kondapur" });
  const kinds = blocks.map((b) => (b.type === "place" ? b.place.kind : `ours:${b.name}`));
  assert.deepEqual(kinds, ["bulk", "kitchen", "popular", "ours:order_your_way", "ours:invoice", "new", "brands", "ours:festival"]);
  const bulk = blocks[0].place;
  assert.equal(bulk.title, "Bulk packs for kitchens.");
  assert.deepEqual(bulk.items.map((i) => i.id), ["b3", "b1", "b2"]);
  assert.deepEqual(blocks[1].place.items.map((i) => i.id), ["mine1"]);
  const pop = blocks[2].place;
  assert.equal(pop.title, "Popular with Kondapur kitchens this week.");
  assert.equal(pop.subtitle, "Ordered more by kitchens here this week");
  assert.deepEqual(pop.items.map((i) => i.id), ["t1", "t2", "t3"]);
  // Good value has two items: under the row's minimum, left out.
  assert.ok(!kinds.includes("deals"));
});

test("another type, no area, Easy mode and the blocks a screen cannot show", () => {
  const other = { ...mine, profile: { ...mine.profile, type: "bakery", noun: "bakeries" }, place_order: [] };
  const blocks = B.arrangeBusinessHome(shop, other, {});
  const pop = blocks.find((b) => b.type === "place" && b.place.kind === "popular").place;
  assert.equal(pop.title, "Popular at the shop this week.");
  assert.deepEqual(pop.items.map((i) => i.id), ["p1", "p2", "p3"]);
  assert.equal(B.businessPopularTitle("Popular with {area} {noun} this week.", null, "bakeries"), "Popular with bakeries here this week.");
  const easy = B.arrangeBusinessHome(shop, mine, { easy: true, ours: { invoice: false } }).map((b) => (b.type === "place" ? b.place.kind : `ours:${b.name}`));
  assert.deepEqual(easy, ["bulk", "kitchen", "ours:order_your_way", "ours:festival"]);
  // No package of its own yet (it is loading): the shop's rows in the boards' order.
  const none = B.arrangeBusinessHome(shop, null, {}).filter((b) => b.type === "place").map((b) => b.place.kind);
  assert.deepEqual(none, ["kitchen", "bulk", "popular", "new", "brands"]);
});

test("the hero: festival weeks first, else the type's", () => {
  const fest = { title: "Sankranti orders ahead?", line: "Til, jaggery and oil tins are in.", action_label: "See the list", action_link: "/festival?id=f", tiles: [] };
  const withFest = { hero: { days: { festival: fest }, festival_day: "2027-01-14", week_days: 7 } };
  assert.equal(B.businessHero(withFest, mine, new Date("2027-01-10T04:00:00Z")).title, "Sankranti orders ahead?");
  assert.equal(B.businessHero(withFest, mine, new Date("2027-01-01T04:00:00Z")).title, "Fresh stock for breakfast kitchens.");
  assert.equal(B.businessHero(shop, null), null);
});

test("chips and hints by type", () => {
  assert.deepEqual(B.businessChips(shop, mine).map((c) => c.label), ["Bulk packs", "Rava and dals", "Sankranti"]);
  assert.deepEqual(B.businessChips(null, null).map((c) => c.label), ["Bulk packs"]);
  assert.deepEqual(B.businessHints(mine), ["Search for 'idli rava 25 kg'", "Search for 'urad dal 30 kg'"]);
  assert.equal(B.businessHints(null).length, 4);
});

test("the standing order card's words", () => {
  const s = { id: "s", store_id: "x", store_name: "Shop", frequency: "weekly", days: [4, 1], month_day: null, date: "2026-12-07", closes_at: "2026-12-06T15:30:00Z",
              window_from: "06:30", window_to: "08:00", items: 8, amount: 1842000, payment: "cod", changed: false };
  assert.equal(B.standingEyebrow(s), "STANDING ORDER · MON AND THU");
  assert.deepEqual(B.standingCardLines(s), { date: "Monday, 7 Dec", line: "6:30 to 8 am · 8 items · Pay at delivery", amount: "₹18,420 at today's prices" });
  assert.equal(B.standingClosesWords(s.closes_at), "Change or skip by 9 pm on Sunday.");
  assert.equal(B.standingEyebrow({ frequency: "monthly", days: [] }), "STANDING ORDER · MONTHLY");
  assert.equal(B.standingEyebrow({ frequency: "weekly", days: [1, 2, 3, 4, 5, 6, 7] }), "STANDING ORDER · EVERY DAY");
  assert.equal(B.standingCardLines({ ...s, items: 1, payment: "prepaid" }).line, "6:30 to 8 am · 1 item · Pay online");
  // The words follow section 8: no habits, pressure or exclamation marks.
  for (const w of [B.STANDING_NONE, B.INVOICE_BANNER.title, ...B.BUSINESS_PROMISES.map((p) => p.b)]) assert.ok(!/!|running low|you usually|hurry/i.test(w), w);
});

test("the receiving line and the shop's minimum", () => {
  assert.equal(B.businessReceivingLine("Shop 4, Main Road", [{ from: "06:00", to: "09:30" }]), "To Shop 4, Main Road · receiving 6 to 9:30 am");
  assert.equal(B.businessReceivingLine(null, []), null);
  assert.equal(B.shopMinimumLine("Sri Balaji Wholesale", 150000, 659000), "Sri Balaji Wholesale's ₹1,500 minimum reached");
  assert.equal(B.shopMinimumLine("Sri Balaji Wholesale", 150000, 115000), "₹350 more for Sri Balaji Wholesale's ₹1,500 minimum");
  assert.equal(B.shopMinimumLine("Shop", 0, 100), null);
});

test("kitchen basics' business groups (three at most) and in one tap's total", () => {
  const cats = [
    { id: "d1", parent_id: null, slug: "grocery-kitchen" },
    { id: "c1", parent_id: "d1", slug: "atta-rice-dal" },
    { id: "c2", parent_id: "d1", slug: "oil-ghee-masala" },
    { id: "d2", parent_id: null, slug: "household-essentials" },
    { id: "c3", parent_id: "d2", slug: "cleaners-repellents" },
  ];
  const items = [card("rava", { category_id: "c1" }), card("oil", { category_id: "c2" }), card("bags", { category_id: "c3" })];
  assert.deepEqual(B.businessKitchenGroups(items, cats).map((g) => g.label), ["Staples", "Oils and masalas", "Cleaning and packing"]);
  assert.equal(B.oneTapTotal([card("a", { price: 120000, quantity: 2 }), card("b", { price: 200000 })]), 440000);
});

test("the Console's words for a refused profile", () => {
  assert.deepEqual(B.b2bHomeProblems({ message: "BAD_PROFILE", details: '["The hero: \\"running low\\" talks about the person\'s habits."]' }), [
    'The hero: "running low" talks about the person\'s habits.',
  ]);
  assert.deepEqual(B.b2bHomeProblems({ message: "BAD_WORDS", details: null }), ["Check the words and the items."]);
  assert.deepEqual(B.b2bHomeProblems({ message: "FORBIDDEN" }), ["Only admins can change this."]);
  assert.equal(B.profileItemWords({ amount: 10, unit: "kg", every_days: 7 }), "10 kg every 7 days");
  assert.equal(B.profileItemWords({ amount: 200, unit: "pcs", every_days: 1 }), "200 pieces every day");
});
