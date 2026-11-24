/**
 * How the internet is doing, from the app's own requests (no extra library): every request to
 * RATION's server is timed; a request that fails to reach it means "offline", a slow answer
 * "slow". While not "ok", a small check runs every few seconds until the server answers quickly.
 *
 * Taps are never kept and sent later (owner's decision, future item 11): each one goes now and the
 * screen says whether it went through. A tap that waits too long is given up after TAP_TIMEOUT_MS
 * and shown as "did not go through", so the rider is never left waiting with no answer.
 */
import { AppState } from "react-native";
import { create } from "zustand";

import { env } from "./env";

export type NetState = "ok" | "slow" | "offline";

interface NetStore {
  state: NetState;
  set: (s: NetState) => void;
}

export const useNetwork = create<NetStore>((set) => ({ state: "ok", set: (state) => set({ state }) }));

/** Above this a request counts as slow. */
const SLOW_MS = 4_000;
/** A request is given up after this long (the server may still have done it: the screen re-reads). */
export const TAP_TIMEOUT_MS = 20_000;

const backListeners = new Set<() => void>();
/** Runs when the internet comes back after being off or slow (e.g. send the position at once). */
export const onNetworkBack = (fn: () => void): (() => void) => {
  backListeners.add(fn);
  return () => backListeners.delete(fn);
};

const report = (next: NetState) => {
  const prev = useNetwork.getState().state;
  if (prev === next) return;
  useNetwork.getState().set(next);
  if (next === "ok") for (const fn of backListeners) fn();
  if (next !== "ok") scheduleProbe();
};

/** Is this error "the request did not reach the server" (no internet, timed out)? */
export const isNetworkError = (e: unknown): boolean => {
  const m = e instanceof Error ? `${e.name} ${e.message}` : typeof e === "object" && e && "message" in e ? String((e as { message: unknown }).message) : String(e);
  return /Network request failed|Failed to fetch|NetworkError|Network Error|AbortError|aborted|timed? ?out|Load failed|FunctionsFetchError/i.test(m);
};

/** fetch for the Supabase client: timed, given up after TAP_TIMEOUT_MS, reporting the network's state. */
export const timedFetch: typeof fetch = async (input, init) => {
  const started = Date.now();
  const controller = new AbortController();
  const outer = init?.signal;
  if (outer) {
    if (outer.aborted) controller.abort();
    else outer.addEventListener("abort", () => controller.abort(), { once: true });
  }
  const timer = setTimeout(() => controller.abort(), TAP_TIMEOUT_MS);
  try {
    const res = await fetch(input, { ...init, signal: controller.signal });
    report(Date.now() - started > SLOW_MS ? "slow" : "ok");
    return res;
  } catch (e) {
    // The caller's own cancel is not a network problem.
    if (!outer?.aborted) report(isNetworkError(e) || controller.signal.aborted ? "offline" : useNetwork.getState().state);
    throw e;
  } finally {
    clearTimeout(timer);
  }
};

// The check while the network is not "ok": a tiny request to the server's health address.
let probe: ReturnType<typeof setTimeout> | null = null;
const PROBE_MS = 5_000;
const runProbe = async () => {
  probe = null;
  if (AppState.currentState !== "active" || useNetwork.getState().state === "ok") return;
  try {
    await timedFetch(`${env.supabaseUrl}/auth/v1/health`, { headers: { apikey: env.supabaseAnonKey } });
  } catch {
    // reported by timedFetch
  }
  if (useNetwork.getState().state !== "ok") scheduleProbe();
};
const scheduleProbe = () => {
  if (!probe) probe = setTimeout(() => void runProbe(), PROBE_MS);
};
AppState.addEventListener("change", (s) => {
  if (s === "active" && useNetwork.getState().state !== "ok") scheduleProbe();
});
