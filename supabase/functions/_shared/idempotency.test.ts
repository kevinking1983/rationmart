import { assertEquals } from "jsr:@std/assert@1";

import { claimKey, type KeyStore } from "./idempotency.ts";

/** The idempotency_keys table in memory. */
const memoryStore = () => {
  const rows = new Map<string, { user_id: string; response: unknown }>();
  const store: KeyStore = {
    claim: (key, userId) => {
      if (rows.has(key)) return Promise.resolve(false);
      rows.set(key, { user_id: userId, response: null });
      return Promise.resolve(true);
    },
    read: (key) => Promise.resolve(rows.get(key) ?? null),
    save: (key, userId, response) => {
      const r = rows.get(key);
      if (r && r.user_id === userId) r.response = response;
      return Promise.resolve();
    },
    release: (key, userId) => {
      const r = rows.get(key);
      if (r && r.user_id === userId && r.response === null) rows.delete(key);
      return Promise.resolve();
    },
  };
  return { store, rows };
};

Deno.test("the same try twice at once: the second never places a second order", async () => {
  const { store } = memoryStore();
  assertEquals(await claimKey(store, "k1", "u1"), { kind: "claimed" });
  // The first is still placing: the second (same key) is told so instead of placing again.
  assertEquals(await claimKey(store, "k1", "u1"), { kind: "busy" });
  await store.save("k1", "u1", { order_id: "o1" });
  // Once it is saved, a try again gets the same order back.
  assertEquals(await claimKey(store, "k1", "u1"), { kind: "answer", response: { order_id: "o1" } });
});

Deno.test("a failed try gives its key back; someone else's key is never theirs", async () => {
  const { store, rows } = memoryStore();
  await claimKey(store, "k2", "u1");
  await store.release("k2", "u1");
  assertEquals(rows.has("k2"), false);
  assertEquals(await claimKey(store, "k2", "u1"), { kind: "claimed" });
  await store.save("k2", "u1", { order_id: "o2" });
  await store.release("k2", "u1"); // a saved answer stays
  assertEquals(rows.get("k2")?.response, { order_id: "o2" });
  assertEquals(await claimKey(store, "k2", "u2"), { kind: "busy" });
});
