// recall build (0195, next-level review points 221 and 216): Console > Stock > Recall (a recall in one step, customers
// told) and Settings > Small refunds in minutes (kept Off). The database side is in supabase/tests/recall.sql; the
// SMS with the message and the refund speed sent to each gateway in supabase/functions (notify-order/inbox_test.ts,
// _shared/refundSpeed.test.ts).
// Run: node --test scripts/recall.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";
import { test } from "node:test";

register(
  "data:text/javascript," +
    encodeURIComponent(
      `export async function resolve(s, c, n) { try { return await n(s, c); } catch (e) { if (s.startsWith(".") && !/\\.[cm]?[jt]s$/.test(s)) return n(s + ".ts", c); throw e; } }`,
    ),
);
process.removeAllListeners("warning");
const R = await import("../packages/api/src/recall.ts");
const M = await import("../packages/api/src/messages.ts");
const root = new URL("../", import.meta.url);
const read = (p) => readFileSync(new URL(p, root), "utf8");

const PAGE = "apps/admin/src/app/stock/recall/page.tsx";
const CARD = "apps/admin/src/components/instant-refunds.tsx";

test("the recall's stock: in sale, held, on the way and mixed into a store's stock without a batch", () => {
  const v = {
    batches: [
      { status: "active", quantity_left: 4, held: 0 },
      { status: "blocked", quantity_left: 0, held: 6 },
      { status: "blocked", quantity_left: 0, held: 2 },
    ],
    on_the_way: [{ units: 3 }],
    mixed: [{ units: 5 }, { units: 1 }],
  };
  assert.deepEqual(R.recallStock(v), { inSale: 4, held: 8, onTheWay: 3, mixed: 6 });
  assert.deepEqual(R.recallStock({ batches: [], on_the_way: [], mixed: [] }), { inSale: 0, held: 0, onTheWay: 0, mixed: 0 });
});

test("what was done, in words; every refusal in plain words", () => {
  const e = (kind, details) => R.recallEventWords({ kind, at: "x", by: "A", details });
  assert.equal(e("blocked", { units: 14, batches: 3, stores: 2 }), "Blocked everywhere: 14 unit(s) in 3 batch(es) at 2 store(s)");
  assert.equal(e("blocked_rest", { units: 4, batches: 1 }), "Blocked what arrived since: 4 unit(s) in 1 batch(es)");
  assert.equal(e("sent", { orders: 3 }), "Customers told: 3 order(s)");
  assert.equal(e("tickets", { opened: 2, existing: 1 }), "Help requests: 2 opened, 1 already open");
  for (const code of ["REASON_REQUIRED", "BAD_PICK", "NOTHING_FOUND", "NOTHING_TO_BLOCK", "NOTHING_TO_SEND", "NOTHING_TO_OPEN", "NOT_FOUND", "FORBIDDEN"]) {
    assert.notEqual(R.describeRecallError({ message: code }), "Something went wrong. Try again.", code);
  }
  // NOTHING_FOUND is not read as NOT_FOUND.
  assert.match(R.describeRecallError({ message: "NOTHING_FOUND" }), /No stock/);
  assert.match(R.describeInstantRefundsError({ message: "BAD_SETTINGS" }), /₹5,000/);
});

test("a recall's message is labelled a safety notice in Account > Messages; the Console names the kind", () => {
  assert.equal(M.messageKindLabel("recall"), "safety");
  assert.equal(M.messageKindName("recall"), "Recall safety notices");
  assert.match(read("packages/shared/src/words/en.ts"), /"account\.messageKindSafety": "Safety notice"/);
  for (const f of ["apps/mobile/src/app/account/messages.tsx", "apps/web/src/app/account/messages/page.tsx"]) {
    assert.match(read(f), /case "safety": return word\("account\.messageKindSafety"\)/, f);
  }
});

test("Stock > Recall: in the menu, reached from Batches, the admin's own steps (no AI), phones shown only here", () => {
  const page = read(PAGE);
  assert.match(read("apps/admin/src/components/shell.tsx"), /\["\/stock\/recall", "Recall"\]/);
  assert.match(read("apps/admin/src/app/stock/batches/page.tsx"), /href="\/stock\/recall"/);
  assert.match(page, /isAdmin\(/, "admins only");
  assert.doesNotMatch(page, /AiBadge|createAiApi|ai-assist/, "no AI on the recall page");
  for (const step of ["api.block(", "api.blockRest(", "api.send(", "api.tickets("]) assert.ok(page.includes(step), step);
  // Each step that changes stock, tells customers or opens requests asks first.
  assert.ok((page.match(/ask\.confirm\(/g) ?? []).length >= 4);
  // The message and the SMS never carry the phone (the database builds them from the item and the order only).
  const sql = read("supabase/migrations/0195_recall_instant_refunds.sql");
  const message = sql.slice(sql.indexOf("create or replace function core.recall_message"), sql.indexOf("create or replace function public.admin_recall("));
  assert.doesNotMatch(message, /phone/);
});

test("Settings > Small refunds in minutes: in Prices and money, logged, Off by default, in the ready features", () => {
  const settings = read("apps/admin/src/app/settings/page.tsx");
  assert.match(settings, /\{ id: "instant-refunds", title: "Small refunds in minutes", el: <InstantRefundsCard \/> \}/);
  assert.match(read(CARD), /<SettingChanges setting="instant_refunds" \/>/);
  assert.match(read("apps/admin/src/lib/settings-log.ts"), /instant_refunds: "Small refunds in minutes/);
  const sql = read("supabase/migrations/0195_recall_instant_refunds.sql");
  assert.match(sql, /is_on boolean not null default false/);
  assert.match(sql, /\('instant_refund_settings', 'is_on', true, 'Small refunds in minutes'/);
  // Reports > Margin shows the fees as a cost line, defined.
  const margin = read("apps/admin/src/app/reports/margin/page.tsx");
  assert.match(margin, /"Instant refund fees"/);
  assert.match(margin, /"instant_refund_fees"\]/);
});
