// rv-ops review (5 Dec 2026): "Needs you today" > support tickets past their first-reply time opens the support
// inbox's overdue view; the view must look in every status the count looks in (core.needs_you_today counts every
// ticket not resolved or closed with no reply yet, so a ticket sent for approval before anyone replied too).
// Run: node --test scripts/rv-ops.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

process.removeAllListeners("warning");
const T = await import("../apps/admin/src/lib/support-times.ts");
const root = new URL("../", import.meta.url);
const read = (p) => readFileSync(new URL(p, root), "utf8");

test("the overdue view looks in every status the Needs you today count looks in", () => {
  const all = read("packages/api/src/support.ts").match(/export type TicketStatus = ([^;]+);/)[1].match(/"([a-z_]+)"/g).map((s) => s.slice(1, -1));
  const sql = read("supabase/migrations/0178_needs_you_today.sql");
  const at = sql.indexOf("'tickets_overdue'");
  const block = sql.slice(sql.lastIndexOf("from public.support_tickets t", at), at);
  assert.match(block, /t\.status not in \('resolved', 'closed'\) and t\.first_response_at is null and t\.first_response_due < v_now/);
  assert.deepEqual([...T.OVERDUE_STATUSES].sort(), all.filter((s) => s !== "resolved" && s !== "closed").sort());
  const page = read("apps/admin/src/app/support/page.tsx");
  assert.match(page, /overdue \? \[\.\.\.OVERDUE_STATUSES\]/, "the inbox asks for those statuses in the overdue view");
});

test("past the first-reply time: no reply, not resolved, due time passed", () => {
  const now = Date.parse("2026-12-05T10:00:00Z");
  const t = { status: "waiting_approval", first_response_at: null, first_response_due: "2026-12-05T09:00:00Z" };
  assert.equal(T.pastFirstReply(t, now), true);
  assert.equal(T.pastFirstReply({ ...t, first_response_at: "2026-12-05T09:30:00Z" }, now), false);
  assert.equal(T.pastFirstReply({ ...t, status: "resolved" }, now), false);
  assert.equal(T.pastFirstReply({ ...t, first_response_due: "2026-12-05T11:00:00Z" }, now), false);
});
