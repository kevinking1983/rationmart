// messages build (0186, review point 150): Account > Messages in the app and on the website (where a tap opens, the
// pages joined, the time words, the kind's label), the Console's words for "didn't reach the phone", and that the
// screens read from the server only (no saved copy on the phone) and are reached from Account.
// The database side is in supabase/tests/messages.sql; notify-order's in supabase/functions/notify-order/inbox_test.ts.
// Run: node --test scripts/messages.test.mjs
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
const M = await import("../packages/api/src/messages.ts");
const root = new URL("../", import.meta.url);
const read = (p) => readFileSync(new URL(p, root), "utf8");

const id = "0b0e9a4e-6c1d-4f7e-9d7b-0d8c5c4a1e22";

test("a tap opens the order, the product, the standing orders, Home for We're now open, or what a reminder names", () => {
  const order = { kind: "order", opens: { kind: "order", order_id: id, order_number: "RT100001" } };
  assert.deepEqual(M.messageRoute(order, "app"), { pathname: "/order/[id]", params: { id } });
  assert.deepEqual(M.messageRoute(order, "web"), { pathname: `/account/orders/${id}`, params: {} });
  // A standing order's bill opens its order; the 7 pm message opens Standing orders.
  assert.deepEqual(M.messageRoute({ kind: "standing", opens: { kind: "order", order_id: id } }, "app").params, { id });
  assert.deepEqual(M.messageRoute({ kind: "standing", opens: { kind: "home" } }, "web"), { pathname: "/account/standing", params: {} });
  assert.deepEqual(M.messageRoute({ kind: "product", opens: { kind: "product", product_id: id, slug: "toor-dal-1kg" } }, "app"), { pathname: "/product/toor-dal-1kg", params: {} });
  assert.deepEqual(M.messageRoute({ kind: "open", opens: { kind: "home" } }, "app"), { pathname: "/", params: {} });
  // A reminder: as its notification does (no `n`: the tap was noted already).
  assert.deepEqual(M.messageRoute({ kind: "reminder", opens: { kind: "search", q: "rice", ready: [id] } }, "app"), { pathname: "/search", params: { q: "rice", ready: id } });
  assert.deepEqual(M.messageRoute({ kind: "admin", opens: { kind: "monthly" } }, "web"), { pathname: "/monthly", params: {} });
  assert.deepEqual(M.messageRoute({ kind: "admin", opens: { kind: "home" } }, "web"), { pathname: "/", params: {} });
  // A later build's message with nothing to open: the message is all there is.
  assert.equal(M.messageRoute({ kind: "something_new", opens: { kind: "home" } }, "app"), null);
  // statement build (0193): "Your <month> statement is ready" opens Account > Statements.
  assert.deepEqual(M.messageRoute({ kind: "statement", opens: { kind: "home" } }, "app"), { pathname: "/account/statements", params: {} });
  assert.deepEqual(M.messageRoute({ kind: "statement", opens: { kind: "home" } }, "web"), { pathname: "/account/statements", params: {} });
  assert.equal(M.messageRoute({ kind: "order", opens: {} }, "app"), null);
});

test("the label above a message's title: each kind, reminders and admin messages as news, any other as a message", () => {
  assert.deepEqual(["order", "standing", "product", "open", "reminder", "admin", "statement", "something_new"].map(M.messageKindLabel),
    ["order", "standing", "product", "open", "news", "news", "statement", "message"]);
  const en = read("packages/shared/src/words/en.ts");
  for (const k of ["Order", "Open", "News", "Message", "Statement"]) assert.match(en, new RegExp(`"account\\.messageKind${k}":`), k);
});

test("pages join into one list (each message once); the next page starts after the last one shown", () => {
  const a = { id: "a", at: "2026-12-06T10:00:00Z" };
  const b = { id: "b", at: "2026-12-06T09:00:00Z" };
  const c = { id: "c", at: "2026-12-05T09:00:00Z" };
  const p1 = { messages: [a, b], more: true, unread: 1, keep_days: 90 };
  const p2 = { messages: [b, c], more: false, unread: 1, keep_days: 90 };
  assert.deepEqual(M.joinMessagePages([p1, p2]).map((m) => m.id), ["a", "b", "c"]);
  assert.deepEqual(M.joinMessagePages(undefined), []);
  assert.equal(M.nextMessagesBefore(p1), b.at);
  assert.equal(M.nextMessagesBefore(p2), null);
  assert.equal(M.nextMessagesBefore({ messages: [], more: true }), null);
});

test("when, in India time: the clock today, Yesterday, else the date", () => {
  const now = new Date("2026-12-06T12:00:00Z"); // 5:30 pm in India
  assert.equal(M.messageWhen("2026-12-06T05:12:00Z", now), "10:42 am");
  assert.equal(M.messageWhen("2026-12-05T10:00:00Z", now), "Yesterday");
  assert.equal(M.messageWhen("2026-12-01T10:00:00Z", now), "1 Dec");
  assert.equal(M.messageWhen("2025-11-30T10:00:00Z", now), "30 Nov 2025");
  assert.equal(M.messageWhen("not a date", now), "");
});

test("the Console's words: why a message didn't reach the phone, each kind's name", () => {
  assert.equal(M.notReachedWhy({ status: "failed", error: "DeviceNotRegistered", sms: "failed" }), "the app was removed from the phone; SMS failed");
  assert.equal(M.notReachedWhy({ status: "dropped", error: "not delivered in time", sms: null }), "push never confirmed; no SMS");
  assert.equal(M.notReachedWhy({ status: "failed", error: "no phone", sms: "failed" }), "no app on a phone; SMS failed");
  assert.equal(M.messageKindName("order"), "Order updates");
  assert.equal(M.messageKindName("two_day_window"), "Two day window");
  assert.equal(M.describeMessagesError({ message: "BAD_DAYS" }), "Choose between 30 and 365 days.");
});

test("the screens read from the server (memory only), are reached from Account, and a push tap marks its message read", () => {
  for (const f of ["apps/mobile/src/app/account/messages.tsx", "apps/web/src/app/account/messages/page.tsx"]) {
    const src = read(f);
    assert.match(src, /useInfiniteQuery/, f);
    assert.doesNotMatch(src, /AsyncStorage|SecureStore|localStorage|persist\(/, `${f} keeps nothing on the device`);
    assert.match(src, /messageRoute\(m, "(app|web)"\)/, f);
  }
  assert.match(read("apps/mobile/src/app/(tabs)/account.tsx"), /router\.push\("\/account\/messages"\)/);
  assert.match(read("apps/web/src/app/account/page.tsx"), /href="\/account\/messages"/);
  assert.match(read("apps/mobile/src/app/account/_layout.tsx"), /<Stack\.Screen name="messages" \/>/);
  assert.match(read("apps/mobile/src/lib/push.ts"), /if \(data\.message_id\) void messagesApi\.open\(data\.message_id\)/);
  // The Console: the tab Needs you today opens, and the Settings card the setting's changes show on.
  assert.match(read("apps/admin/src/app/notifications/page.tsx"), /view === "not_reached"/);
  assert.match(read("apps/admin/src/components/account-messages.tsx"), /<SettingChanges setting="account_messages" \/>/);
});
