// The shopping assistant's answers beyond adding items (packages/api/src/assistantIntents.ts) and
// how the conversation carries them (assistant.ts): pure functions with fake data and effects.
// Run: node --test scripts/assistant-intents.test.mjs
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
const I = await import("../packages/api/src/assistantIntents.ts");
const A = await import("../packages/api/src/assistant.ts");
const { answersFor } = await import("../packages/api/src/assistantAnswers.ts");
const L = await import("../packages/api/src/assistantLanguages.ts");
const { ASSIST_INTENTS } = I;
const SERVER = await import("../supabase/functions/ai-assist/prompts.ts");

const NOW = Date.parse("2026-11-01T10:00:00Z");
const DAY = 86_400_000;
const SLOTS = {
  cart_action: null, order_ref: null, order_number: null, dish: null, servings: null, amount_rupees: null, period: null, people: null,
  problem: null, rating: null, coupon_code: null, address_hint: null, payment_method: null, substitution: null, help_topic: null, language: null,
};
const cand = (id, name, unit, price, extra = {}) => ({ product_id: id, slug: id, name, brand: null, unit, price, mrp: price, available: true, image: null, is_veg: true, packs: 1, size_match: false, usual: false, unit_price: null, ...extra });
const line = (as_said, terms, candidates, extra = {}) => ({ as_said, quantity: null, unit: null, search_terms: terms, status: "clear", choice: candidates[0]?.product_id ?? null, why: "only", candidates, ai: true, ...extra });
const read = (kind, lines = [], slots = {}) => ({ intent: "other", kind, slots: { ...SLOTS, ...slots }, search: null, lines, unclear: [] });

const product = (id, name, price, available = 10) => ({ id, slug: id, name, description: null, unit_label: "1 kg", mrp: price, price, images: [], is_veg: true, category_id: "c", brand_name: null, available, orderable: true });
const item = (id, product_id, name, quantity, price) => ({ id, product_id, name, unit_label: "1 kg", image_url: null, quantity, unit_price: price, mrp: price, line_total: price * quantity });
const order = (id, number, status, items, extra = {}) => ({
  id, order_number: number, user_id: "me", store_id: "s1", status, payment_method: "cod", subtotal: 0, discount: 0, delivery_fee: 0, handling_fee: 0, tip: 0, total: 54000,
  coupon_code: null, promised_at: null, delivered_at: null, cancelled_at: null, cancel_reason: null, rider_id: null, customer_note: null, channel: "ten_min",
  slot_start: null, slot_end: null, address_snapshot: {}, created_at: "2026-10-30T05:00:00Z", order_items: items, ...extra,
});
const STORE = { id: "s1", name: "RATION Central", code: "RC01", is_open: true, promised_minutes: 15, min_order_amount: 19900, delivery_fee: 2500, free_delivery_above: 29900, opens_at: "07:00", closes_at: "23:00", distance_m: 900 };
const ORDERS = [
  order("o2", "RT26517300100232", "out_for_delivery", [item("i3", "milk", "Toned Milk", 2, 2800)], { promised_at: "2026-11-01T10:20:00Z" }),
  order("o1", "RT26517300100231", "delivered", [item("i1", "dal", "Toor Dal", 1, 18500), item("i2", "milk", "Toned Milk", 2, 2800)], { delivered_at: new Date(NOW - 2 * 3600_000).toISOString() }),
  order("o0", "RT26517300100100", "delivered", [item("i0", "rice", "Sona Masoori Rice", 1, 60000)], { delivered_at: new Date(NOW - 20 * DAY).toISOString() }),
];
const ADDRESSES = [
  { id: "a1", user_id: "me", label: "home", recipient_name: null, recipient_phone: null, line1: "12 MG Road", line2: null, landmark: null, city: "Bengaluru", state: "KA", pincode: "560001", lat: 1, lng: 1, is_default: true, created_at: "" },
  { id: "a2", user_id: "me", label: "work", recipient_name: null, recipient_phone: null, line1: "Tech Park", line2: null, landmark: null, city: "Bengaluru", state: "KA", pincode: "560037", lat: 1, lng: 1, is_default: false, created_at: "" },
];

/** The customer's own data, as the apps read it with their session. Records what was asked. */
const fakeData = (over = {}) => {
  const calls = [];
  const rec = (name, value) => (...args) => { calls.push([name, ...args]); return Promise.resolve(typeof value === "function" ? value(...args) : value); };
  return {
    calls,
    data: {
      section: "ten_min", store: STORE, located: true, smallOrderFee: 2000, couponCode: null,
      cart: [{ product_id: "dal", name: "Toor Dal", unit_label: "1 kg", quantity: 1, price: 18500 }],
      orders: rec("orders", ORDERS),
      products: rec("products", (ids) => ids.map((id) => ({ dal: product("dal", "Toor Dal", 18500), milk: product("milk", "Toned Milk", 2800), rice: product("rice", "Sona Masoori Rice", 60000, 0), atta: product("atta", "Atta", 25000) })[id]).filter(Boolean)),
      walletBalance: rec("walletBalance", 12550),
      walletTransactions: rec("walletTransactions", [{ id: "w1", amount: 2800, kind: "refund", note: null, created_at: "2026-10-31T06:00:00Z" }]),
      tickets: rec("tickets", [{ id: "t1", ticket_number: "TK-1001", status: "waiting_approval" }]),
      coupons: rec("coupons", [{ id: "c1", code: "WELCOME50", title: "₹50 off your first order", description: null, discount_type: "flat", discount_value: 5000, max_discount: null, min_order_amount: 19900, first_order_only: true }]),
      addresses: rec("addresses", ADDRESSES),
      preferences: rec("preferences", { substitution_mode: "call_me", max_price_increase_pct: 10, same_brand_only: false, personal_suggestions: true }),
      plan: rec("plan", { section: "ten_min", monthly_budget: 500000, people: 3, items: [{ product_id: "atta", quantity: 2 }, { product_id: "rice", quantity: 1 }], updated_at: "" }),
      planSuggest: rec("planSuggest", { items: [{ product_id: "atta", name: "Atta", unit: "5 kg", price: 25000, quantity: 1, reason: "staple" }, { product_id: "dal", name: "Toor Dal", unit: "1 kg", price: 18500, quantity: 2, reason: "staple" }], left_out: [{ label: "Ghee", why: "budget" }], total: 62000, budget: 70000 }),
      freshness: rec("freshness", { days: 5, fresh_until: "2026-11-09" }),
      related: rec("related", [{ product_id: "milk", for_product_id: "dal", kind: "together", reason: "Often bought with Toor Dal" }]),
      complaintWindowHours: rec("complaintWindowHours", 24),
      now: () => NOW,
      ...over,
    },
  };
};

/** The customer's own buttons. Records every call, so tests see exactly what an Accept does. */
const fakeEffects = () => {
  const done = [];
  const fx = new Proxy({}, { get: (_, name) => (...args) => { done.push([name, ...args]); return name === "sendTicket" ? Promise.resolve("ticket-1") : Promise.resolve(); } });
  return { fx, done };
};

const DAL = line("toor dal", ["toor dal", "kandi pappu"], [cand("dal", "Toor Dal", "1 kg", 18500, { unit_price: 18500 }), cand("dal2", "Toor Dal", "500 g", 9800, { brand: "Tata", unit_price: 19600 })]);

test("the apps know the same intents as the AI's schema (supabase/functions/ai-assist/prompts.ts)", () => {
  assert.deepEqual([...ASSIST_INTENTS].sort(), Object.keys(SERVER.ASSIST_INTENTS).sort());
  assert.deepEqual(SERVER.ASSIST_SCHEMA.properties.intent.enum, Object.keys(SERVER.ASSIST_INTENTS));
  assert.deepEqual(Object.keys(SERVER.ASSIST_SCHEMA.properties.slots.properties).sort(), Object.keys(SLOTS).sort());
});

test("every intent of the AI's schema has an answer, and nothing is changed while answering", async () => {
  const { data, calls } = fakeData();
  for (const kind of ASSIST_INTENTS) {
    const r = await I.resolve("en", read(kind, [DAL], { order_ref: "last", dish: "dal", amount_rupees: 700, coupon_code: "WELCOME50", address_hint: "office", substitution: "remove", help_topic: "returns", language: "te", rating: 4, problem: "missing", payment_method: "cod" }), "rec-1", data);
    assert.ok(r.kind === "lines" || (r.kind === "card" && r.card.rows.length > 0 && r.say), `${kind} gave no answer`);
    if (r.kind === "card") assert.equal(r.card.recommendationId, "rec-1", `${kind}: the card keeps its suggestion`);
  }
  // Only reads: no function that changes anything is in the data the resolver gets.
  assert.ok(calls.every(([name]) => !/save|set|create|cancel|rate|alert/i.test(name)));
});

test("cancel: once ordered is ordered, a polite no in every language, with track and help instead", async () => {
  for (const lang of L.ASSISTANT_LANGUAGES.map((l) => l.code)) {
    const r = await I.resolve(lang, read("cancel_order"), null, fakeData().data);
    assert.equal(r.kind, "card");
    assert.equal(r.card.kind, "info", "nothing to accept: no cancel action exists");
    assert.equal(r.card.rows[0], answersFor(lang).cancelNever ?? answersFor(lang).cannotCancel);
    assert.deepEqual(r.card.links.map((l) => l.to.page), ["order", "help_new"]);
    assert.equal(r.card.links[0].to.id, "o2", "the order on the way");
    if (lang !== "en") assert.notEqual(r.card.rows[0], answersFor("en").cannotCancel, `${lang} has its own sentence`);
  }
});

test("track: status and expected time from the order; nothing on the way says so", async () => {
  const r = await I.resolve("en", read("track_order"), null, fakeData().data);
  assert.deepEqual(r.card.rows, ["Order RT26517300100232 is on the way.", `Expected by ${new Date("2026-11-01T10:20:00Z").toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })}.`]);
  assert.deepEqual(r.card.links[0].to, { page: "order", id: "o2" });
  const none = await I.resolve("hi", read("track_order"), null, fakeData({ orders: async () => [ORDERS[1]] }).data);
  assert.equal(none.card.rows[0], "आपका कोई ऑर्डर रास्ते में नहीं है।");
});

test("history, wallet, refunds and offers come from the customer's own data, amounts formatted from paise", async () => {
  const { data } = fakeData();
  const h = await I.resolve("en", read("order_history"), null, data);
  assert.equal(h.card.rows[0], "Your last 3 order(s):");
  assert.match(h.card.rows[1], /^RT26517300100232 · .* · ₹540 · on the way$/);
  assert.equal((await I.resolve("te", read("wallet_balance"), null, data)).card.rows[0], "మీ RationMart వాలెట్‌లో ₹125.50 ఉంది.");
  const refunds = await I.resolve("en", read("refund_status"), null, data);
  assert.deepEqual(refunds.card.rows.slice(1), ["₹28 was refunded to your wallet on 31 Oct.", "Request TK-1001: waiting for approval."]);
  const offers = await I.resolve("en", read("offers"), null, data);
  assert.equal(offers.card.rows[1], "WELCOME50: ₹50 off your first order, on orders of ₹199 or more, first order only");
  const b2b = await I.resolve("en", read("offers"), null, fakeData({ section: "b2b" }).data);
  assert.equal(b2b.card.rows[0], "There are no offers right now.");
});

test("product questions answer from the matched products: price, cheaper per kg, sizes, veg, freshness, availability", async () => {
  const { data } = fakeData();
  const price = await I.resolve("en", read("price", [DAL]), "r", data);
  assert.equal(price.card.kind, "products");
  assert.equal(price.card.rows[0], "Toor Dal: 1 kg, ₹185 (₹185 per kg).");
  const cheaper = await I.resolve("en", read("cheaper_option", [DAL]), "r", data);
  assert.equal(cheaper.card.rows[0], "The best price is Toor Dal, 1 kg, ₹185 (₹185 per kg).");
  const sizes = await I.resolve("en", read("brands_sizes", [DAL]), "r", data);
  assert.equal(sizes.card.rows[0], "toor dal: Toor Dal 1 kg; Tata Toor Dal 500 g.");
  assert.equal((await I.resolve("en", read("veg_check", [DAL]), "r", data)).card.rows[0], "Toor Dal is vegetarian.");
  const fresh = await I.resolve("en", read("freshness", [DAL]), "r", data);
  assert.deepEqual(fresh.card.rows, ["Toor Dal reaches you with at least 5 days before its expiry date.", "The freshest now is good until 9 Nov."]);
  const stock = await I.resolve("en", read("availability", [DAL]), "r", data);
  assert.equal(stock.card.rows[0], "Yes, Toor Dal is in stock.");
  const none = await I.resolve("en", read("price", [line("saffron", ["saffron"], [])]), "r", data);
  assert.equal(none.card.rows[0], "saffron is not sold here.");
});

test("out of stock: in-stock options cheapest first, and 'tell me when it is back' needs the customer's yes", async () => {
  const ghee = line("ghee", ["ghee"], [cand("g1", "Cow Ghee", "1 L", 65000, { available: false }), cand("g2", "Buffalo Ghee", "500 ml", 30000, { unit_price: 60000 }), cand("g3", "Desi Ghee", "1 L", 55000, { unit_price: 55000 })]);
  const { data } = fakeData();
  const sub = await I.resolve("en", read("substitute", [ghee]), "r", data);
  assert.equal(sub.card.kind, "products");
  assert.equal(sub.card.rows[0], "Cow Ghee is out of stock. You could have one of these instead:");
  assert.deepEqual(sub.card.products.map((p) => p.product_id), ["g2", "g3"]);
  assert.equal(sub.card.notify.product_id, "g1");
  // The product card's button turns into a card to confirm (consent), not a saved alert.
  const ask = I.notifyCard("en", sub.card, "RATION Central");
  assert.equal(ask.kind, "confirm");
  assert.match(ask.rows[0], /^Tell you when Cow Ghee is back at RATION Central\? You get one notification/);
  const { fx, done } = fakeEffects();
  assert.equal(await I.applyCard(ask, "en", fx), "OK. I will tell you when Cow Ghee is back.");
  assert.deepEqual(done, [["stockAlert", "s1", "g1"]]);
  // Asking for an alert directly.
  const notify = await I.resolve("hi", read("notify_me", [ghee]), "r", data);
  assert.equal(notify.card.kind, "confirm");
  assert.deepEqual(notify.card.change, { type: "stock_alert", store_id: "s1", product_id: "g1", name: "Cow Ghee" });
  const already = await I.resolve("en", read("notify_me", [DAL]), "r", data);
  assert.equal(already.card.rows[0], "Toor Dal is in stock now.");
});

test("change the cart: set or remove a line already in it, edit the quantity, then the cart's own buttons do it", async () => {
  const { data } = fakeData();
  const set = await I.resolve("en", read("change_cart", [{ ...DAL, quantity: 3 }], { cart_action: "set" }), "r", data);
  assert.equal(set.card.rows[0], "Change Toor Dal from 1 to 3?");
  const edited = I.setQuantityIn(set.card, 2);
  assert.equal(edited.edited, true);
  const { fx, done } = fakeEffects();
  assert.equal(await I.applyCard(edited, "en", fx), "Your cart is updated.");
  assert.deepEqual(done, [["setCartQuantity", "dal", 2]]);
  const remove = await I.resolve("en", read("change_cart", [DAL], { cart_action: "remove" }), "r", data);
  assert.equal(remove.card.rows[0], "Remove Toor Dal from your cart?");
  assert.equal(remove.card.change.quantity, 0);
  const missing = await I.resolve("en", read("change_cart", [line("ghee", ["ghee"], [cand("g", "Ghee", "1 L", 1)])], { cart_action: "remove" }), "r", data);
  assert.equal(missing.card.kind, "info");
  assert.equal(missing.card.rows[0], "ghee is not in your cart.");
});

test("reorder (last order, a number, the monthly list) and a budget basket become lines with today's prices and stock", async () => {
  const { data, calls } = fakeData();
  const last = await I.resolve("en", read("reorder", [], { order_ref: "last" }), "r", data);
  assert.equal(last.kind, "lines");
  assert.deepEqual(last.lead, ["From your order RT26517300100232:"]);
  assert.deepEqual(last.order.lines.map((l) => [l.status, l.candidates[0].packs, l.ai]), [["clear", 2, false]]);
  const byNumber = await I.resolve("en", read("reorder", [], { order_ref: "number", order_number: "100100" }), "r", data);
  assert.deepEqual(byNumber.lead, ["From your order RT26517300100100:"]);
  assert.equal(byNumber.order.lines[0].status, "missing", "rice is out of stock now");
  const monthly = await I.resolve("en", read("reorder", [], { order_ref: "monthly_list" }), "r", data);
  assert.deepEqual(monthly.lead, ["From your monthly list:"]);
  assert.deepEqual(monthly.order.lines.map((l) => l.status), ["clear", "missing"]);
  const basket = await I.resolve("en", read("budget_basket", [], { amount_rupees: 700, period: "week" }), "r", data);
  assert.deepEqual(basket.lead, ["A basket for ₹700:", "1 more item(s) did not fit the budget."]);
  assert.deepEqual(calls.find((c) => c[0] === "planSuggest"), ["planSuggest", 70000, 3], "₹700 in paise, for the 3 people of the saved plan");
  // The conversation reads them out and asks before anything goes in the cart.
  const step = A.resolved(A.startConversation("en"), basket);
  assert.equal(step.conv.stage, "confirming");
  assert.equal(step.say, "A basket for ₹700: 1 more item(s) did not fit the budget. I understood: 1 × Atta, 1 kg, ₹250; 2 × Toor Dal, 1 kg, ₹370. Total ₹620. Shall I add these to your cart?");
});

test("a recipe is the add-to-cart flow with the dish as the lead", () => {
  const order = { ...read("recipe", [DAL], { dish: "dal tadka", servings: 4 }), intent: "other" };
  const step = A.received(A.startConversation("en"), order, "r");
  assert.equal(step.conv.stage, "confirming");
  assert.match(step.say, /^For dal tadka for 4: I understood: 1 × Toor Dal/);
});

test("report a problem: a help request drafted from the order's own items; the customer edits and sends it", async () => {
  const { data } = fakeData();
  const r = await I.resolve("en", read("report_problem", [line("milk", ["milk"], [cand("milk", "Toned Milk", "500 ml", 2800)])], { problem: "missing" }), "rec-9", data);
  assert.equal(r.card.kind, "ticket");
  assert.equal(r.card.draft.order_number, "RT26517300100231");
  assert.equal(r.card.draft.category, "missing_item");
  assert.deepEqual(r.card.draft.items.map((i) => [i.name, i.chosen]), [["Toor Dal", false], ["Toned Milk", true]]);
  assert.equal(r.card.draft.body, "These items were missing from my order: Toned Milk (1 kg) × 2.");
  // Ticking another item rewrites the draft message; the customer's own words are kept.
  const more = I.editDraft(r.card, { toggle: "i1" }, "en");
  assert.equal(more.draft.body, "These items were missing from my order: Toor Dal (1 kg) × 1, Toned Milk (1 kg) × 2.");
  const own = I.editDraft(more, { body: "Milk and dal did not come" }, "en");
  const { fx, done } = fakeEffects();
  assert.equal(await I.applyCard(own, "en", fx), "Sent. Support will reply in Help.");
  assert.deepEqual(done, [["sendTicket", { order_id: "o1", category: "missing_item", body: "Milk and dal did not come", items: [{ order_item_id: "i1", quantity: 1 }, { order_item_id: "i2", quantity: 2 }] }]]);
  // In Telugu, the draft is in Telugu with the item names from the order.
  const te = await I.resolve("te", read("report_problem", [line("paalu", ["milk", "paalu"], [cand("milk", "Toned Milk", "500 ml", 2800)])], { problem: "damaged" }), null, data);
  assert.equal(te.card.draft.body, "ఇవి పాడై వచ్చాయి: Toned Milk (1 kg) × 2.");
  // An old order outside the complaint window: no draft, Help instead.
  const old = await I.resolve("en", read("report_problem", [], { problem: "missing", order_number: "RT26517300100100" }), null, data);
  assert.equal(old.card.kind, "info");
});

test("an order number said finds that order among the customer's own only; another number never picks a different order", async () => {
  // The customer's orders, as the app reads them with the customer's session (orders.list: their user id, RLS).
  const mine = [
    order("o5", "RT26482910100045", "out_for_delivery", [item("i5", "milk", "Toned Milk", 2, 2800)], { promised_at: "2026-11-01T10:20:00Z" }),
    order("o4", "RT26482910100031", "delivered", [item("i4", "dal", "Toor Dal", 1, 18500)], { delivered_at: new Date(NOW - 2 * 3600_000).toISOString() }),
    ...ORDERS,
  ];
  const { data } = fakeData({ orders: async () => mine });
  // Found in full, typed with spaces or hyphens or in small letters, or by its last digits.
  for (const said of ["RT26482910100045", "rt26 4829 1010 0045", "RT26-4829-1010-0045", "10100045", "100045"]) {
    const r = await I.resolve("en", read("track_order", [], { order_ref: "number", order_number: said }), null, data);
    assert.deepEqual(r.card.links.map((l) => l.to.id), ["o5"], said);
  }
  assert.equal(I.findOrder(mine, { order_number: "RT26517300100231" })?.id, "o1", "another of theirs");
  assert.equal(I.findOrder(mine, { order_number: "RT26482910100099" }), undefined, "not one of theirs: nothing");
  assert.equal(I.findOrder(mine, { order_number: "45" }), undefined, "too few digits to tell");
  // Someone else's number (or a wrong one): the customer's own active orders are listed, nothing else.
  const track = await I.resolve("en", read("track_order", [], { order_ref: "number", order_number: "RT26482910100099" }), null, data);
  assert.deepEqual(track.card.links.map((l) => l.to.id), ["o5", "o2"]);
  // Rating or reporting a problem with a number that is not theirs does not fall back to another order.
  const rate = await I.resolve("en", read("rate_order", [], { order_ref: "number", order_number: "RT26482910100099", rating: 4 }), null, data);
  assert.equal(rate.card.kind, "info");
  assert.equal(rate.card.rows[0], answersFor("en").nothingToRate);
  const rateMine = await I.resolve("en", read("rate_order", [], { order_ref: "number", order_number: "RT26482910100031", rating: 4 }), null, data);
  assert.equal(rateMine.card.change.order_id, "o4");
  const problem = await I.resolve("en", read("report_problem", [], { problem: "missing", order_ref: "number", order_number: "RT26482910100099" }), null, data);
  assert.equal(problem.card.kind, "info");
  assert.equal(problem.card.rows[0], answersFor("en").noOrderForProblem);
  assert.ok(!problem.card.draft, "no ticket drafted for another order");
  const problemMine = await I.resolve("en", read("report_problem", [], { problem: "missing", order_ref: "number", order_number: "rt 26 4829 1010 0031" }), null, data);
  assert.equal(problemMine.card.draft.order_id, "o4");
  const again = await I.resolve("en", read("reorder", [], { order_ref: "number", order_number: "RT26482910100099" }), "r", data);
  assert.equal(again.card.rows[0], answersFor("en").noPastOrder);
});

test("confirm cards: coupon, address, substitution, language, rating, pairing, checkout go through the customer's own functions", async () => {
  const { data } = fakeData();
  const run = async (kind, slots, lines = []) => {
    const r = await I.resolve("en", read(kind, lines, slots), "r", data);
    assert.equal(r.card.kind, "confirm", kind);
    const { fx, done } = fakeEffects();
    const said = await I.applyCard(r.card, "en", fx);
    return { r, said, done };
  };
  let x = await run("apply_coupon", { coupon_code: "WELCOME50" });
  assert.deepEqual(x.r.card.rows, ["Apply WELCOME50 to your cart?", "Add items worth ₹14 more to use it."]);
  assert.deepEqual(x.done, [["applyCoupon", "WELCOME50"]]);
  x = await run("choose_address", { address_hint: "office" });
  assert.equal(x.r.card.rows[0], "Deliver to Work: Tech Park?");
  assert.equal(x.done[0][1].id, "a2");
  // Edit: the customer picks home instead.
  const home = I.chooseIn(x.r.card, 0);
  assert.equal(home.edited, true);
  assert.equal(home.change.address.id, "a1");
  x = await run("substitution_preference", { substitution: "replace_similar" });
  assert.equal(x.r.card.rows[0], "When an item is out of stock at packing: replace it with a similar item. Save this?");
  assert.deepEqual(x.done, [["savePreferences", { substitution_mode: "replace_similar", max_price_increase_pct: 10, same_brand_only: false, personal_suggestions: true }]]);
  // English only until the language upgrade (OFFERED_LANGUAGES, 25 Nov 2026): another language is not
  // offered (the assistant did not understand), and the choices list English alone.
  const other = await I.resolve("en", read("change_language", [], { language: "ta" }), "r", data);
  assert.equal(other.card.kind, "info");
  x = await run("change_language", { language: "en" });
  assert.deepEqual(x.r.card.choices.map((c) => c.change.lang), ["en"]);
  assert.deepEqual(x.done, [["setLanguage", "en"]]);
  assert.equal(x.said, "OK, English.");
  x = await run("rate_order", { rating: 4 });
  assert.equal(x.r.card.rows[0], "Rate order RT26517300100231 4 out of 5?");
  assert.deepEqual(x.done, [["rateOrder", "o1", 4]]);
  x = await run("pairing", {}, [DAL, line("milk", ["milk"], [cand("milk", "Toned Milk", "500 ml", 2800)])]);
  assert.deepEqual(x.done, [["setPairing", "dal", "milk"]]);
  x = await run("checkout", { payment_method: "cod" });
  assert.equal(x.r.card.rows[0], "Open checkout to pay cash on delivery? You check the order and pay yourself.");
  assert.deepEqual(x.done, [["openCheckout", "cod"]]);
  // Nothing in the cart: no checkout card.
  const empty = await I.resolve("en", read("checkout", [], {}), null, fakeData({ cart: [] }).data);
  assert.equal(empty.card.rows[0], "Your cart is empty.");
});

test("delivery and the store: fees, minimum order, hours, area, from the location (B2B: the shop)", async () => {
  const { data } = fakeData();
  assert.deepEqual((await I.resolve("en", read("delivery_fee"), null, data)).card.rows, [
    "Delivery fee ₹25; free on orders above ₹299.", "Minimum order ₹199; below it a small-order fee of ₹20 is added.", "Add ₹114 more for free delivery.",
  ]);
  assert.deepEqual((await I.resolve("en", read("store_hours"), null, data)).card.rows, ["Open from 7:00 am to 11:00 pm.", "Open now.", "Delivery in about 15 minutes."]);
  assert.equal((await I.resolve("en", read("delivery_area"), null, data)).card.rows[0], "Yes, we deliver to your location from RATION Central.");
  assert.equal((await I.resolve("en", read("delivery_area"), null, fakeData({ store: null }).data)).card.rows[0], "Sorry, we do not deliver to this location yet.");
  const shop = fakeData({ section: "b2b", store: { ...STORE, name: "Sri Lakshmi Traders", confirm_minutes: 20 } }).data;
  assert.equal((await I.resolve("en", read("delivery_fee"), null, shop)).card.rows[1], "This shop's minimum order is ₹199.");
  // pricing build (0141): with the store's rules (Pricing and margins), the minimum and the small cart fee apart.
  const priced = { ...data, feeRules: async () => ({ section: "ten_min", min_order: 9900, small_cart_fee: 2000, small_cart_below: 14900, delivery_fee: 3000, free_delivery_from: 34900, bag_fee: 500, van_min_order: null, van_slots: [], self_delivery: false }) };
  assert.deepEqual((await I.resolve("en", read("delivery_fee"), null, priced)).card.rows, [
    "Delivery fee ₹30; free on orders above ₹349.", "Minimum order ₹99.", "Below ₹149, a small cart fee of ₹20 is added.", "Add ₹164 more for free delivery.",
  ]);
  assert.equal((await I.resolve("en", read("store_hours"), null, shop)).card.rows[2], "The shop confirms stock within 20 minutes.");
  assert.equal((await I.resolve("en", read("shop_catalogue"), null, shop)).card.rows[0], "Here is what Sri Lakshmi Traders sells.");
});

test("the conversation: a card that changes something waits for yes / no; yes applies, no records a rejection", async () => {
  const { data } = fakeData();
  let step = A.received(A.startConversation("hi"), read("apply_coupon", [], { coupon_code: "WELCOME50" }), "rec-5");
  assert.equal(step.action.kind, "resolve", "answered from RATION's data, not the AI");
  step = A.resolved(step.conv, await I.resolve("hi", step.action.order, step.action.recommendationId, data));
  assert.equal(step.conv.stage, "card");
  assert.equal(step.say, "WELCOME50 आपकी कार्ट पर लगा दूँ? इसके लिए ₹14 का और सामान जोड़ें।");
  assert.deepEqual(A.heard(step.conv, "haan").action, { kind: "accept_card" });
  assert.deepEqual(A.heard(step.conv, "nahi").action, { kind: "reject_card" });
  assert.deepEqual(A.heard(step.conv, "where is my order").action, { kind: "read", text: "where is my order" });
  const no = A.cardRejected(step.conv);
  assert.equal(no.conv.card, null);
  assert.equal(no.say, "ठीक है, कुछ नहीं बदला।");
  const done = A.cardDone(step.conv, "WELCOME50 लग गया। छूट चेकआउट पर दिखेगी।");
  assert.equal(done.conv.stage, "idle");
  // Information is just shown: no yes/no needed.
  const info = A.resolved(A.startConversation("en"), await I.resolve("en", read("wallet_balance"), "r", data));
  assert.equal(info.conv.stage, "idle");
  assert.equal(info.conv.card.kind, "info");
});

test("every language has every answer; English fills nothing in the main sentences", () => {
  const en = answersFor("en");
  const keys = ["canDo", "hello", "unknown", "rejected", "cannotCancel", "noActiveOrder", "cartEmpty", "noOffers", "noRefunds", "saved", "ticketSent", "freeDelivery", "openNow", "closedNow", "noDelivery"];
  for (const { code } of L.ASSISTANT_LANGUAGES) {
    const a = answersFor(code);
    for (const k of Object.keys(en)) assert.ok(a[k] !== undefined, `${code}.${k}`);
    if (code === "en") continue;
    for (const k of keys) assert.notEqual(a[k], en[k], `${code}.${k} is still English`);
    for (const k of ["how_to_pay", "cash_on_delivery", "returns", "delivery_time", "contact", "assistant"]) assert.notEqual(a.help[k], en.help[k], `${code}.help.${k}`);
    for (const s of Object.keys(en.status)) assert.notEqual(a.status[s], en.status[s], `${code}.status.${s}`);
    assert.notEqual(a.wallet("₹1"), en.wallet("₹1"), `${code}.wallet`);
    assert.ok(a.wallet("₹125.50").includes("₹125.50"), `${code}: amounts are filled in, not translated`);
  }
});

test("older servers (no kind): add and search keep working as before", () => {
  const step = A.received(A.startConversation("en"), { intent: "search", search: "cold drinks", lines: [], unclear: [] }, null);
  assert.deepEqual(step.action, { kind: "search", query: "cold drinks" });
  const add = A.received(A.startConversation("en"), { intent: "add", search: null, lines: [DAL], unclear: [] }, null);
  assert.equal(add.conv.stage, "confirming");
});

test("Wallet switch Off (0114): the assistant never mentions the wallet: no balance, no wallet refunds, no paying from it", async () => {
  const off = fakeData({ walletOn: async () => false });
  const bal = await I.resolve("en", read("wallet_balance"), null, off.data);
  assert.equal(bal.card.rows[0], answersFor("en").walletOff);
  assert.ok(!bal.card.links.some((l) => l.to.page === "wallet"));
  assert.ok(!off.calls.some(([n]) => n === "walletBalance"), "the balance is not even read");
  const refunds = await I.resolve("en", read("refund_status"), null, off.data);
  assert.deepEqual(refunds.card.rows.slice(1), ["Request TK-1001: waiting for approval."]);
  assert.ok(!refunds.card.links.some((l) => l.to.page === "wallet"));
  const pay = await I.resolve("en", read("checkout", [], { payment_method: "wallet" }), null, off.data);
  assert.deepEqual(pay.card.choices.map((c) => c.change.pay), ["online", "cod"]);
  assert.equal(pay.card.change.pay, null, "a wallet asked for is not offered");
  const how = await I.resolve("en", read("help", [], { help_topic: "how_to_pay" }), null, off.data);
  assert.ok(!/wallet/i.test(how.card.rows[0]));
  // On (or a screen that does not say): as before.
  const on = await I.resolve("en", read("checkout"), null, fakeData({ walletOn: async () => true }).data);
  assert.deepEqual(on.card.choices.map((c) => c.change.pay), ["online", "cod", "ration_wallet"]);
});
