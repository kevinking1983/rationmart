// The website build (0095): "Get the app" (device, when the popup is due, where it never opens, the
// link rule) and what customers are told while a shop is paused (packages/api).
// Run: node --test scripts/web.test.mjs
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
const A = await import("../packages/api/src/appDownload.ts");
const S = await import("../packages/api/src/stores.ts");

test("the visitor's device: Android, iPhone or iPad, or a computer", () => {
  assert.equal(A.visitorDevice("Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36"), "android");
  assert.equal(A.visitorDevice("Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Version/18.1 Mobile/15E148 Safari/604.1"), "ios");
  assert.equal(A.visitorDevice("Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15"), "ios");
  // iPadOS asks for the desktop site and says Macintosh; its touch screen gives it away.
  assert.equal(A.visitorDevice("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.1 Safari/605.1.15", 5), "ios");
  assert.equal(A.visitorDevice("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.1 Safari/605.1.15", 0), "computer");
  assert.equal(A.visitorDevice("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36"), "computer");
});

test("the popup: once, then again after 7 days; never on checkout, payment, login or download pages", () => {
  const now = Date.UTC(2026, 10, 24, 12);
  assert.equal(A.appPopupDue(null, now), true);
  assert.equal(A.appPopupDue("not a number", now), true);
  assert.equal(A.appPopupDue(String(now - 60_000), now), false);
  assert.equal(A.appPopupDue(String(now - 6 * 86_400_000), now), false);
  assert.equal(A.appPopupDue(String(now - 7 * 86_400_000), now), true);
  assert.equal(A.appPopupDue(String(now + 86_400_000), now), true, "a time in the future (clock changed) does not hide it for ever");
  for (const p of ["/checkout", "/pay/cashfree", "/payment/return", "/login", "/human-check", "/download", "/account/dues"]) assert.equal(A.appPopupBlocked(p), true, p);
  for (const p of ["/", "/category/atta", "/product/toor-dal", "/account", "/paying-guest"]) assert.equal(A.appPopupBlocked(p), false, p);
});

test("the download link is https with no spaces (as the database)", () => {
  assert.equal(A.isAppDownloadLink("https://test.rationmart.in/download/ration.apk"), true);
  assert.equal(A.isAppDownloadLink("https://rationmart.in:8443/download/ration.apk?v=2"), true);
  assert.equal(A.isAppDownloadLink("http://rationmart.in/download/ration.apk"), false);
  assert.equal(A.isAppDownloadLink("https://rationmart.in/a b.apk"), false);
  assert.equal(A.isAppDownloadLink("javascript:alert(1)"), false);
  assert.equal(A.describeAppDownloadError(new Error("BAD_LINK")), "The link must start with https:// and have no spaces.");
  assert.equal(A.describeAppDownloadError({ message: "LINK_NEEDED" }), "Add the download link before switching it on.");
});

test("a paused shop says when it is back (India time)", () => {
  // 24 Nov 2026, 2:10 pm in India.
  const now = new Date("2026-11-24T08:40:00Z");
  assert.equal(S.reopenLabel("2026-11-24T10:00:00Z", now), "Paused · back at 3:30 pm");
  assert.equal(S.reopenLabel("2026-11-25T03:30:00Z", now), "Closed for today · opens tomorrow 9:00 am");
  assert.equal(S.reopenLabel("2026-11-26T03:30:00Z", now), "Closed · opens Thu 26 Nov, 9:00 am");
  // Just after midnight in India is already tomorrow, though it is still the 24th in UTC.
  assert.equal(S.reopenLabel("2026-11-24T18:45:00Z", now), "Closed for today · opens tomorrow 12:15 am");
  assert.equal(S.closedNotice({ open_state: "closed_now", reopens_at: "2026-11-24T10:00:00Z" }, now), "Paused · back at 3:30 pm");
  assert.equal(S.closedNotice({ open_state: "closed_now", reopens_at: null }, now), "Closed for now", "closed by RATION or by hand: no time is known");
  assert.equal(S.closedNotice({ open_state: "closed_hours", opens_next: "07:00:00" }, now), "Closed, opens at 7 am");
  assert.equal(S.closedHint({ open_state: "closed_now", reopens_at: "2026-11-24T10:00:00Z" }), "You can look around and fill your cart; ordering opens then.");
  assert.equal(S.closedHint({ open_state: "closed_now" }), "You can look around and fill your cart; ordering opens when the store opens again.");
});
