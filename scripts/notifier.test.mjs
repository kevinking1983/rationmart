// notify build (0143): where a reminder's tap opens in the app and on the website, the "Ready for
// you" ids, the topics' "when it applies" words and the softened dish line (packages/api/src/notifier.ts).
// Run: node --test scripts/notifier.test.mjs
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
const N = await import("../packages/api/src/notifier.ts");

const id = "0b0e9a4e-6c1d-4f7e-9d7b-0d8c5c4a1e22";
const id2 = "1b0e9a4e-6c1d-4f7e-9d7b-0d8c5c4a1e22";

test("a product message opens Search with its word and the customer's usual items, in the app and on the website", () => {
  const d = { kind: "notifier", send_id: id, open: "search", q: "rice", ready: `${id},${id2},bad` };
  assert.equal(N.isNotifierData(d), true);
  assert.equal(N.isNotifierData({ order_id: id }), false);
  assert.deepEqual(N.notifierRoute(d, "app"), { pathname: "/search", params: { q: "rice", ready: `${id},${id2}`, n: id } });
  assert.equal(N.notifierHref(N.notifierRoute(d, "web")), `/search?q=rice&ready=${encodeURIComponent(`${id},${id2}`)}&n=${id}`);
  assert.deepEqual(N.readyIds(`${id}, nope ,${id2}`), [id, id2]);
  assert.equal(N.readyIds(Array.from({ length: 12 }, () => id).join(",")).length, 8);
  assert.deepEqual(N.readyIds(undefined), []);
});

test("the month opens the monthly list; a festival, a dish, a category and an admin's home their pages", () => {
  assert.deepEqual(N.notifierRoute({ open: "monthly", send_id: id }, "app"), { pathname: "/monthly", params: { n: id } });
  assert.deepEqual(N.notifierRoute({ open: "festival", festival_id: id2 }, "app"), { pathname: "/festival", params: { id: id2 } });
  assert.deepEqual(N.notifierRoute({ open: "festival", festival_id: id2 }, "web"), { pathname: "/festival", params: { f: id2 } });
  assert.deepEqual(N.notifierRoute({ open: "dish", dish_id: id2 }, "web"), { pathname: "/cook", params: { dish: id2 } });
  assert.deepEqual(N.notifierRoute({ open: "category", slug: "dairy-bread-eggs" }, "app"), { pathname: "/category/dairy-bread-eggs", params: {} });
  assert.deepEqual(N.notifierRoute({ open: "home" }, "app"), { pathname: "/", params: {} });
  // A search without a word opens Home rather than an empty search.
  assert.deepEqual(N.notifierRoute({ open: "search" }, "app"), { pathname: "/", params: {} });
});

test("the topics say when they apply in words, from the rules", () => {
  const s = { morning_from: "07:00:00", morning_to: "10:00:00", weekend_from_dow: 5, weekend_from: "17:00:00", weekend_to_dow: 0, weekend_to: "12:00:00", month_days: 3, festival_days: 10 };
  assert.equal(N.topicWhen({ occasion: "morning" }, s), "7 am to 10 am, store open");
  assert.equal(N.topicWhen({ occasion: "weekend" }, s), "Friday 5 pm to Sunday 12 pm");
  assert.equal(N.topicWhen({ occasion: "month" }, s), "The first 3 days of the month, for everyone");
  assert.equal(N.topicWhen({ occasion: "dates", date_from: "12-01", date_to: "02-15", time_from: null, time_to: null }, s), "1 Dec to 15 Feb every year");
  assert.equal(N.clockText("17:30:00"), "5:30 pm");
});

test("the dish line talks about the food, never the customer's buying (design guide section 8)", () => {
  assert.equal(N.dishCardLine({ short_line: "A light breakfast with green moong", items_to_add: 2 }), "A light breakfast with green moong");
  assert.equal(N.dishCardLine({ short_line: null, items_to_add: 2 }), "Two items and it is ready");
  assert.equal(N.dishCardLine({ short_line: " ", items_to_add: 1 }), "One item and it is ready");
  for (const w of ["usually", "often buy", "your"]) assert.equal(N.dishCardLine({ short_line: null, items_to_add: 3 }).toLowerCase().includes(w), false);
});
