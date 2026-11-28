import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

/**
 * One order per checkout try (Idempotency-Key), even when the same try arrives twice at once
 * (hunt-customer). Before, place-order looked the key up and saved the answer only at the end, so a
 * second request with the same key that came in while the first was still placing (the customer's
 * connection dropped, the app showed an error, they tapped Place order again with the same key)
 * found nothing saved and placed a second order. Now the key is claimed first: the second request
 * gets the saved answer, or ORDER_IN_PROGRESS while the first is still running; a try that fails
 * gives its claim back so the same key can be tried again.
 */
export interface KeyStore {
  /** Inserts the key with no answer yet; false when it is already there. */
  claim(key: string, userId: string): Promise<boolean>;
  /** The key's owner and saved answer (null while its try is still running). */
  read(key: string): Promise<{ user_id: string | null; response: unknown } | null>;
  save(key: string, userId: string, response: unknown): Promise<void>;
  /** Removes a claim that has no answer (the try failed). */
  release(key: string, userId: string): Promise<void>;
}

export type Claim = { kind: "claimed" } | { kind: "answer"; response: unknown } | { kind: "busy" };

export const claimKey = async (store: KeyStore, key: string, userId: string): Promise<Claim> => {
  if (await store.claim(key, userId)) return { kind: "claimed" };
  const prior = await store.read(key);
  if (prior && prior.user_id === userId && prior.response) return { kind: "answer", response: prior.response };
  // Still being placed (or a key someone else used: never theirs to see, and never a new order).
  return { kind: "busy" };
};

/** The idempotency_keys table (0003) as a KeyStore. */
export const tableKeyStore = (db: SupabaseClient): KeyStore => ({
  claim: async (key, userId) => {
    const { error } = await db.from("idempotency_keys").insert({ key, user_id: userId, response: null });
    if (!error) return true;
    if (error.code === "23505") return false;
    throw new Error(error.message);
  },
  read: async (key) => {
    const { data, error } = await db.from("idempotency_keys").select("user_id, response").eq("key", key).maybeSingle();
    if (error) throw new Error(error.message);
    return data as { user_id: string | null; response: unknown } | null;
  },
  save: async (key, userId, response) => {
    await db.from("idempotency_keys").update({ response }).eq("key", key).eq("user_id", userId);
  },
  release: async (key, userId) => {
    await db.from("idempotency_keys").delete().eq("key", key).eq("user_id", userId).is("response", null);
  },
});
