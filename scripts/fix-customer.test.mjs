// The customer build's fixes (5 Dec 2026; the database side is supabase/tests/fix-customer.sql):
// R44 the cart says when the store's stock cut a line; R41 the invite link carries the code; b2 apps the
// clean-up when the server ends a login, and the website's cached data on every way out; r1 the help
// questions follow the real rules, the legal "Delivery fees" text follows the fee model, the unused app
// files are gone, the website answers "Where should it go?", product cards use the "Few left" setting,
// and the microphone text names the wake word Mira. Run: node --test scripts/fix-customer.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import { register } from "node:module";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

register(
  "data:text/javascript," +
    encodeURIComponent(
      `export async function resolve(s, c, n) { try { return await n(s, c); } catch (e) { if (s.startsWith(".") && !/\\.[cm]?[jt]s$/.test(s)) return n(s + ".ts", c); throw e; } }`,
    ),
);
process.removeAllListeners("warning");
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
const E = await import("../packages/api/src/explore.ts");
const P = await import("../packages/api/src/profile.ts");
const S = await import("../packages/api/src/helpFaq.ts");
const C = await import("../packages/api/src/catalog.ts");
const F = await import("../packages/api/src/forOthers.ts");
const PS = await import("../packages/shared/src/phoneSafe.ts");
const L = await import("../packages/shared/src/legal.ts");

const product = (id, available, extra = {}) => ({ id, name: `Item ${id}`, price: 100, mrp: 120, available, listed: true, orderable: true, ...extra });
const line = (productId, quantity, extra = {}) => ({ productId, name: `Item ${productId}`, price: 100, mrp: 120, quantity, available: 50, issue: null, ...extra });

test("R44: a line the store's stock cuts down says so, until the customer changes it or the stock is back", () => {
  const { lines, changed } = E.linesAt({ a: line("a", 5), b: line("b", 2) }, [product("a", 3), product("b", 10)]);
  assert.equal(changed, true);
  assert.equal(lines.a.quantity, 3);
  assert.equal(lines.a.cutFrom, 5);
  assert.equal(E.cartLineCutText(lines.a), "The store has 3 of these now, so your cart has 3 (you added 5).");
  assert.equal(lines.b.cutFrom ?? null, null);
  assert.equal(E.cartLineCutText(lines.b), null);
  // Cut again later: what was first asked for is kept.
  const again = E.linesAt(lines, [product("a", 1), product("b", 10)]).lines;
  assert.equal(E.cartLineCutText(again.a), "The store has 1 of this now, so your cart has 1 (you added 5).");
  // The same stock: nothing changes (no endless refresh).
  assert.equal(E.linesAt(again, [product("a", 1), product("b", 10)]).changed, false);
  // Stock back to what was asked for: the note goes (the customer can add them back).
  const back = E.linesAt(again, [product("a", 9), product("b", 10)]).lines;
  assert.equal(back.a.cutFrom, null);
  assert.equal(E.cartLineCutText(back.a), null);
  // Out of stock: the out-of-stock mark, not this note.
  const out = E.linesAt({ a: line("a", 5) }, [product("a", 0)]).lines;
  assert.equal(E.cartLineCutText(out.a), null);
  // The carts end the note when the customer changes the quantity.
  for (const f of ["apps/mobile/src/stores/cart.ts", "apps/web/src/stores/cart.ts"]) {
    const src = read(f);
    assert.match(src, /quantity: line\.quantity - 1, cutFrom: null/, f);
    assert.match(src, /cutFrom: quantity !== line\.quantity \? null : line\.cutFrom/, f);
  }
  assert.match(read("apps/mobile/src/components/checkout/CartLineRow.tsx"), /cartLineCutText\(line\)/);
  assert.match(read("apps/web/src/components/checkout/CartPieces.tsx"), /cartLineCutText\(l\)/);
  assert.match(read("apps/web/src/components/cart/CartDrawer.tsx"), /cartLineCutText\(l\)/);
});

test("R41: the invite link carries the code, and the website's Refer page fills it in", () => {
  assert.equal(P.referralLink("https://rationmart.in/", "AB12CD34"), "https://rationmart.in/account/refer?code=AB12CD34");
  assert.equal(P.referralCodeFromLink(" ab12-cd34 "), "AB12CD34");
  assert.equal(P.referralCodeFromLink(null), "");
  assert.equal(P.referralCodeFromLink("<script>"), "SCRIPT");
  assert.match(read("apps/web/src/app/account/refer/page.tsx"), /referralLink\(env\.siteUrl, profile\.referral_code\)/);
  assert.match(read("apps/web/src/app/account/refer/page.tsx"), /useState\(linkCode\)/);
  assert.match(read("apps/mobile/src/app/(tabs)/account.tsx"), /referralLink\(SITE_URL, code\)/);
});

test("b2 apps: the server ending a login cleans up like Log out; the website drops its cached data on every way out", () => {
  assert.equal(PS.endedByServer("SIGNED_OUT", true, false), true);
  assert.equal(PS.endedByServer("SIGNED_OUT", true, true), false, "the app's own signOut() cleans up itself");
  assert.equal(PS.endedByServer("SIGNED_OUT", false, false), false, "nobody was logged in");
  assert.equal(PS.endedByServer("TOKEN_REFRESHED", true, false), false);
  for (const f of ["apps/mobile/src/stores/auth.ts", "apps/web/src/stores/auth.ts"]) {
    const src = read(f);
    assert.match(src, /endedByServer\(event, !!get\(\)\.session, signingOut\)/, f);
    assert.match(src, /signingOut = true;/, f);
  }
  assert.match(read("apps/web/src/components/providers.tsx"), /prev\.status === "signed_in" && s\.status === "signed_out"\) client\.clear\(\)/);
});

test("r1: the help questions follow the real report windows and the cancel exception", () => {
  const faq = S.helpFaq({ complaint_window_hours: 48, fresh_complaint_window_hours: 24 });
  const item = faq.find((f) => f.q === "An item is missing or damaged").a;
  assert.match(item, /within 24 hours of delivery for fresh items .* and 48 hours for everything else/);
  const cancel = faq.find((f) => f.q === "Can I cancel an order?").a;
  assert.match(cancel, /has not accepted your order in time, the order page offers Cancel, with a full refund/);
  assert.doesNotMatch(cancel, /^No\./);
  assert.match(S.helpFaq({ complaint_window_hours: 36, fresh_complaint_window_hours: 36 })[1].a, /within 36 hours of delivery\./);
  assert.match(S.helpFaq(null)[1].a, /24 hours .* 48 hours/);
  assert.doesNotMatch(read("apps/mobile/src/app/account/support.tsx"), /within 24 hours of delivery|const FAQ/);
});

test("r1: the legal Delivery fees text follows the fee model and is marked for the lawyer", async () => {
  const { COMPANY } = await import("../packages/shared/src/company.ts");
  const fees = L.legalPage("shipping", COMPANY).sections.find((s) => s.heading === "Delivery fees");
  assert.ok(fees.review);
  const text = fees.body.join(" ");
  assert.match(text, /new draft for review by our lawyer/);
  assert.doesNotMatch(text, /small-order fee below the store's minimum/);
  assert.match(text, /an order below it cannot be placed/i);
  assert.match(text, /Carry bags/);
  assert.match(text, /van already passes near your address/);
});

test("r1: the unused app files are gone and nothing imports them", () => {
  for (const f of ["components/catalog/SimilarItems.tsx", "components/catalog/BrowseControls.tsx", "components/catalog/PhotoCarousel.tsx",
    "components/catalog/SectionHeader.tsx", "components/home/TodayForYou.tsx", "components/home/MorningCard.tsx", "lib/humanCheck.ts"]) {
    assert.equal(fs.existsSync(path.join(root, "apps/mobile/src", f)), false, f);
  }
});

test("r1: the website answers \"Where should it go?\" itself", () => {
  const page = read("apps/web/src/app/where/[token]/page.tsx");
  assert.match(page, /<WhereAnswer token=\{token\} \/>/);
  assert.doesNotMatch(page, /OpenInApp/);
  const form = read("apps/web/src/components/forOthers/WhereAnswer.tsx");
  assert.match(form, /forOthersApi\.locationRequest\.answer\(token/);
  assert.match(form, /useRequireLogin\(/);
  assert.doesNotMatch(F.locationRequestMessage("https://rationmart.in/where/x", "Ravi"), /opens in the RationMart app/);
});

test("r1: product cards say \"N left\" by the Console's Few left number, as the size cards (the words stay: #180)", () => {
  assert.equal(C.cardStockLine(4, 5), "4 left");
  assert.equal(C.cardStockLine(5, 5), "5 left");
  assert.equal(C.cardStockLine(6, 5), "In stock");
  assert.equal(C.cardStockLine(8, 10), "8 left");
  assert.equal(C.cardStockLine(3, 2), "In stock");
  assert.equal(C.cardStockLine(5, null), "5 left", "5 while the setting loads");
  for (const f of ["apps/mobile/src/components/catalog/ProductCard.tsx", "apps/web/src/components/catalog/ProductCard.tsx"]) {
    const src = read(f);
    assert.doesNotMatch(src, /FEW_LEFT = 5/, f);
    assert.match(src, /cardStockLine\(p\.available, fewLeftAt\)/, f);
  }
});

test("r1: the Android microphone text names the wake word Mira (needs the next store build)", () => {
  const cfg = read("apps/mobile/app.config.js");
  assert.doesNotMatch(cfg, /Hey RationMart|Hey RATION/);
  assert.match(cfg, /say \\"Mira\\" if you switched it on/);
});
