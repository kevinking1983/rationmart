// Business orders (packages/api/src/b2bOrders.ts, b2border build, 0151): the business form's checks,
// days and times in India time, the delivery windows inside the receiving hours, standing order
// words, and the business waitlist. Run: node --test scripts/b2b-orders.test.mjs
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
const B = await import("../packages/api/src/b2bOrders.ts");
const A = await import("../packages/api/src/b2b.ts");
const W = await import("../packages/api/src/waitlistOpen.ts");

const form = () => ({ ...B.emptyBusinessDetails(), business_name: "Annapurna Tiffins", gstin: "29ABCDE1234F1ZW", business_type: "tiffin", billing_state: "29" });

test("nine types of business, the tiffin centre, mess or canteen as one", () => {
  assert.equal(B.BUSINESS_TYPES.length, 9);
  assert.equal(B.businessTypeLabel("tiffin"), "Tiffin centre, mess or canteen");
  assert.equal(B.businessTypeLabel("nope"), "");
});

test("the business form: the type is a must, the state matches the GSTIN, receiving hours, the billing address", () => {
  assert.equal(B.businessDetailsProblem(form()), null);
  assert.equal(B.businessDetailsProblem({ ...form(), business_type: null }), "Choose your type of business.");
  assert.equal(B.businessDetailsProblem({ ...form(), billing_state: "36" }), "This GSTIN is from Karnataka (29). Choose Karnataka as the state, or check the GSTIN.");
  assert.equal(B.businessDetailsProblem({ ...form(), receiving_days: [] }), "Add at least one day and time to receive deliveries.");
  assert.match(B.businessDetailsProblem({ ...form(), billing_same: false }), /billing address/);
  assert.match(B.businessDetailsProblem({ ...form(), gstin: "29ABCDE1234F1Z5" }), /does not look right/);
  assert.equal(B.describeBusinessDetailsError(new Error("STATE_GSTIN_MISMATCH:36")), "This GSTIN is from Telangana (36). Choose Telangana as the state, or check the GSTIN.");
  assert.equal(B.GST_STATES.find((s) => s.code === "36").name, "Telangana");
});

test("Business opens only with a GSTIN that passes and the type of business", () => {
  assert.equal(A.b2bAccessFor(false, null), "login");
  assert.equal(A.b2bAccessFor(true, { business_name: "X", gstin: "29ABCDE1234F1ZW" }), "business");
  assert.equal(A.b2bAccessFor(true, { business_name: "X", gstin: "29ABCDE1234F1ZW", business_type: "kirana" }), "ok");
  assert.equal(B.businessDetailsComplete({ gstin: "29ABCDE1234F1ZW", business_type: "kirana" }), true);
});

test("days and times in the business's words", () => {
  assert.equal(B.daysWords([1, 2, 3, 4, 5, 6]), "Mon to Sat");
  assert.equal(B.daysWords([4, 1]), "Mon, Thu");
  assert.equal(B.daysWords([1, 2, 3, 4, 5, 6, 7]), "Every day");
  assert.equal(B.windowWords("06:30", "08:00"), "6:30 to 8 am");
  assert.equal(B.windowWords("11:00", "13:00"), "11 am to 1 pm");
  assert.equal(B.receivingWords([1, 2, 3, 4, 5, 6], [{ from: "06:00", to: "09:30" }]), "6 to 9:30 am, Mon to Sat");
  assert.equal(B.receivingWords([], [{ from: "06:00", to: "09:30" }]), "");
});

test("India time whatever the phone's zone", () => {
  // 0:30 am India time on Monday 7 Dec 2026 is still Sunday in UTC.
  assert.equal(B.istDate("2026-12-06T19:00:00Z"), "2026-12-07");
  assert.equal(B.dateWords("2026-12-07"), "Monday, 7 Dec");
  const now = new Date("2026-12-06T10:00:00Z"); // Sunday 3:30 pm in India
  assert.equal(B.deliveryTimeWords({ start: "2026-12-07T01:00:00Z", end: "2026-12-07T02:30:00Z" }, now), "Tomorrow, 6:30 to 8 am");
  assert.equal(B.orderWindowWords({ deliver_from: "2026-12-10T01:00:00Z", deliver_to: "2026-12-10T02:30:00Z" }), "Thursday, 10 Dec, 6:30 to 8 am");
  assert.equal(B.orderWindowWords({}), null);
});

test("delivery windows inside the receiving hours: pieces of an hour, the short rest joins the last", () => {
  assert.deepEqual(B.windowChoices([{ from: "06:00", to: "09:30" }]), [
    { from: "06:00", to: "07:00" }, { from: "07:00", to: "08:00" }, { from: "08:00", to: "09:30" }, { from: "06:00", to: "09:30" },
  ]);
  assert.deepEqual(B.windowChoices([{ from: "06:00", to: "06:45" }]), [{ from: "06:00", to: "06:45" }]);
});

test("standing order words and dates", () => {
  assert.equal(B.standingPatternWords({ frequency: "weekly", days: [4, 1], month_day: null }), "Every Monday and Thursday");
  assert.equal(B.standingPatternWords({ frequency: "fortnightly", days: [1], month_day: null }), "Every 2 weeks on Monday");
  assert.equal(B.standingPatternWords({ frequency: "monthly", days: [], month_day: 22 }), "Monthly on the 22nd");
  assert.deepEqual(B.standingNextDates({ frequency: "weekly", days: [1, 4], month_day: null }, "2026-12-04", 3), ["2026-12-07", "2026-12-10", "2026-12-14"]);
  assert.deepEqual(B.standingNextDates({ frequency: "monthly", days: [], month_day: 5 }, "2026-12-04", 2), ["2026-12-05", "2027-01-05"]);
  assert.deepEqual(B.standingListDays({ frequency: "weekly", days: [4, 1], same_list: false }), [1, 4]);
  assert.deepEqual(B.standingListDays({ frequency: "weekly", days: [4, 1], same_list: true }), [0]);
  assert.equal(B.listAmount([{ product_id: "a", quantity: 2 }, { product_id: "b", quantity: 1 }], (id) => ({ a: 115000, b: 195000 })[id]), 425000);
  const d = { date: "2026-12-07", closes_at: "2026-12-06T15:30:00Z", state: "comes", items: 3, amount: 1842000, own_list: null, order_id: null, problem: null };
  assert.equal(B.standingDateNote(d, "21:00"), "Change or skip by 9 pm on Sunday.");
  assert.equal(B.standingDateOpen(d, new Date("2026-12-06T15:00:00Z")), true);
  assert.equal(B.standingDateOpen(d, new Date("2026-12-06T15:30:00Z")), false);
  assert.match(B.describeStandingError(new Error("BELOW_MINIMUM:150000")), /at least ₹1,500/);
  assert.equal(B.describeStandingError(new Error("START_TOO_SOON:2026-12-07")), "The first order can be on Monday, 7 Dec or later.");
  assert.equal(B.standingPromise("21:00").includes("change or skip it by 9 pm"), true);
  // standing build (0173): sent days are billed as they leave; amounts before that are estimates.
  assert.equal(B.standingDateNote({ ...d, state: "sent" }, "21:00"), "Sent to the shop. The bill is made when it leaves, at the prices then.");
  assert.equal(B.standingDateNote({ ...d, state: "sent", billed: true }, "21:00"), "Billed as it left the shop.");
  assert.equal(B.standingAmountWords(1842000, false), "About ₹18,420 (estimate)");
  assert.equal(B.standingAmountWords(1860000, true), "₹18,600 (bill)");
  assert.equal(B.describeStandingError(new Error("STANDING_OFF")), "Standing orders are paused for now. You can set one up when they restart.");
  assert.match(B.STANDING_PRICES_NOTE, /estimates at today's prices/);
  const billed = { standing_prepaid: true, standing_billed_at: "2026-12-07T01:30:00Z", payment_method: "cod", status: "picked_up" };
  assert.equal(B.standingBillPayable(billed), true);
  assert.equal(B.standingBillPayable({ ...billed, status: "out_for_delivery" }), true);
  assert.equal(B.standingBillPayable({ ...billed, status: "delivered" }), false);
  assert.equal(B.standingBillPayable({ ...billed, payment_method: "upi" }), false);
  assert.equal(B.standingBillPayable({ ...billed, standing_billed_at: null }), false);
  assert.equal(B.standingBillPayable({ ...billed, standing_prepaid: false }), false);
});

test("the words keep the golden rule: no pressure, no exclamation marks", () => {
  for (const t of [B.B2B_CANCEL_NOTE, B.B2B_BUY_AGAIN_TITLE, B.standingPromise("21:00"), B.STANDING_PRICES_NOTE, B.STANDING_OFF_NOTE, B.STANDING_BILL_PAY_TEXT, B.notHereYetText("Kondapur"), B.businessJoinedText("Kondapur"), W.BUSINESS_OPEN_MESSAGE("Kondapur")]) {
    assert.equal(/!|running low|you usually|we noticed|hurry|last chance/i.test(t), false, t);
  }
});

test("the business waitlist: the tag goes to the function, the download gains the two columns", async () => {
  let body = null;
  const client = { functions: { invoke: async (_n, o) => { body = o.body; return { data: { status: "joined" }, error: null }; } } };
  await W.joinOpenWaitlist(client, { name: "Ravi", phone: "9876543210", area: "Kondapur", consent: true, business: true, business_name: " Annapurna ", business_type: "tiffin" }, { from: "app", device: "device-1234" });
  assert.deepEqual([body.business, body.business_name, body.business_type], [true, "Annapurna", "tiffin"]);
  await W.joinOpenWaitlist(client, { name: "Ravi", phone: "9876543210", area: "Kondapur", consent: true }, { from: "app", device: "device-1234" });
  assert.equal("business" in body, false);
  const rows = W.openWaitlistCsv([{ id: "1", name: "Ravi", phone: "919876543210", area: "Kondapur", pincode: null, lat: null, lng: null, source: "app", created_at: "2026-12-03T10:00:00Z", open_message: null, open_queued_at: null, open_sent_at: null, business: true, business_type: "tiffin" }]);
  assert.deepEqual(rows[0].slice(-2), ["business", "business_type"]);
  assert.deepEqual(rows[1].slice(-2), ["yes", "Tiffin centre, mess or canteen"]);
});
