// Review rv-notify: the Console's CSV files never hand a spreadsheet a formula typed by someone else
// (the waitlist without a login takes a name and an area from anyone). apps/admin/src/lib/csv.ts.
// Run: node --test scripts/rv-notify.test.mjs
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
const C = await import("../apps/admin/src/lib/csv.ts");
const W = await import("../packages/api/src/waitlistOpen.ts");

test("a text cell that starts like a formula is written as plain text", () => {
  const out = C.toCsv([["name", "area"], ['=HYPERLINK("http://x.test","Click")', "@SUM(A1)"], ["+cmd", "-2+3"]]);
  assert.equal(out, `name,area\r\n"'=HYPERLINK(""http://x.test"",""Click"")",'@SUM(A1)\r\n'+cmd,'-2+3\r\n`);
});

test("numbers and ordinary words are unchanged", () => {
  assert.equal(C.toCsv([[-120, "-120.50", "+5", "-", "Kondapur", "Asha"]]), "-120,-120.50,+5,-,Kondapur,Asha\r\n");
});

test("what this file wrote reads back as it was", () => {
  const rows = [["=1+1", "@x", "-y", "plain", "-3"]];
  assert.deepEqual(C.parseCsv(C.toCsv(rows)), rows);
});

test("the waitlist download: a visitor's name cannot become a formula", () => {
  const rows = W.openWaitlistCsv([{ id: "1", name: "=cmd|' /C calc'!A0", phone: "919876543210", area: "Kondapur", pincode: null, lat: null, lng: null,
    source: "web", created_at: "2026-12-03T10:00:00Z", open_message: null, open_queued_at: null, open_sent_at: null }]);
  const line = C.toCsv(rows).split("\r\n")[1];
  assert.ok(line.startsWith("'=cmd"), line);
  assert.ok(line.includes("'+91 9876543210"), line);
});
