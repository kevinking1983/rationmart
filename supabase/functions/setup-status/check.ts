// needs build (point 209): the server's part of "Built, waiting for you". Only booleans leave here: whether
// each key is present (never its value) and whether each function answers at its address.
import { FUNCTIONS, type KeyDef, KEYS } from "./lists.ts";

export interface KeyState {
  name: string;
  label: string;
  does: string;
  present: boolean;
  /** Missing and needed: listed on the card. */
  waiting: boolean;
}

export interface FunctionState {
  name: string;
  does: string;
  /** null: the server could not tell (no answer in time). */
  deployed: boolean | null;
}

const has = (get: (k: string) => string | undefined, name: string) => (get(name) ?? "").trim() !== "";

/** Present or Missing per key; a key is waiting when missing, needed, and not replaced by its alternative. */
export const keyStates = (get: (k: string) => string | undefined, keys: KeyDef[] = KEYS): KeyState[] =>
  keys.map((k) => {
    const present = has(get, k.name);
    const waiting = !present && !k.optional && !(k.orWith ?? []).some((o) => has(get, o));
    return { name: k.name, label: k.label, does: k.does, present, waiting };
  });

/**
 * Whether a function answered as deployed: 404 is "not there"; a server error saying the function or its
 * worker could not be found or started is "not there" too (the self-hosted runtime); anything else answered.
 */
export const deployedFrom = (status: number, body: string): boolean => {
  if (status === 404) return false;
  if (status >= 500 && /not found|could not find|no such file|failed to (create|boot)|worker/i.test(body)) return false;
  return true;
};

/** Asks each function's address (OPTIONS, which our functions answer at once without doing anything). */
export const functionStates = async (
  base: string,
  fetcher: (url: string, init: RequestInit) => Promise<Response> = fetch,
  self = "setup-status",
  timeoutMs = 4000,
): Promise<FunctionState[]> =>
  await Promise.all(FUNCTIONS.map(async (f) => {
    if (f.name === self) return { ...f, deployed: true };
    try {
      const res = await fetcher(`${base.replace(/\/+$/, "")}/functions/v1/${f.name}`, { method: "OPTIONS", signal: AbortSignal.timeout(timeoutMs) });
      const body = res.status >= 400 ? (await res.text()).slice(0, 500) : (await res.body?.cancel(), "");
      return { ...f, deployed: deployedFrom(res.status, body) };
    } catch {
      return { ...f, deployed: null };
    }
  }));
