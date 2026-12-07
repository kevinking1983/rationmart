// rideroffer build (0197, next-level review point 219): the rider's offer shows how far the trip goes and what it
// pays. The lines are packages/api/src/riderOffer.ts (run as it is); the offer screen is checked by reading.
// Run: node --test scripts/rideroffer.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

process.removeAllListeners("warning");
const O = await import("../packages/api/src/riderOffer.ts");
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const money = (paise) => `₹${paise / 100}`;

const base = { order_id: "o1", order_number: "R-1", status: "ready", channel: "ten_min", offered_at: "", expires_at: "", seconds_left: 60, store: "RC01", store_kind: "dark", items: 3, cash_to_collect: 0 };

test("an offer without a tip: the area and km, drop + km pay", () => {
  const o = { ...base, km: 2.4, drop_pay: 2500, km_pay: 2160, pay: 4660, tip: 0, area: "Kukatpally" };
  assert.equal(O.offerDropLine(o), "To Kukatpally · 2.4 km");
  assert.equal(O.offerPayLine(o, money), "You earn ₹46.6 (₹25 + ₹21.6 for 2.4 km)");
  assert.equal(O.offerTipLine(o, money), null);
});

test("an offer with a tip, a short trip at the minimum", () => {
  const o = { ...base, km: 0.6, drop_pay: 2500, km_pay: 540, pay: 3500, tip: 2000, area: "Madhapur" };
  assert.equal(O.offerPayLine(o, money), "You earn ₹35 (the minimum)");
  assert.equal(O.offerTipLine(o, money), "+ ₹20 tip, all yours");
  assert.equal(O.offerDropLine({ ...o, km: 3 }), "To Madhapur · 3.0 km");
});

test("no area, no tab (a shop's own rider) and an older server", () => {
  assert.equal(O.offerDropLine({ ...base, km: 1.2, area: null, pay: null }), "1.2 km to the drop");
  assert.equal(O.offerPayLine({ ...base, km: 1.2, pay: null, drop_pay: null, km_pay: null }, money), null);
  // An older server sends none of the new keys: the card stays as it was.
  assert.equal(O.offerDropLine(base), null);
  assert.equal(O.offerPayLine(base, money), null);
  assert.equal(O.offerTipLine(base, money), null);
});

test("the offer screen shows the lines from memory only and never the address, name or phone", () => {
  const screen = read("apps/rider/src/components/OfferAlert.tsx");
  for (const fn of ["offerDropLine", "offerPayLine", "offerTipLine"]) assert.match(screen, new RegExp(`${fn}\\(offer`));
  // Only these fields of the offer are read on the screen; nothing is saved from it.
  const used = new Set([...screen.matchAll(/\boffer\.([a-z_]+)/g)].map((m) => m[1]));
  assert.deepEqual([...used].filter((f) => !["order_id", "seconds_left", "store", "order_number", "items", "cash_to_collect"].includes(f)), []);
  assert.doesNotMatch(screen, /AsyncStorage|SecureStore|setItem|persist/);
  const type = read("packages/api/src/riderApp.ts");
  const offer = type.slice(type.indexOf("export interface RiderOffer"), type.indexOf("}", type.indexOf("export interface RiderOffer")));
  const fields = [...offer.matchAll(/^\s+([a-z_]+)\??:/gm)].map((m) => m[1]);
  assert.ok(fields.includes("area") && fields.includes("pay") && fields.includes("tip") && fields.includes("km"), fields.join());
  assert.deepEqual(fields.filter((f) => /address|line|recipient|name|phone|landmark|pincode|lat|lng/.test(f)), []);
});
