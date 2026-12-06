// Nothing sensitive on the phone (next-level review point 20) and photos on the phone (point 24),
// decided 3 Dec 2026. Two parts:
//   1. The shared logic (packages/shared/src/phoneSafe.ts): the locked safe that splits a value over
//      several SecureStore entries, the first-launch move of the login key and the delivery pin out of
//      plain storage, and the delivery location cut down to the store and the area.
//   2. The guard: every place the customer app, the delivery app and the website save something is
//      listed below with its level, so nothing from level 1 (phones, OTPs, addresses, orders, bills,
//      wallet, payments, GSTIN, chats, the personal parts of Home, the delivery app's customers) can be
//      saved without this test failing; every personal photo is shown from memory only.
// Adding a saved key or a persisted store: add it to the lists below with what it holds and why it is
// allowed (level 2 or 3). A new expo-image photo: list it as public, or give it cachePolicy="memory".
// Run: node --test scripts/phone-safe.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

process.removeAllListeners("warning");
const S = await import("../packages/shared/src/phoneSafe.ts");

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// ------------------------------------------------------------------------------------------------
// 1. The logic
// ------------------------------------------------------------------------------------------------

/** An in-memory AsyncStorage / SecureStore; `failOn(key)` makes writes to matching keys throw. */
const memoryStore = (entries = {}) => {
  const map = new Map(Object.entries(entries));
  let fail = () => false;
  return {
    map,
    failOn: (fn) => (fail = fn),
    getItem: async (k) => (map.has(k) ? map.get(k) : null),
    setItem: async (k, v) => {
      if (fail(k)) throw new Error(`refused ${k}`);
      assert.equal(typeof v, "string");
      map.set(k, v);
    },
    removeItem: async (k) => void map.delete(k),
  };
};
const utf8 = (s) => Buffer.byteLength(s, "utf8");

test("a value is cut into pieces no larger than a safe entry, never inside a character", () => {
  assert.deepEqual(S.piecesOf("", 10), [""]);
  assert.deepEqual(S.piecesOf("abcdefghij", 4), ["abcd", "efgh", "ij"]);
  const mixed = "नमस्ते ₹500 😀 ".repeat(200);
  const pieces = S.piecesOf(mixed);
  assert.ok(pieces.length > 1);
  assert.equal(pieces.join(""), mixed);
  for (const p of pieces) assert.ok(utf8(p) <= S.SAFE_PIECE_BYTES, `${utf8(p)} bytes`);
  assert.equal(S.safeName("sb-abc-auth-token"), "sb-abc-auth-token");
  assert.equal(S.safeName("a/b:c d"), "a_b_c_d");
});

test("the login key goes into the safe in pieces and comes back whole after a restart", async () => {
  const secure = memoryStore();
  const plain = memoryStore();
  const session = JSON.stringify({ access_token: "x".repeat(1200), refresh_token: "r1", user: { id: "u1", user_metadata: { name: "रवि" }, more: "y".repeat(3000) } });
  const safe = S.lockedSafe(secure, { plain });
  await safe.setItem("sb-ref-auth-token", session);
  assert.equal(await safe.getItem("sb-ref-auth-token"), session);
  assert.match(secure.map.get("sb-ref-auth-token"), /^pieces:a:\d+$/);
  for (const [k, v] of secure.map) if (k !== "sb-ref-auth-token") assert.ok(utf8(v) <= S.SAFE_PIECE_BYTES, k);
  assert.equal(plain.map.size, 0, "nothing in plain storage");

  // A restart: nothing in memory, read from the safe.
  assert.equal(await S.lockedSafe(secure, { plain }).getItem("sb-ref-auth-token"), session);

  // A refreshed key goes into the other set; the old pieces are removed.
  const refreshed = session.replace("r1", "r2").slice(0, 900);
  await safe.setItem("sb-ref-auth-token", refreshed);
  assert.equal(secure.map.get("sb-ref-auth-token"), "pieces:b:1");
  assert.deepEqual([...secure.map.keys()].sort(), ["sb-ref-auth-token", "sb-ref-auth-token.b0"]);
  assert.equal(await S.lockedSafe(secure).getItem("sb-ref-auth-token"), refreshed);

  // Logout: every piece goes.
  await safe.removeItem("sb-ref-auth-token");
  assert.equal(secure.map.size, 0);
  assert.equal(await safe.getItem("sb-ref-auth-token"), null);
});

test("a phone switched off halfway through a write keeps the old login key whole", async () => {
  const secure = memoryStore();
  await S.lockedSafe(secure).setItem("k", "old value");
  secure.failOn((k) => k === "k"); // the pieces are written, the switch to them is not
  const safe = S.lockedSafe(secure);
  await safe.setItem("k", "new value ".repeat(300));
  assert.equal(await S.lockedSafe(secure).getItem("k"), "old value", "a fresh launch reads the old value");
});

test("first launch after the update: the login key moves from plain storage into the safe, nobody is logged out", async () => {
  const session = JSON.stringify({ access_token: "a".repeat(2500), refresh_token: "r" });
  const plain = memoryStore({ "sb-ref-auth-token": session, "ration.cart": "{}" });
  const secure = memoryStore();
  const safe = S.lockedSafe(secure, { plain });
  assert.equal(await safe.getItem("sb-ref-auth-token"), session);
  assert.equal(plain.map.has("sb-ref-auth-token"), false, "the plain copy is deleted");
  assert.equal(plain.map.get("ration.cart"), "{}", "other keys are left alone");
  assert.equal(await S.lockedSafe(secure, { plain }).getItem("sb-ref-auth-token"), session, "the next launch reads the safe");

  // The safe refuses: the person stays logged in and the plain copy stays for the next launch.
  const plain2 = memoryStore({ "sb-ref-auth-token": session });
  const broken = memoryStore();
  broken.failOn(() => true);
  assert.equal(await S.lockedSafe(broken, { plain: plain2 }).getItem("sb-ref-auth-token"), session);
  assert.equal(plain2.map.get("sb-ref-auth-token"), session);
  // ... and a new key is never written to plain storage instead.
  const plain3 = memoryStore();
  const s3 = S.lockedSafe(broken, { plain: plain3 });
  await s3.setItem("sb-ref-auth-token", "new");
  assert.equal(plain3.map.size, 0);
  assert.equal(await s3.getItem("sb-ref-auth-token"), "new", "kept in memory until the app closes");
});

test("two writes at once do not mix their pieces", async () => {
  const secure = memoryStore();
  const safe = S.lockedSafe(secure, { pieceBytes: 5 });
  await Promise.all([safe.setItem("k", "AAAAAAAAAAAAAAAAAAAA"), safe.setItem("k", "BBBBBBBBBBBBBBB"), safe.setItem("k", "CCCCCCCCCC")]);
  assert.equal(await S.lockedSafe(secure).getItem("k"), "CCCCCCCCCC");
  assert.equal(secure.map.size, 3, "the header and the last value's two pieces only");
});

const home = { lat: 12.97161, lng: 77.64087, label: "Home", line1: "Flat 4B, Lotus Apartments, 12th Main, Indiranagar", city: "Bengaluru", state: "Karnataka", pincode: "560038", addressId: "a1", addressLabel: "home" };
const mapPoint = { lat: 17.4935, lng: 78.3992, area: "Kukatpally, Hyderabad", label: "Kukatpally, Hyderabad", line1: "Plot 22, Road 3, KPHB Colony, Kukatpally", city: "Hyderabad", state: "Telangana", pincode: "500072" };
const forRavi = { lat: 17.44, lng: 78.35, label: "For Ravi", line1: "House 9, Gachibowli", city: "Hyderabad", state: "Telangana", pincode: "500032" };
const named = { lat: 17.44, lng: 78.35, label: "Ravi", line1: "House 9, Gachibowli", city: "Hyderabad", state: "Telangana", pincode: "500032" };
const family = { ...home, label: "Amma & Nanna", addressLabel: "other", addressId: "f1" };

test("the delivery location keeps only the area: never the house, street or a name", () => {
  assert.deepEqual(S.placeOf(home), { area: "Home", city: "Bengaluru", state: "Karnataka", pincode: "560038", addressId: "a1", addressLabel: "home" });
  assert.equal(S.placeOf(mapPoint).area, "Kukatpally, Hyderabad");
  assert.equal(S.placeOf(forRavi).area, "Hyderabad");
  assert.equal(S.placeOf(named).area, "Hyderabad", "a label made from a name never stays");
  assert.equal(S.placeOf(family).area, "Bengaluru");
  assert.equal(S.placeOf({ ...home, addressLabel: "other", label: home.line1 }).area, "Bengaluru", "an 'other' address is labelled with its street: not kept");
  assert.equal(S.placeOf(null), null);
  for (const loc of [home, mapPoint, forRavi, named, family]) {
    const kept = JSON.stringify(S.placeOf(loc));
    assert.ok(!kept.includes(loc.line1), kept);
    assert.ok(!/Ravi|Amma|Flat|Plot|House|lat|lng/.test(kept), kept);
  }
  assert.deepEqual(S.pinOf(home), { lat: 12.97161, lng: 77.64087 });
  assert.equal(S.pinOf({ lat: NaN, lng: 1 }), null);

  // Back at launch: the area and the pin; a saved address's line comes back from the server.
  const back = S.locationOf(S.placeOf(mapPoint), S.pinOf(mapPoint));
  assert.deepEqual(back, { lat: 17.4935, lng: 78.3992, label: "Kukatpally, Hyderabad", line1: "", city: "Hyderabad", state: "Telangana", pincode: "500072", area: "Kukatpally, Hyderabad" });
  assert.deepEqual(S.placeOf(back), S.placeOf(mapPoint), "saving it again keeps the same area");
  assert.equal(S.locationOf(S.placeOf(home), S.pinOf(home)).addressId, "a1");
  assert.equal(S.locationOf(S.placeOf(home), null), null);
});

test("the store's state at launch: the location from area and pin, a new visitor's start without the pin", () => {
  const current = { location: null, section: "ten_min", stores: {}, store: null, status: "idle", error: null };
  const store = { id: "s1", name: "RATION Central" };
  const merged = S.mergeStoredPlace({ place: S.placeOf(home), pin: S.pinOf(home), section: "two_day", stores: { two_day: store }, store, status: "ready" }, current);
  assert.equal(merged.location.addressId, "a1");
  assert.equal(merged.location.lat, home.lat);
  assert.deepEqual([merged.section, merged.store, merged.status, merged.error], ["two_day", store, "ready", null]);
  assert.equal("place" in merged || "pin" in merged, false);
  const noPin = S.mergeStoredPlace({ place: S.placeOf(home), pin: null, section: "ten_min", stores: { ten_min: store }, store, status: "ready" }, current);
  assert.deepEqual([noPin.location, noPin.store, noPin.status, noPin.stores], [null, null, "idle", {}]);
});

const oldSaved = JSON.stringify({ state: { location: home, section: "ten_min", stores: {}, store: null, status: "ready", openingSoon: null }, version: 0 });

test("first launch after the update: the old saved location is cut down and its pin moves into the safe", async () => {
  const plain = memoryStore({ "ration.location": oldSaved });
  const secure = memoryStore();
  const safe = S.lockedSafe(secure, { plain });
  const storage = S.pinInSafe(plain, safe);
  const read = JSON.parse(await storage.getItem("ration.location"));
  assert.deepEqual(read.state.pin, { lat: home.lat, lng: home.lng });
  assert.equal(read.state.place.addressId, "a1");
  const left = plain.map.get("ration.location");
  assert.ok(!left.includes("Lotus") && !left.includes("12.97") && !left.includes('"pin"') && !left.includes('"location"'), left);
  assert.deepEqual(JSON.parse(await S.lockedSafe(secure).getItem(S.PIN_KEY)), { lat: home.lat, lng: home.lng });

  // A later save: the pin to the safe, the rest to plain storage.
  await storage.setItem("ration.location", JSON.stringify({ state: { place: S.placeOf(mapPoint), pin: S.pinOf(mapPoint), section: "ten_min" }, version: 0 }));
  assert.ok(!plain.map.get("ration.location").includes("17.49"));
  assert.deepEqual(JSON.parse(await S.lockedSafe(secure).getItem(S.PIN_KEY)), { lat: mapPoint.lat, lng: mapPoint.lng });
  // A restart reads both.
  const again = JSON.parse(await S.pinInSafe(plain, S.lockedSafe(secure, { plain })).getItem("ration.location"));
  assert.deepEqual(again.state.pin, { lat: mapPoint.lat, lng: mapPoint.lng });
  assert.equal(again.state.place.area, "Kukatpally, Hyderabad");
  // Cleared (logout): the pin leaves the safe.
  await storage.setItem("ration.location", JSON.stringify({ state: { place: null, pin: null, section: "ten_min" }, version: 0 }));
  assert.equal(await S.lockedSafe(secure).getItem(S.PIN_KEY), null);
  assert.equal(await storage.getItem("missing"), null);
});

test("the website cuts an old saved location down the same way (no safe in a browser: the pin stays)", () => {
  const ls = new Map([["ration.location", oldSaved]]);
  const storage = S.upgradingStorage({ getItem: (k) => ls.get(k) ?? null, setItem: (k, v) => ls.set(k, v), removeItem: (k) => ls.delete(k) });
  const read = JSON.parse(storage.getItem("ration.location"));
  assert.deepEqual(read.state.pin, { lat: home.lat, lng: home.lng });
  assert.ok(!ls.get("ration.location").includes("Lotus"));
  assert.equal(storage.getItem("ration.cart"), null);
});

test("logout keeps only the language and the theme", () => {
  const keys = ["ration.cart", "ration.location", "ration.name-lang", "ration.appearance", "ration.voice", "ration.recent-searches", "ration.install-id", "ration-permission-later-camera", "sb-ref-auth-token"];
  assert.deepEqual(S.keysToWipe(keys, S.KEEP_AT_LOGOUT.mobile), keys.filter((k) => !["ration.name-lang", "ration.appearance"].includes(k)));
  assert.deepEqual(S.KEEP_AT_LOGOUT.rider, ["ration-rider-assistant-lang"]);
  assert.deepEqual(S.KEEP_AT_LOGOUT.web, ["ration.name-lang", "ration.appearance", "ration.easy"]);
});

// ------------------------------------------------------------------------------------------------
// 2. The guard
// ------------------------------------------------------------------------------------------------

const APPS = { mobile: "apps/mobile/src", rider: "apps/rider/src", web: "apps/web/src" };

/**
 * Every zustand store saved to storage, by app and name: the fields it keeps (null: the whole state,
 * for small stores of settings) and the level. Level 1 never appears here.
 */
const PERSISTED = {
  mobile: {
    "ration.cart": { fields: ["section", "saved", "storeId", "lines", "couponCode", "tip"], why: "level 3: the cart's items" },
    "ration.location": { fields: ["place", "pin", "section", "stores", "store", "status", "openingSoon"], pinInSafe: true, why: "level 3: the store and the area; level 2: the pin, in the safe" },
    "ration.name-lang": { fields: null, why: "level 3: language" },
    "ration.appearance": { fields: null, why: "level 3: theme and Easy mode" },
    "ration.recent-searches": { fields: null, why: "level 3: recent searches" },
    "ration.voice": { fields: null, why: "level 3: the assistant's settings (language, listening, speaking)" },
    // home build (0148): the store's Home package (shelves, prices, words every customer of the store
    // sees; at most 2 stores, under 24 hours). The customer's own package is never saved.
    "ration.home-store-package": { fields: ["saved"], why: "level 3: the store's Home package, nothing personal, up to 24 hours" },
  },
  rider: {},
  web: {
    "ration.cart": { fields: ["section", "saved", "storeId", "lines", "couponCode", "tip"], why: "level 3: the cart's items" },
    // A browser has no locked safe: the pin stays with the area (not decided otherwise, 3 Dec 2026).
    "ration.location": { fields: ["place", "pin", "section", "stores", "store", "status", "openingSoon"], why: "level 3: the store and the area, and the pin" },
    "ration.name-lang": { fields: null, why: "level 3: language" },
    "ration.recent-searches": { fields: null, why: "level 3: recent searches" },
    "ration.voice": { fields: null, why: "level 3: the assistant's settings" },
  },
};

/** Every key written directly (AsyncStorage, localStorage, sessionStorage), by app. `*` is a variable part. */
const KEYS = {
  mobile: {
    "ration-permission-later-*": "level 3: when a permission was put off (Later)",
    "ration.install-id": "level 3: a random id for the waitlist's daily limit, not a person's",
    "ration.speed.opened": "level 3: the app has opened before (speed timing's second opening; no person, no data)",
    // leftovers build: no name, phone or address; a day at most, gone once the list is saved and at logout.
    "ration.first-list-answers": "level 3: the first monthly list's answers (people, rice or wheat, food at home, budget) while logging in",
  },
  rider: {
    "ration-rider-battery-asked": "level 3: the battery setting was asked about",
    "ration-rider-assistant-lang": "level 3: the assistant's language",
    "ration-rider-on-the-way": "level 3: send the position more often while on the way (no order or customer)",
    "ration-rider-location-notice-*": "level 3: the location notice was accepted (this version)",
    "ration-rider-permission-later-*": "level 3: when a permission was put off (Later)",
  },
  web: {
    "ration.waitlist-device": "level 3: a random id for the waitlist's daily limit",
    "ration.getAppShownAt": "level 3: when the 'Get the app' note was shown",
    "ration.pendingOrder": "level 3, this tab only (sessionStorage): the order being paid, read once on return",
    "ration.pendingPay": "level 3, this tab only: whether that payment was a retry",
    "ration.appReturn": "level 3, this tab only: the app's way back after paying on the website",
    // sources build (0190, point 151): no cookie; gone when the tab closes, at logout, or once the account holds it.
    "ration.from": "level 3, this tab only (sessionStorage): the label of a poster's, leaflet's or message's link (no person), until the login hands it to the account",
  },
};

/** Writes whose key is a function's parameter: the file and the keys that reach it. */
const INDIRECT = {
  "apps/web/src/stores/appearance.ts": "the theme and Easy mode (ration.appearance, ration.easy)",
  "apps/mobile/src/lib/safe.ts": "the locked safe itself (expo-secure-store)",
  "apps/rider/src/lib/safe.ts": "the locked safe itself (expo-secure-store)",
};

/** leftovers build (point 24): the one file that may use expo-file-system, to delete the photo picker's copies (never to write). */
const DELETE_ONLY = { "apps/mobile/src/lib/pickerCopies.ts": "deletes the photo picker's copies in the cache (after sending, at logout)" };

/** Storage that would bypass this list. */
const FORBIDDEN_IMPORTS = ["expo-file-system", "expo-sqlite", "react-native-mmkv", "@tanstack/query-async-storage-persister", "@tanstack/react-query-persist-client", "@tanstack/query-sync-storage-persister", "idb-keyval"];

/** The code without its comments (kept the same length, so indexes still match). */
const uncomment = (text) => text.replace(/\/\*[\s\S]*?\*\/|(^|[^:"'`\\])\/\/[^\n]*/g, (m, pre = "") => pre + " ".repeat(m.length - pre.length));
const walk = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === "node_modules" ? [] : walk(p);
    return /\.(ts|tsx)$/.test(e.name) && !/\.d\.ts$/.test(e.name) ? [p] : [];
  });
const filesOf = (app) => walk(path.join(ROOT, APPS[app])).map((abs) => ({ rel: path.relative(ROOT, abs), text: fs.readFileSync(abs, "utf8") }));
const FILES = Object.fromEntries(Object.keys(APPS).map((a) => [a, filesOf(a).map((f) => ({ ...f, text: uncomment(f.text) }))]));

/** The text from `open` (an index of "(" or "{") to its matching close. */
const balanced = (text, open) => {
  const pairs = { "(": ")", "{": "}", "[": "]" };
  const stack = [];
  let quote = null;
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") quote = c;
    else if (pairs[c]) stack.push(pairs[c]);
    else if (c === stack[stack.length - 1]) {
      stack.pop();
      if (!stack.length) return text.slice(open, i + 1);
    }
  }
  throw new Error("unbalanced");
};
/** The top-level keys of an object literal's text "{ a: 1, b: f(x), c }". */
const topKeys = (obj) => {
  const keys = [];
  let depth = 0;
  let quote = null;
  let start = 1;
  const inner = obj.slice(0, -1);
  const take = (part) => {
    const m = /^\s*(?:\.\.\.)?\s*([A-Za-z_$][\w$]*)/.exec(part);
    if (m && part.trim()) keys.push(part.trim().startsWith("...") ? `...${m[1]}` : m[1]);
  };
  for (let i = 1; i < inner.length; i++) {
    const c = inner[i];
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") quote = c;
    else if ("({[".includes(c)) depth++;
    else if (")}]".includes(c)) depth--;
    else if (c === "," && depth === 0) {
      take(inner.slice(start, i));
      start = i + 1;
    }
  }
  take(inner.slice(start));
  return keys;
};

/** Every zustand persist(...) in an app: its name, storage text and partialize keys (null: none). */
const persistedStores = (app) =>
  FILES[app].flatMap(({ rel, text }) => {
    if (!/from "zustand\/middleware"/.test(text)) return [];
    const out = [];
    for (const m of text.matchAll(/\bpersist(?:<[^(]*>)?\(/g)) {
      const call = balanced(text, m.index + m[0].length - 1);
      const name = /\bname:\s*"([^"]+)"/.exec(call)?.[1];
      assert.ok(name, `${rel}: a persisted store without a name`);
      const storage = /\bstorage:\s*([^\n]+)/.exec(call)?.[1] ?? "";
      const pi = call.search(/\bpartialize:\s*\([^)]*\)\s*=>\s*\(\{/);
      const fields = pi < 0 ? null : topKeys(balanced(call, call.indexOf("({", pi) + 1));
      out.push({ rel, name, storage, fields });
    }
    return out;
  });

test("every persisted store is listed with the fields it may keep (level 1 is never kept)", () => {
  for (const app of Object.keys(APPS)) {
    const found = persistedStores(app);
    const names = found.map((s) => s.name);
    assert.deepEqual([...names].sort(), Object.keys(PERSISTED[app]).sort(), `${app}: the persisted stores (add a new one to PERSISTED with its level)`);
    for (const s of found) {
      const allowed = PERSISTED[app][s.name];
      if (allowed.fields === null) assert.equal(s.fields, null, `${s.rel} ${s.name}: keeps chosen fields, list them`);
      else assert.deepEqual(s.fields, allowed.fields, `${s.rel} ${s.name}: partialize must name exactly the allowed fields (no ...spread)`);
      if (allowed.pinInSafe) assert.match(s.storage, /pinInSafe\(AsyncStorage, safe\)/, `${s.rel}: the pin goes into the locked safe`);
    }
  }
});

test("the delivery location is saved as the area and the pin only, never the full location", () => {
  for (const app of ["mobile", "web"]) {
    const text = fs.readFileSync(path.join(ROOT, APPS[app], "stores/location.ts"), "utf8");
    assert.match(text, /place: placeOf\(s\.location\), pin: pinOf\(s\.location\)/, app);
    assert.match(text, /merge: \(persisted, current\) => mergeStoredPlace\(persisted, current\)/, app);
    assert.doesNotMatch(text, /partialize: \(s\) => \(\{ location:/, app);
  }
});

const constantsOf = (app) => {
  const map = new Map();
  for (const { text } of FILES[app]) {
    for (const m of text.matchAll(/\bconst\s+([A-Za-z_$][\w$]*)\s*=\s*(?:\([^)]*\)(?:\s*:\s*[^=]+)?\s*=>\s*)?(["'`])((?:(?!\2)[^\\]|\\.)*)\2/g)) {
      map.set(m[1], m[3].replace(/\$\{[^}]*\}/g, "*"));
    }
  }
  return map;
};

test("every key written straight to storage is listed (level 1 is never written)", () => {
  for (const app of Object.keys(APPS)) {
    const consts = constantsOf(app);
    const seen = new Set();
    for (const { rel, text } of FILES[app]) {
      for (const imp of FORBIDDEN_IMPORTS) {
        if (imp === "expo-file-system" && DELETE_ONLY[rel]) continue;
        assert.ok(!text.includes(`"${imp}"`), `${rel}: ${imp} would save to the phone outside this list`);
      }
      assert.ok(!/\bindexedDB\b|document\.cookie\s*=/.test(text), `${rel}: indexedDB or a cookie written by hand`);
      for (const m of text.matchAll(/\b(AsyncStorage|localStorage|sessionStorage|SecureStore|\bs)\.(setItem|setItemAsync|multiSet|mergeItem|multiMerge)\(\s*([^,]+?)\s*,/g)) {
        if (m[1] === "s" && !rel.endsWith("lib/wipe.ts")) continue;
        const expr = m[3];
        const lit = /^(["'`])(.*)\1$/.exec(expr);
        const call = /^([A-Za-z_$][\w$]*)\(/.exec(expr);
        const key = lit ? lit[2].replace(/\$\{[^}]*\}/g, "*") : call ? consts.get(call[1]) : consts.get(expr);
        if (key === undefined) {
          assert.ok(INDIRECT[rel], `${rel}: writes to storage under "${expr}", which this test cannot read: list it in INDIRECT with the keys that reach it`);
          continue;
        }
        assert.ok(KEYS[app][key], `${rel}: writes "${key}" to ${m[1]}: add it to KEYS with its level (never level 1)`);
        seen.add(key);
      }
    }
    assert.deepEqual([...seen].sort(), Object.keys(KEYS[app]).sort(), `${app}: a listed key nobody writes any more: take it off KEYS`);
  }
});

test("the login key lives in the locked safe in both apps, moved there on the first launch", () => {
  for (const app of ["mobile", "rider"]) {
    const sb = fs.readFileSync(path.join(ROOT, APPS[app], "lib/supabase.ts"), "utf8");
    assert.match(sb, /storage: safe,/, `${app}: the session's storage is the safe`);
    assert.doesNotMatch(sb, /storage: AsyncStorage/, app);
    const safe = fs.readFileSync(path.join(ROOT, APPS[app], "lib/safe.ts"), "utf8");
    assert.match(safe, /lockedSafe\(secureStore, \{ plain: AsyncStorage \}\)/, `${app}: the old plain copy moves into the safe`);
    assert.match(safe, /SecureStore\.setItemAsync/, app);
    for (const { rel, text } of FILES[app]) {
      if (/createClient(<[^>]*>)?\(/.test(text)) assert.ok(/storage: safe/.test(text) || /persistSession: false/.test(text), `${rel}: a Supabase client that saves its session outside the safe`);
    }
  }
});

test("logout wipes everything but the language and the theme, the photo caches too", () => {
  const mobile = fs.readFileSync(path.join(ROOT, "apps/mobile/src/lib/wipe.ts"), "utf8");
  const rider = fs.readFileSync(path.join(ROOT, "apps/rider/src/lib/wipe.ts"), "utf8");
  for (const [text, keep] of [[mobile, "mobile"], [rider, "rider"]]) {
    assert.match(text, new RegExp(`keysToWipe\\(await AsyncStorage\\.getAllKeys\\(\\), KEEP_AT_LOGOUT\\.${keep}\\)`));
    assert.match(text, /Image\.clearDiskCache\(\)/);
    assert.match(text, /Image\.clearMemoryCache\(\)/);
  }
  assert.match(mobile, /safe\.removeItem\(PIN_KEY\)/);
  const web = fs.readFileSync(path.join(ROOT, "apps/web/src/lib/wipe.ts"), "utf8");
  assert.match(web, /KEEP_AT_LOGOUT\.web/);
  for (const app of Object.keys(APPS)) {
    const auth = fs.readFileSync(path.join(ROOT, APPS[app], "stores/auth.ts"), "utf8");
    const signOut = auth.slice(auth.indexOf("signOut: async"));
    // customer build (b2 apps): Log out and the server ending a login share one clean-up (clearAccountFrom...).
    const helper = signOut.match(/(clearAccountFrom\w+)\(\)/)?.[1];
    const wipes = helper ? auth.slice(auth.indexOf(`const ${helper} =`), auth.indexOf("export const useAuth")) : signOut;
    assert.match(wipes, app === "web" ? /wipeBrowser\(\)/ : /await wipePhone\(\)/, `${app}: signOut wipes`);
  }
  // The keys kept are the language and theme keys the apps really use.
  const kept = { mobile: ["stores/language.ts", "stores/appearance.ts"], rider: ["lib/assistant.ts"], web: ["stores/language.ts", "lib/appearance.ts"] };
  for (const [app, files] of Object.entries(kept)) {
    const text = files.map((f) => fs.readFileSync(path.join(ROOT, APPS[app], f), "utf8")).join("\n");
    for (const k of S.KEEP_AT_LOGOUT[app]) assert.ok(text.includes(`"${k}"`), `${app}: ${k} is its language or theme key`);
  }
});

test("Android backups are off in both apps (from the next store build)", () => {
  for (const app of ["mobile", "rider"]) {
    const json = JSON.parse(fs.readFileSync(path.join(ROOT, "apps", app, "app.json"), "utf8"));
    assert.equal(json.expo.android.allowBackup, false, app);
  }
});

// Photos (point 24). Public photos (products, categories, banners, brands, dishes) may be saved on the
// phone (expo-image's disk cache, at most 250 MB); a person's photo is shown from memory only.
const PUBLIC_PHOTOS = {
  "apps/mobile/src/components/catalog/CategoryTile.tsx": ["category.image_url"],
  "apps/mobile/src/components/catalog/BannerCarousel.tsx": ["b.image_url"],
  "apps/mobile/src/components/catalog/ProductImage.tsx": ["uri"],
  "apps/mobile/src/components/cart/DishNudge.tsx": ["pick.dish.photo_url"],
  "apps/mobile/src/components/home/DishesClose.tsx": ["dish.photo_url"],
  "apps/mobile/src/components/home/CategoryStrip.tsx": ["d.image_url"],
  "apps/mobile/src/components/home/ShopRows.tsx": ["b.logo_url"],
  "apps/mobile/src/components/product/MakeItInto.tsx": ["d.photo_url"],
  "apps/mobile/src/app/category/[slug].tsx": ["sec.image_url"],
  "apps/mobile/src/app/account/morning-book.tsx": ["item.image_url"],
  // home build (0148): the hero's tiles (a category's or product's photo from the store's package).
  "apps/mobile/src/components/home/next/Top.tsx": ["t.image"],
};
/** A person's photos: handwritten lists, door photos, chat photos, bills, delivery proof, profile photos. */
const PERSONAL_PHOTOS = {
  "apps/mobile/src/components/smart/ListGuesses.tsx": ["photoUri"],
  "apps/mobile/src/app/photo-order.tsx": ["p.uri"],
  "apps/mobile/src/components/support/SupportPhotos.tsx": ["p.uri", "url"],
  "apps/mobile/src/app/account/morning.tsx": ["url.data"],
  "apps/mobile/src/app/order/[id].tsx": ["billUrl"],
  "apps/mobile/src/components/orders/tracking.tsx": ["info.avatar_url"],
};

const imagesIn = (text) =>
  [...text.matchAll(/<Image\b/g)].map((m) => {
    let i = m.index + 6;
    let depth = 0;
    for (; i < text.length; i++) {
      const c = text[i];
      if (c === "{") depth++;
      else if (c === "}") depth--;
      else if (depth === 0 && (c === ">" || text.startsWith("/>", i))) break;
    }
    const tag = text.slice(m.index, i + 1);
    const src = /source=\{\s*(?:[^{}?]*\?\s*)?\{\s*uri:\s*([^}]+?)\s*\}/.exec(tag)?.[1] ?? null;
    return { tag, src };
  });

test("personal photos are shown from memory only; every remote photo is public or memory-only", () => {
  for (const app of ["mobile", "rider"]) {
    for (const { rel, text } of FILES[app]) {
      const expoImage = /from "expo-image"/.test(text);
      const rnImage = /import \{[^}]*\bImage\b[^}]*\} from "react-native"/.test(text);
      for (const { tag, src } of imagesIn(text)) {
        if (!src) continue; // a photo inside the app (the coin, the logo)
        assert.ok(expoImage && !rnImage, `${rel}: React Native's Image saves ${src} to the phone's disk; use expo-image`);
        const memory = /cachePolicy="memory"/.test(tag);
        if (PERSONAL_PHOTOS[rel]?.includes(src)) assert.ok(memory, `${rel}: ${src} is a person's photo: cachePolicy="memory"`);
        else assert.ok(memory || PUBLIC_PHOTOS[rel]?.includes(src), `${rel}: the photo ${src} is saved on the phone: list it in PUBLIC_PHOTOS if it is a public photo, else cachePolicy="memory"`);
      }
    }
  }
  // Every listed personal photo is still there (renamed sources must be listed again).
  for (const [rel, srcs] of Object.entries(PERSONAL_PHOTOS)) {
    const found = imagesIn(fs.readFileSync(path.join(ROOT, rel), "utf8")).map((x) => x.src);
    for (const src of srcs) assert.ok(found.includes(src), `${rel}: ${src} not found`);
  }
  // The public cache's cap is set where the phone allows it (iOS); Android's is Glide's 250 MB.
  const wipe = fs.readFileSync(path.join(ROOT, "apps/mobile/src/lib/wipe.ts"), "utf8");
  assert.match(wipe, /PHOTO_CACHE_BYTES = 250 \* 1024 \* 1024/);
  assert.match(fs.readFileSync(path.join(ROOT, "apps/mobile/src/app/_layout.tsx"), "utf8"), /\ncapPhotoCache\(\);/);
});

test("a replaced photo gets a new web address (the Console's uploads carry the time in the name)", () => {
  const uploads = [
    ["apps/admin/src/app/products/page.tsx", /admin\.uploadImage\("product-images", file, `[^`]*\$\{Date\.now\(\)\}/],
    ["apps/admin/src/components/browse.tsx", /admin\.uploadImage\("product-images", file, `[^`]*\$\{Date\.now\(\)\}/],
    ["apps/admin/src/app/categories/page.tsx", /admin\.uploadImage\("product-images", file, `category-[^`]*\$\{Date\.now\(\)\}/],
    ["apps/admin/src/app/banners/page.tsx", /admin\.uploadImage\("banners", file, `banner-\$\{Date\.now\(\)\}/],
  ];
  for (const [rel, re] of uploads) assert.match(fs.readFileSync(path.join(ROOT, rel), "utf8"), re, rel);
  // And no other Console page uploads a catalogue photo under a fixed name.
  for (const abs of walk(path.join(ROOT, "apps/admin/src"))) {
    const text = fs.readFileSync(abs, "utf8");
    for (const m of text.matchAll(/admin\.uploadImage\(([^\n]*)/g)) assert.match(m[1], /Date\.now\(\)/, path.relative(ROOT, abs));
  }
});

// leftovers build (point 24): the photo picker's copies are deleted, and the file that does it only deletes.
test("the photo picker's copies: the one expo-file-system file only deletes, after sending and at logout", () => {
  for (const rel of Object.keys(DELETE_ONLY)) {
    const text = uncomment(fs.readFileSync(path.join(ROOT, rel), "utf8"));
    assert.match(text, /from "expo-file-system"/, rel);
    assert.doesNotMatch(text, /\.(write|create|copy|move|rename|open|bytes|text|base64|download\w*|upload\w*)\s*\(|new\s+(UploadTask|DownloadTask)/, `${rel}: may only delete`);
    assert.match(text, /\.delete\(\)/, rel);
  }
  const wipe = fs.readFileSync(path.join(ROOT, "apps/mobile/src/lib/wipe.ts"), "utf8");
  assert.match(wipe, /clearPickerCopies\(\)/, "logout clears the picker's folder");
  for (const rel of ["apps/mobile/src/lib/photo.ts", "apps/mobile/src/components/support/SupportPhotos.tsx", "apps/mobile/src/app/photo-order.tsx"]) {
    assert.match(fs.readFileSync(path.join(ROOT, rel), "utf8"), /deletePickerCopies\(/, `${rel}: deletes its copies`);
  }
});
