import { assertEquals, assertRejects } from "jsr:@std/assert@1.0.14";

import { HttpError } from "../_shared/http.ts";
import { claimKey, type KeyStore } from "./idempotency.ts";

const memory = () => {
  const rows = new Map<string, { user_id: string; response: unknown }>();
  const store: KeyStore = {
    claim: (k, u) => Promise.resolve(rows.has(k) ? false : (rows.set(k, { user_id: u, response: null }), true)),
    read: (k) => Promise.resolve(rows.get(k) ?? null),
    save: (k, _u, r) => Promise.resolve(void rows.set(k, { ...rows.get(k)!, response: r })),
    release: (k) => Promise.resolve(void (rows.get(k)?.response === null && rows.delete(k))),
  };
  return { rows, store };
};

Deno.test("the first press claims the key; a second press while it works waits and gets the same order back", async () => {
  const { store } = memory();
  assertEquals(await claimKey(store, "k1", "u1"), { kind: "new" });
  // The second press arrives while the first is still placing the order: it must not place another.
  let waited = 0;
  const second = claimKey(store, "k1", "u1", {
    stepMs: 1,
    sleep: async () => {
      waited++;
      if (waited === 3) await store.save("k1", "u1", { order_id: "o1" });
    },
  });
  assertEquals(await second, { kind: "done", response: { order_id: "o1" } });
  assertEquals(waited, 3);
  // Later presses get the saved answer at once.
  assertEquals(await claimKey(store, "k1", "u1"), { kind: "done", response: { order_id: "o1" } });
});

Deno.test("a first press that failed gave the key back: trying again with it places the order", async () => {
  const { store, rows } = memory();
  await claimKey(store, "k2", "u1");
  await store.release("k2", "u1");
  assertEquals(rows.has("k2"), false);
  assertEquals(await claimKey(store, "k2", "u1"), { kind: "new" });
});

Deno.test("still working after the wait: ORDER_IN_PROGRESS, never a second order; someone else's key is refused", async () => {
  const { store } = memory();
  await claimKey(store, "k3", "u1");
  const e = await assertRejects(() => claimKey(store, "k3", "u1", { waitMs: 0, sleep: () => Promise.resolve() }), HttpError);
  assertEquals((e as HttpError).code, "ORDER_IN_PROGRESS");
  const other = await assertRejects(() => claimKey(store, "k3", "u2", { waitMs: 0 }), HttpError);
  assertEquals((other as HttpError).status, 409);
});
