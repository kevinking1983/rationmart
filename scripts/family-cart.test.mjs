// The family cart (packages/api/src/familyCart.ts, app and website; 0122, checked in
// supabase/tests/familycart.sql): the invite link, the words on the screen and the cart quantities.
// Run: node --test scripts/family-cart.test.mjs
import assert from "node:assert/strict";
import { register } from "node:module";
import { test } from "node:test";

register(
  "data:text/javascript," +
    encodeURIComponent(
      `export async function resolve(s, c, n) { try { return await n(s, c); } catch (e) { if (s.startsWith(".") && !/\\.[cm]?[jt]s$/.test(s)) { try { return await n(s + ".ts", c); } catch { return n(s + "/index.ts", c); } } throw e; } }`,
    ),
);
process.removeAllListeners("warning");
const F = await import("../packages/api/src/familyCart.ts");

const TOKEN = "Ab3_-x9QzLmN0pRsTuVwXy";

test("the invite link and its code", () => {
  const link = F.familyInviteLink("https://rationmart.in/", TOKEN);
  assert.equal(link, `https://rationmart.in/family/join?code=${TOKEN}`);
  assert.equal(F.familyInviteToken(link), TOKEN);
  assert.equal(F.familyInviteToken(`Join us: ${link} see you`), TOKEN);
  assert.equal(F.familyInviteToken(`  ${TOKEN} `), TOKEN);
  assert.equal(F.familyInviteToken("https://rationmart.in/family/join?code=short"), null);
  assert.equal(F.familyInviteToken("hello"), null);
  assert.match(F.familyInviteMessage("Lakshmi", link), /^Lakshmi has started a family cart on RationMart\. .*Lakshmi will check and order: https:/);
});

const member = (first_name, role, me = false) => ({ member_id: first_name, first_name, role, joined_at: "2026-11-28T10:00:00Z", me });

test("who approves", () => {
  assert.equal(F.familyPeopleLine([member("Lakshmi", "payer", true), member("Ravi", "member"), member("Sai", "member")]), "3 people · you approve");
  assert.equal(F.familyPeopleLine([member("Lakshmi", "payer"), member("Ravi", "member", true)]), "2 people · Lakshmi approves");
  assert.equal(F.familyPeopleLine([member("Lakshmi", "payer", true)]), "1 person · you approve");
});

test("who added a line, with the note", () => {
  assert.equal(F.familyLineByline({ added_by: "Ravi", mine: false, note: "for Amma" }), "Added by Ravi · “for Amma”");
  assert.equal(F.familyLineByline({ added_by: "Sai", mine: true, note: null }), "Added by you");
});

const state = (me, extra) => ({
  household: { id: "h", me: { member_id: "m", role: me, can_order: me === "payer", joined_at: "x" }, members: [], lines: [], ordering: null, last_order: null, invites: null, ...extra },
  limits: { max_members: 8, max_lines: 60 },
});

test("the line above the list: ordering, ordered, cancelled, nothing", () => {
  const ordering = { ordering: { by: "Lakshmi", since: "x", lines: [] } };
  assert.equal(F.familyCartBanner(state("member", ordering)), "Lakshmi is ordering these");
  assert.equal(F.familyCartBanner(state("payer", ordering)), "These are in your cart. Order them when you're ready.");
  const last = (o) => ({ last_order: { by: "Lakshmi", at: "x", lines_ordered: 3, lines_returned: 0, cancelled: false, ...o } });
  assert.equal(F.familyCartBanner(state("member", last())), "Ordered by Lakshmi");
  assert.equal(F.familyCartBanner(state("payer", last())), "Ordered by you");
  assert.equal(F.familyCartBanner(state("member", last({ lines_returned: 1 }))), "Ordered by Lakshmi. Items left out are back on the list.");
  assert.equal(F.familyCartBanner(state("member", last({ cancelled: true }))), "Lakshmi's order was cancelled");
  assert.equal(F.familyCartBanner(state("member", {})), null);
  assert.equal(F.familyCartBanner({ household: null, limits: { max_members: 8, max_lines: 60 } }), null);
});

test("the family's sizes added to the cart, at most 50 each", () => {
  assert.deepEqual(F.familyCartQuantities({ milk: 2, soap: 1 }, [{ product_id: "milk", quantity: 3 }, { product_id: "dal", quantity: 1 }, { product_id: "soap", quantity: 50 }]), { milk: 5, soap: 50, dal: 1 });
  assert.deepEqual(F.familyCartQuantities({}, []), {});
});

test("errors in plain words", () => {
  assert.equal(F.describeFamilyCartError({ message: "PAYER_ONLY" }), "Only the person who checks and pays can do this.");
  assert.equal(F.describeFamilyCartError(new Error("INVITE_EXPIRED")), "This invite link has expired. Ask for a new one.");
  assert.match(F.describeFamilyCartError("boom"), /Something went wrong/);
});
