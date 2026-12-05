// standing build (0173, point 130): the board of standing orders seen ahead (packages/api/src/standingBoard.ts):
// the filters by shop, day and state, the coming days by date, and the estimate words.
// Run: node --test scripts/standing-board.test.mjs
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
const S = await import("../packages/api/src/standingBoard.ts");

const order = (o) => ({ store_id: "shop-a", store_name: "Shop A", business_name: "Annapurna", business_type: "tiffin", frequency: "weekly", days: [1, 4], month_day: null,
  window_from: "07:00", window_to: "08:00", payment: "cod", starts_on: "2026-12-01", paused_until: null, status: "active", stopped_at: null, created_at: "2026-12-01T00:00:00Z",
  state: "running", next_date: "2026-12-07", next_amount: 250000, items: 3, ...o });
const day = (o) => ({ store_id: "shop-a", store_name: "Shop A", business_name: "Annapurna", window_from: "07:00", window_to: "08:00", payment: "cod", state: "comes", items: 3,
  amount: 250000, estimate: true, quoted_amount: null, order_id: null, order_number: null, order_status: null, problem: null, ...o });

const board = {
  standing: [order({ id: "s1" }), order({ id: "s2", store_id: "shop-b", store_name: "Shop B", days: [2], state: "paused" }), order({ id: "s3", frequency: "monthly", days: [], month_day: 5, state: "off" })],
  days: [
    day({ date: "2026-12-07", standing_order_id: "s1", state: "billed", amount: 262000, estimate: false, quoted_amount: 250000 }),
    day({ date: "2026-12-07", standing_order_id: "s3", state: "skipped", amount: null }),
    day({ date: "2026-12-08", standing_order_id: "s2", store_id: "shop-b" }),
    day({ date: "2026-12-10", standing_order_id: "s1", state: "sent", amount: 251000 }),
  ],
};

test("the filters: by shop, by day of the week (a monthly one any day), by state", () => {
  assert.deepEqual(S.filterStandingBoard(board, { store: "shop-b" }).standing.map((s) => s.id), ["s2"]);
  assert.deepEqual(S.filterStandingBoard(board, { store: "shop-b" }).days.map((d) => d.date), ["2026-12-08"]);
  const thu = S.filterStandingBoard(board, { weekday: 4 });
  assert.deepEqual(thu.standing.map((s) => s.id), ["s1", "s3"]);
  assert.deepEqual(thu.days.map((d) => d.date), ["2026-12-10"]);
  assert.deepEqual(S.filterStandingBoard(board, { state: "off" }).standing.map((s) => s.id), ["s3"]);
  assert.equal(S.filterStandingBoard(board, {}).days.length, 4);
});

test("the coming days by date: what comes, what is skipped, the amount (an estimate unless all billed)", () => {
  const g = S.groupStandingDays(board.days);
  assert.deepEqual(g.map((x) => x.date), ["2026-12-07", "2026-12-08", "2026-12-10"]);
  assert.deepEqual([g[0].coming, g[0].skipped, g[0].amount, g[0].estimate], [1, 1, 262000, false]);
  assert.deepEqual([g[2].coming, g[2].amount, g[2].estimate], [1, 251000, true]);
});

// rv-money2: a day whose order was cancelled, or that could not be made, brings nothing: it was counted in the
// day's orders and amount, and so in the page's "Coming in 7 days" and "Next 7 days (estimate)".
test("cancelled and not-made days are not counted as coming", () => {
  const g = S.groupStandingDays([
    day({ date: "2026-12-07", standing_order_id: "s1", state: "sent", amount: 251000, order_id: "o1", order_status: "cancelled" }),
    day({ date: "2026-12-07", standing_order_id: "s2", state: "billed", amount: 262000, estimate: false, order_id: "o2", order_status: "refunded" }),
    day({ date: "2026-12-07", standing_order_id: "s3", state: "problem", amount: 240000, problem: "OUT_OF_STOCK" }),
    day({ date: "2026-12-07", standing_order_id: "s4", state: "sent", amount: 230000, order_id: "o4", order_status: "placed" }),
  ]);
  assert.deepEqual([g[0].coming, g[0].skipped, g[0].amount, g[0].estimate], [1, 3, 230000, true]);
  assert.equal(S.standingDayCancelled({ order_status: "cancelled" }), true);
  assert.equal(S.standingDayCancelled({ order_status: "delivered" }), false);
});

test("the words: estimates labelled, the bill as a bill, the pattern in short", () => {
  assert.equal(S.boardAmountWords(250000, true), "About ₹2,500 (estimate)");
  assert.equal(S.boardAmountWords(262000, false), "₹2,620 (bill)");
  assert.equal(S.boardAmountWords(null, true), "");
  assert.match(S.STANDING_BOARD_ESTIMATE_NOTE, /estimates at today's prices/);
  assert.equal(S.boardPatternShort({ frequency: "weekly", days: [4, 1], month_day: null }), "Mon, Thu");
  assert.equal(S.boardPatternShort({ frequency: "fortnightly", days: [2], month_day: null }), "Every 2 weeks: Tue");
  assert.equal(S.boardPatternShort({ frequency: "monthly", days: [], month_day: 22 }), "Monthly: 22nd");
  assert.equal(S.STANDING_DAY_LABEL.off, "Not coming: standing orders are off");
  assert.match(S.describeStandingBoardError(new Error("FORBIDDEN")), /Only admins/);
});

test("the calls: the board for a shop or all, the switch", async () => {
  const calls = [];
  const client = { rpc: async (fn, args) => { calls.push([fn, args]); return { data: { ok: true }, error: null }; } };
  const api = S.createStandingBoardApi(client);
  await api.board("shop-a");
  await api.board(null, 14);
  await api.setOn(false);
  await api.settings();
  assert.deepEqual(calls, [
    ["standing_orders_board", { p_store_id: "shop-a", p_days: 56 }],
    ["standing_orders_board", { p_store_id: null, p_days: 14 }],
    ["admin_set_standing_on", { p_on: false }],
    ["admin_standing_settings", {}],
  ]);
  const failing = S.createStandingBoardApi({ rpc: async () => ({ data: null, error: { message: "FORBIDDEN" } }) });
  await assert.rejects(failing.board(null), /FORBIDDEN/);
});
