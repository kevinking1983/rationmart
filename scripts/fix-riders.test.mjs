// fix-riders (build "riders", 5 Dec 2026): the login key on the phone and logging out of the apps.
//   M11: every way out of the delivery app stops sharing the location.
//   M12: logout leaves the safe without the login key, even offline with an expired key.
//   R58: a cold start with a login key past its hour shows the person logged in at once.
// The logic is packages/shared/src/phoneSafe.ts (run as it is); the app stores are checked by reading.
// Run: node --test scripts/fix-riders.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

process.removeAllListeners("warning");
const S = await import("../packages/shared/src/phoneSafe.ts");
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

const memoryStore = () => {
  const map = new Map();
  return {
    map,
    getItem: async (k) => (map.has(k) ? map.get(k) : null),
    setItem: async (k, v) => void map.set(k, v),
    removeItem: async (k) => void map.delete(k),
  };
};
const NOW = Date.UTC(2026, 11, 5, 9, 0, 0);
const login = (expiresInS) => JSON.stringify({ access_token: "at", refresh_token: "rt", expires_at: Math.floor(NOW / 1000) + expiresInS, user: { id: "u1" } });

test("the login key's name is supabase-js's own", () => {
  assert.equal(S.loginKeyOf("https://abcd.supabase.co"), "sb-abcd-auth-token");
  assert.equal(S.loginKeyOf("http://127.0.0.1:54321"), "sb-127-auth-token");
  assert.deepEqual(S.loginEntries("sb-x-auth-token"), ["sb-x-auth-token", "sb-x-auth-token-user", "sb-x-auth-token-code-verifier"]);
});

test("M12: offline logout with an expired key still empties the safe, before supabase-js signs out", async () => {
  const plain = memoryStore();
  const secure = memoryStore();
  const safe = S.lockedSafe(secure, { plain });
  const key = "sb-x-auth-token";
  await safe.setItem(key, login(-3600)); // the key ran out an hour ago
  await safe.setItem(`${key}-user`, JSON.stringify({ user: { id: "u1" } }));
  let keyAtSignOut = "unset";
  const revoked = [];
  await S.signOutOnPhone({
    safe,
    key,
    now: NOW,
    // As supabase-js offline with an expired key: the refresh fails and it removes nothing.
    signOut: async () => {
      keyAtSignOut = await safe.getItem(key);
      return { error: new Error("AuthRetryableFetchError") };
    },
    revoke: async (t) => void revoked.push(t),
  });
  assert.equal(keyAtSignOut, null, "the key must be gone before supabase-js signs out (it then needs no network)");
  assert.equal(await safe.getItem(key), null);
  assert.equal(await safe.getItem(`${key}-user`), null);
  assert.equal(secure.map.size, 0, "nothing of the login stays in the locked safe");
  assert.equal(plain.map.size, 0);
  assert.deepEqual(revoked, [], "an expired key is not sent to the server");
  // A new safe over the same phone storage (the next launch) finds no login.
  assert.equal(await S.lockedSafe(secure, { plain }).getItem(key), null);
});

test("M12: a good key is also ended on the server; a failing sign-out does not stop the wipe", async () => {
  const safe = S.lockedSafe(memoryStore());
  const key = "sb-x-auth-token";
  await safe.setItem(key, login(1800));
  const revoked = [];
  await S.signOutOnPhone({ safe, key, now: NOW, signOut: async () => { throw new Error("offline"); }, revoke: async (t) => void revoked.push(t) });
  assert.equal(await safe.getItem(key), null);
  assert.deepEqual(revoked, ["at"]);
});

test("R58: a key past its hour is used at once, the refresh goes on in the background", async () => {
  let refreshes = 0;
  const slow = () => {
    refreshes += 1;
    return new Promise(() => {}); // a weak network: never answers within the test
  };
  const r = await S.startLogin({ readStored: async () => login(-600), getSession: slow, now: NOW });
  assert.equal(r.kept, true);
  assert.equal(r.session.user.id, "u1");
  assert.equal(refreshes, 1, "the refresh is started");
});

test("R58: a fresh key, or none, waits for supabase-js's own answer", async () => {
  const fresh = await S.startLogin({ readStored: async () => login(1800), getSession: async () => ({ user: { id: "u1" }, fresh: true }), now: NOW });
  assert.deepEqual(fresh, { session: { user: { id: "u1" }, fresh: true }, kept: false });
  const none = await S.startLogin({ readStored: async () => null, getSession: async () => null, now: NOW });
  assert.deepEqual(none, { session: null, kept: false });
  const broken = await S.startLogin({ readStored: async () => "{not json", getSession: async () => null, now: NOW });
  assert.equal(broken.kept, false);
  const unreadable = await S.startLogin({ readStored: async () => { throw new Error("safe locked"); }, getSession: async () => null, now: NOW });
  assert.equal(unreadable.kept, false);
});

test("both apps log out through signOutOnPhone and start through startLogin", () => {
  for (const app of ["mobile", "rider"]) {
    const src = read(`apps/${app}/src/stores/auth.ts`);
    assert.match(src, /signOutOnPhone\(/, `${app}: logout wipes the login key first`);
    assert.match(src, /startLogin\(/, `${app}: cold start keeps a login that needs a refresh`);
    assert.match(src, /event === "INITIAL_SESSION"\) return/, `${app}: the start's own "no login" does not log a kept person out`);
    // A profile read without a live login finds nothing: never taken as "the account is gone".
    assert.match(src, /profile === null && \(await loginIsLive\(\)\)/, `${app}: no logout on a profile read as nobody`);
  }
  // Nothing else in the apps signs out around the wipe.
  for (const dir of ["apps/mobile/src", "apps/rider/src"]) {
    const walk = (d) => fs.readdirSync(path.join(ROOT, d), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
    for (const f of walk(dir).filter((f) => /\.(ts|tsx)$/.test(f) && !f.endsWith(path.join("stores", "auth.ts")))) {
      assert.doesNotMatch(read(f), /auth\.signOut\(/, `${f} signs out without the wipe`);
    }
  }
});

test("M11: every way out of the delivery app stops sharing the location", () => {
  const src = read("apps/rider/src/stores/auth.ts");
  const signOut = src.slice(src.indexOf("signOut: async () => {"));
  assert.ok(signOut.indexOf("goOfflineForLogout()") > -1 && signOut.indexOf("goOfflineForLogout()") < signOut.indexOf("signOutOnPhone("),
    "signOut stops sharing first");
  // The account gone at launch goes through signOut, and a login the server ended stops sharing too.
  const load = src.slice(src.indexOf("const load = async"), src.indexOf("startLogin("));
  assert.match(load, /await get\(\)\.signOut\(\)/);
  assert.match(load, /goOfflineForLogout\(\)/);
  // Not a partner's Log out uses the store's signOut.
  assert.match(read("apps/rider/src/app/not-partner.tsx"), /useAuth\(\(st\) => st\.signOut\)/);
});
