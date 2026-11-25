/**
 * Whether the app can reach RATION. The app has no network-state library, so it asks the server
 * itself: when the app starts or comes back to the foreground, and whenever a request fails the
 * way a missing connection fails. While offline it looks again every few seconds and clears the
 * banner by itself once a request goes through. Queries wait while offline (React Query's online
 * manager) and refetch on their own when the connection is back; order and payment actions still
 * try at once and say what went wrong (mutations run "always", lib/query.ts).
 */
import { onlineManager } from "@tanstack/react-query";
import { useEffect } from "react";
import { AppState } from "react-native";
import { create } from "zustand";

import { env } from "@/lib/env";
import { queryClient } from "@/lib/query";

/** `reason`: why the last check failed and after how long (shown on the banner of test builds only). */
export const useOnline = create<{ online: boolean; checking: boolean; reason: string | null }>(() => ({ online: true, checking: false, reason: null }));

/**
 * How long the check waits for an answer. The test system is reached through Tailscale Funnel, whose
 * first connection from a phone network can take several seconds; 6 seconds marked phones offline
 * that were online (the first test build, 25 Nov 2026).
 */
const CHECK_TIMEOUT_MS = 20000;

/** Messages a request carries when there was no connection at all (not a refusal from the server). */
const NETWORK_ERROR = /network request failed|failed to fetch|networkerror|fetch failed|load failed|network error|timed? ?out|aborted|could not connect/i;

export const isNetworkError = (e: unknown): boolean => {
  if (!e) return false;
  const text = e instanceof Error ? `${e.name} ${e.message}` : typeof e === "object" ? String((e as { message?: unknown }).message ?? "") : String(e);
  return NETWORK_ERROR.test(text);
};

const setOnline = (online: boolean) => {
  if (useOnline.getState().online !== online) useOnline.setState({ online });
  onlineManager.setOnline(online);
};

let inFlight: Promise<boolean> | null = null;
let lastCheck = 0;

/** Asks the server's health address; any answer at all means online. */
export const checkOnline = (): Promise<boolean> => {
  if (inFlight) return inFlight;
  lastCheck = Date.now();
  useOnline.setState({ checking: true });
  inFlight = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), CHECK_TIMEOUT_MS);
    const started = Date.now();
    try {
      await fetch(`${env.supabaseUrl}/auth/v1/health`, { headers: { apikey: env.supabaseAnonKey }, signal: controller.signal });
      useOnline.setState({ reason: null });
      setOnline(true);
      return true;
    } catch (e) {
      const secs = ((Date.now() - started) / 1000).toFixed(1);
      const what = controller.signal.aborted ? `no answer within ${CHECK_TIMEOUT_MS / 1000} s` : `${e instanceof Error ? e.message : String(e)} after ${secs} s`;
      // The address without https:// (React Native's URL has no host getter on every version).
      useOnline.setState({ reason: `${env.supabaseUrl.replace(/^https?:\/\//, "")}: ${what}` });
      setOnline(false);
      return false;
    } finally {
      clearTimeout(timer);
      inFlight = null;
      useOnline.setState({ checking: false });
    }
  })();
  return inFlight;
};

/** A failed request: look again (at most every few seconds) when it failed for want of a connection. */
const onFailure = (error: unknown) => {
  if (isNetworkError(error) && Date.now() - lastCheck > 3000) void checkOnline();
};

/** Mounted once, in the root layout. */
export function useOnlineWatch() {
  const online = useOnline((s) => s.online);

  useEffect(() => {
    void checkOnline();
    const app = AppState.addEventListener("change", (s) => {
      if (s === "active") void checkOnline();
    });
    const queries = queryClient.getQueryCache().subscribe((event) => {
      if (event.type === "updated" && event.action.type === "error") onFailure(event.action.error);
    });
    const mutations = queryClient.getMutationCache().subscribe((event) => {
      if (event.type === "updated" && event.action.type === "error") onFailure(event.action.error);
    });
    return () => {
      app.remove();
      queries();
      mutations();
    };
  }, []);

  // Offline: look again every 5 seconds while the app is on screen.
  useEffect(() => {
    if (online) return;
    const t = setInterval(() => {
      if (AppState.currentState === "active") void checkOnline();
    }, 5000);
    return () => clearInterval(t);
  }, [online]);
}
