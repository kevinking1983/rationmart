// The website's login sends people on only to a path on the website (?next=, no open redirect).
// Run: node --test scripts/next-path.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";

process.removeAllListeners("warning");
const { safeNextPath } = await import("../apps/web/src/lib/next-path.ts");

test("paths on the website are kept, with their query and anchor", () => {
  for (const p of ["/", "/checkout", "/account/orders", "/help/new?order=5f0c", "/help/abc#reply", "/list?x=%2F%2Fevil.com"]) assert.equal(safeNextPath(p), p);
});

test("anything that could leave the website goes home", () => {
  for (const p of [
    null, undefined, "", "https://evil.com", "http://evil.com/checkout", "//evil.com", "///evil.com", "/\\evil.com", "\\\\evil.com",
    "/\t/evil.com", "javascript:alert(1)", "evil.com", " /checkout", "/check\\out", "/\u0000", `/${"a".repeat(2100)}`,
  ]) assert.equal(safeNextPath(p), "/", String(p));
  assert.equal(safeNextPath("/\t/evil.com"), "/");
});

test("back to the login page goes home instead", () => {
  assert.equal(safeNextPath("/login"), "/");
  assert.equal(safeNextPath("/login?next=/checkout"), "/");
  assert.equal(safeNextPath("/loginhelp"), "/loginhelp");
});
