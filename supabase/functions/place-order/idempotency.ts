/**
 * The checkout's Idempotency-Key, claimed before the order is placed (hunt-server).
 *
 * Before, the key was only looked up, and saved after the order and its payment had been made. A
 * second press with the same key while the first was still at work (the answer lost or slow: the
 * app keeps the key exactly so that trying again returns the same order) found nothing saved yet and
 * placed a second order. Now the first press claims the key; another press with it waits for the
 * first one's answer and gives back that same answer. A press that fails gives the key back, so
 * trying again with it works as before.
 */
import { HttpError } from "../_shared/http.ts";

export interface KeyStore {
  /** Saves the key with no answer yet; false when it is there already. */
  claim(key: string, userId: string): Promise<boolean>;
  read(key: string): Promise<{ user_id: string | null; response: unknown } | null>;
  save(key: string, userId: string, response: unknown): Promise<void>;
  /** Removes a claim that has no answer (the press failed). */
  release(key: string, userId: string): Promise<void>;
}

export type Claim = { kind: "new" } | { kind: "done"; response: unknown };

export const IN_PROGRESS = new HttpError(409, "ORDER_IN_PROGRESS", "Your order is still being placed. Please check Your orders before you try again.");

export const claimKey = async (
  store: KeyStore,
  key: string,
  userId: string,
  { waitMs = 25_000, stepMs = 500, sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms)) } = {},
): Promise<Claim> => {
  const until = Date.now() + waitMs;
  for (;;) {
    if (await store.claim(key, userId)) return { kind: "new" };
    const row = await store.read(key);
    // Gone in between: the other press failed and gave the key back, so this one goes ahead.
    if (row) {
      if (row.user_id !== userId) throw new HttpError(409, "BAD_REQUEST", "Please try again");
      if (row.response !== null && row.response !== undefined) return { kind: "done", response: row.response };
      if (Date.now() >= until) throw IN_PROGRESS;
      await sleep(stepMs);
    }
  }
};

/** The key's store in the database (idempotency_keys, service role). */
type Db = {
  from(t: string): {
    insert(v: Record<string, unknown>): PromiseLike<{ error: { code?: string; message: string } | null }>;
    select(c: string): { eq(k: string, v: string): { maybeSingle(): PromiseLike<{ data: unknown; error: { message: string } | null }> } };
    update(v: Record<string, unknown>): { eq(k: string, v: string): { eq(k: string, v: string): PromiseLike<{ error: { message: string } | null }> } };
    delete(): { eq(k: string, v: string): { eq(k: string, v: string): { is(k: string, v: null): PromiseLike<{ error: { message: string } | null }> } } };
  };
};

export const dbKeyStore = (db: Db): KeyStore => ({
  claim: async (key, userId) => {
    const { error } = await db.from("idempotency_keys").insert({ key, user_id: userId, response: null });
    if (!error) return true;
    if (error.code === "23505") return false;
    throw new Error(error.message);
  },
  read: async (key) => {
    const { data, error } = await db.from("idempotency_keys").select("user_id, response").eq("key", key).maybeSingle();
    if (error) throw new Error(error.message);
    return (data as { user_id: string | null; response: unknown } | null) ?? null;
  },
  save: async (key, userId, response) => {
    const { error } = await db.from("idempotency_keys").update({ response }).eq("key", key).eq("user_id", userId);
    if (error) throw new Error(error.message);
  },
  release: async (key, userId) => {
    const { error } = await db.from("idempotency_keys").delete().eq("key", key).eq("user_id", userId).is("response", null);
    if (error) throw new Error(error.message);
  },
});
