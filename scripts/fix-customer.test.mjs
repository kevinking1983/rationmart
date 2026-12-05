// The customer build's fixes (5 Dec 2026; the database side is supabase/tests/fix-customer.sql):
// R44 the cart says when the store's stock cut a line; R41 the invite link carries the code; b2 apps the
// clean-up when the server ends a login, and the website's cached data on every way out; r1 the help
// questions follow the real rules, the legal "Delivery fees" text follows the fee model, the unused app
// files are gone, the website answers "Where should it go?", product cards use the "Few left" setting,
// and the microphone text names the wake word Mira. Run: node --test scripts/fix-customer.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire, register } from "node:module";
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
// rvcust: the login service as the apps and the website have it (supabase-js), to test the order of its events.
const { GoTrueClient } = createRequire(path.join(root, "package.json"))("@supabase/auth-js");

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
    // rvcust (review finding 1): through cleanUpWhenServerEnds, set up when the file loads (tested below).
    assert.match(src, /cleanUpWhenServerEnds\(supabase\.auth, \{/, f);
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

// ---------------------------------------------------------------------------------------------------
// Fixer "rvcust" (5 Dec 2026): the review of the customer build, findings 1, 3 and 4 (finding 2 is in
// supabase/tests/fix-review-customer.sql).
// ---------------------------------------------------------------------------------------------------

/** A supabase-js login client with a saved login whose access key ran out; the server refuses its refresh key (revoked). */
const refusedAtStart = ({ saved = true } = {}) => {
  const KEY = "sb-test-auth-token";
  const stored = new Map(saved ? [[KEY, JSON.stringify({ access_token: "a", refresh_token: "r", token_type: "bearer", expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) - 60, user: { id: "u1", aud: "authenticated" } })]] : []);
  const storage = { getItem: async (k) => stored.get(k) ?? null, setItem: async (k, v) => void stored.set(k, v), removeItem: async (k) => void stored.delete(k) };
  const fetch = async () => {
    await new Promise((r) => setTimeout(r, 20));
    return new Response(JSON.stringify({ code: 400, error_code: "refresh_token_not_found", msg: "Invalid Refresh Token" }), { status: 400, headers: { "content-type": "application/json" } });
  };
  return { client: new GoTrueClient({ url: "http://auth.test/auth/v1", storageKey: KEY, storage, autoRefreshToken: true, persistSession: true, detectSessionInUrl: false, fetch }), stored, KEY };
};

/** The auth stores' state and clean-up as they are wired (the app's and the website's stores/auth.ts). */
const storeModel = () => {
  const s = { state: { session: null, status: "loading" }, signingOut: false, cleanUps: [] };
  return { s, wiring: { state: () => s.state, signingOut: () => s.signingOut, cleanUp: () => s.cleanUps.push({ ...s.state }) } };
};

test("rvcust finding 1: a saved login the server refuses at start-up is cleaned up, though the store is still loading", async (t) => {
  t.mock.method(console, "warn", () => undefined);
  t.mock.method(console, "error", () => undefined);
  // supabase-js's order: its one "signed out" comes before getSession() answers (the store still loading,
  // no session): the old rule (a session in the store) missed it; still loading now counts.
  const { client, stored, KEY } = refusedAtStart();
  const { s, wiring } = storeModel();
  const seen = [];
  PS.cleanUpWhenServerEnds(client, wiring);
  client.onAuthStateChange((event) => seen.push(`${event}:${PS.endedByServer(event, !!s.state.session, false)}`));
  const { data } = await client.getSession();
  s.state = { session: data.session, status: data.session ? "signed_in" : "signed_out" };
  assert.deepEqual(seen.slice(0, 1), ["SIGNED_OUT:false"], "the old rule did not clean up");
  assert.equal(stored.has(KEY), false, "supabase-js removed the saved login");
  assert.equal(s.cleanUps.length, 1, "cleaned up once");
  assert.equal(s.cleanUps[0].status, "loading");
  client.stopAutoRefresh();
});

test("rvcust finding 1: a listener added after start-up never hears that \"signed out\": the clean-up listens from the store file's load", async (t) => {
  t.mock.method(console, "warn", () => undefined);
  t.mock.method(console, "error", () => undefined);
  const { client } = refusedAtStart();
  await client.initialize();
  const late = [];
  client.onAuthStateChange((event) => late.push(event));
  await client.getSession();
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(late, ["INITIAL_SESSION"], "initialise() can run too late to hear it");
  client.stopAutoRefresh();
  // So both stores set it up at the file's top level, not inside initialise().
  for (const f of ["apps/mobile/src/stores/auth.ts", "apps/web/src/stores/auth.ts"]) {
    const src = read(f);
    const store = src.slice(src.indexOf("export const useAuth"), src.indexOf("\n}));") + 5);
    const after = src.slice(src.indexOf("\n}));") + 5);
    assert.doesNotMatch(store, /endedByServer|cleanUpWhenServerEnds/, `${f}: not inside the store`);
    assert.doesNotMatch(store.slice(store.indexOf("initialise:"), store.indexOf("refreshProfile:")), /clearAccountFrom/, `${f}: not inside initialise()`);
    assert.match(after, /cleanUpWhenServerEnds\(supabase\.auth, \{\n\s+state: \(\) => useAuth\.getState\(\),\n\s+signingOut: \(\) => signingOut,/, f);
    assert.match(after, /useAuth\.setState\(\{ session: null, profile: null, status: "signed_out" \}\)/, f);
  }
  assert.match(read("apps/web/src/stores/auth.ts"), /if \(typeof window !== "undefined"\) \{\n\s+cleanUpWhenServerEnds/, "the website: in the browser only");
});

test("rvcust finding 1: no clean-up for a visitor, for the person's own Log out, or for other events", async (t) => {
  t.mock.method(console, "warn", () => undefined);
  t.mock.method(console, "error", () => undefined);
  // A visitor (no saved login): supabase-js says no "signed out" at all.
  const visitor = refusedAtStart({ saved: false });
  const v = storeModel();
  PS.cleanUpWhenServerEnds(visitor.client, v.wiring);
  await visitor.client.getSession();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(v.s.cleanUps.length, 0);
  visitor.client.stopAutoRefresh();
  // The rule itself.
  assert.equal(PS.hadLogin({ session: null, status: "loading" }), true);
  assert.equal(PS.hadLogin({ session: { user: {} }, status: "signed_in" }), true);
  assert.equal(PS.hadLogin({ session: null, status: "signed_out" }), false);
  const calls = [];
  const fake = { onAuthStateChange: (cb) => calls.push(cb) };
  const m = storeModel();
  PS.cleanUpWhenServerEnds(fake, m.wiring);
  m.s.state = { session: { user: {} }, status: "signed_in" };
  m.s.signingOut = true;
  calls[0]("SIGNED_OUT");
  m.s.signingOut = false;
  calls[0]("TOKEN_REFRESHED");
  assert.equal(m.s.cleanUps.length, 0, "Log out cleans up itself; a refresh is no sign-out");
  calls[0]("SIGNED_OUT");
  assert.equal(m.s.cleanUps.length, 1, "the server ending a login later still cleans up");
});

test("rvcust finding 3: the cut note never names fewer than the store has", () => {
  const cut = E.linesAt({ a: line("a", 5) }, [product("a", 3)]).lines;
  assert.equal(E.cartLineCutText(cut.a), "The store has 3 of these now, so your cart has 3 (you added 5).");
  // The store has 4 now (still fewer than asked for): the cart's 3 is no longer the store's limit, so
  // the note goes (it said "The store has 3"); the quantity is not raised by itself.
  const more = E.linesAt(cut, [product("a", 4)]);
  assert.equal(more.changed, true);
  assert.equal(more.lines.a.quantity, 3);
  assert.equal(more.lines.a.cutFrom, null);
  assert.equal(E.cartLineCutText(more.lines.a), null);
  // A line saved with a stale note says nothing untrue either.
  assert.equal(E.cartLineCutText({ quantity: 3, available: 4, cutFrom: 5 }), null);
  // Cut again below the cart: the note is back, from what the cart held.
  const less = E.linesAt(more.lines, [product("a", 2)]).lines;
  assert.equal(E.cartLineCutText(less.a), "The store has 2 of these now, so your cart has 2 (you added 3).");
});

test("rvcust finding 4: the website's changed answer keeps the area, city, state and pincode", () => {
  const form = read("apps/web/src/components/forOthers/WhereAnswer.tsx");
  // Named when the form opens (as the app), only while the pin is still the earlier one...
  assert.match(form, /void maps\.reverseGeocode\(earlier\)\.then\(/);
  assert.match(form, /cur && unnamed\(cur\) && cur\.lat === earlier\.lat && cur\.lng === earlier\.lng \? \{ \.\.\.named, \.\.\.earlier \} : cur/);
  // ...and at the latest when it is sent (the lookup had not answered), as the app does.
  assert.match(form, /const named = unnamed\(place\) \? await maps\.reverseGeocode\(place\)\.catch\(\(\) => place\) : place;/);
  for (const k of ["city", "state", "pincode"]) assert.match(form, new RegExp(`${k}: named\\.${k} \\|\\| null`));
  assert.match(form, /area: named\.line1 \|\| null/);
  assert.match(read("apps/mobile/src/app/where/[token].tsx"), /void maps\.reverseGeocode\(earlier\)\.then\(setPlace\)/, "the app does the same");
});
