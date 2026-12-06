// leftovers build (docs/TODO.md "Unfinished parts of approved points, and the referral text"): the checks that
// need no database (the database's are in supabase/tests/leftovers.sql).
//   - Referral text (point 16): "₹50 in your RationMart wallet for both of us once your first order is delivered".
//     The amount is the setting's (0161), never written in the words or the screens; no screen, word or Console
//     page says "off your first order" for the referral (the WELCOME50 coupon's own title may: it is a coupon).
//   - Business Home: "See a sample" opens a real PDF that the website serves.
// Run: node --test scripts/leftovers.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");

const walk = (dir, out = []) => {
  for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    if (["node_modules", ".next", ".expo", "dist", "build", "android", "ios"].includes(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(tsx?|mjs|js|md|json)$/.test(e.name)) out.push(p);
  }
  return out;
};

/** The referral lines in the shared words file, by key. */
const referralWords = () => {
  const en = read("packages/shared/src/words/en.ts");
  const keys = ["account.codeTheyGetOff", "account.useMyCodeFor", "account.shopDailyNeedsWith", "account.youAndYourFriend", "account.referralAppliedYouBoth", "account.referralAppliedYouBothGet"];
  return Object.fromEntries(keys.map((k) => {
    const m = en.match(new RegExp(`"${k.replace(".", "\\.")}": "([^"]*)"`));
    assert.ok(m, `${k} is in the words file`);
    return [k, m[1]];
  }));
};

test("referral words: the wallet, once the first order is delivered, the amount from the setting", () => {
  for (const [k, v] of Object.entries(referralWords())) {
    assert.match(v, /in your RationMart wallet/, `${k} says the reward goes to the wallet`);
    assert.match(v, /once (your|their) first order is delivered/, `${k} says when`);
    assert.match(v, /\{(reward|value)\}/, `${k} takes the amount from the setting`);
    assert.doesNotMatch(v, /₹\s*\d/, `${k} writes no amount`);
    assert.doesNotMatch(v, /off (your|their) first order/i, `${k} is not a discount`);
  }
  assert.match(referralWords()["account.useMyCodeFor"], /for both of us once your first order is delivered/);
});

test("no app, website, Console or shared screen says the referral is 'off your first order'", () => {
  const files = ["apps", "packages", "supabase/functions", "docs/screen-inventory"].flatMap((d) => (fs.existsSync(path.join(ROOT, d)) ? walk(d) : []));
  const hits = files.filter((f) => /off (your|their|the) first order/i.test(read(f)));
  assert.deepEqual(hits, [], "the referral text says the wallet, not a discount");
});

test("the referral screens take the amount from the setting, never a written ₹50", () => {
  for (const f of ["apps/mobile/src/app/(tabs)/account.tsx", "apps/web/src/app/account/refer/page.tsx", "apps/admin/src/components/wallet-switch.tsx"]) {
    const code = read(f).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
    assert.doesNotMatch(code, /₹\s*50\b/, `${f} writes no ₹50`);
    assert.match(code, /account\.(codeTheyGetOff|shopDailyNeedsWith|useMyCodeFor|youAndYourFriend)/, `${f} uses the shared referral words`);
  }
});

test("'See a sample' opens a real PDF the website serves", () => {
  const pdf = fs.readFileSync(path.join(ROOT, "apps/web/public/sample-tax-invoice.pdf"));
  assert.equal(pdf.subarray(0, 5).toString("latin1"), "%PDF-", "a PDF");
  assert.ok(pdf.length > 2000, "with a page in it");
  assert.match(read("packages/api/src/b2bHome.ts"), /SAMPLE_INVOICE_PATH = "\/sample-tax-invoice\.pdf"/);
  assert.match(read("apps/mobile/src/components/home/b2b/Parts.tsx"), /SAMPLE_INVOICE_PATH/, "the app opens it");
});
