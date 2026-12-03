"use client";

import { createScreenTimer, type TimedScreen } from "@ration/api";

import { analytics } from "./analytics";

/**
 * The website's screen timings (speed build, 0152; next-level review point 19): Home ready, search
 * results, add to cart, checkout to payment and the first page's largest picture or text (Google's
 * "good" line). Only the screen, the milliseconds and the network type the browser reports go into the
 * usage events (no user id is kept on a timing, nothing personal). Reports > Speed shows the slowest 5%.
 */
type NetworkInfo = { effectiveType?: string };
const network = () => (typeof navigator === "undefined" ? null : ((navigator as Navigator & { connection?: NetworkInfo }).connection?.effectiveType ?? null));

export const webTimer = createScreenTimer(analytics, { network });

/** Records the time from t0 (performance.now()) to the next drawn frame: what the customer sees. */
export const recordAtPaint = (screen: TimedScreen, t0: number) => {
  if (typeof requestAnimationFrame === "undefined") return;
  requestAnimationFrame(() => setTimeout(() => webTimer.record(screen, performance.now() - t0), 0));
};

/** The page the visit opened on (this file loads with the first page: the cart store uses it). */
const firstRoute = typeof window === "undefined" ? null : window.location.pathname;
/** Whether the visit opened on this page (a page's first load, not a move inside the site). */
export const openedHere = (path: string): boolean => firstRoute === path && performance.now() < 120_000;

/**
 * The website's first page: the largest picture or text drawn (largest-contentful-paint), recorded once
 * per visit when the tab is hidden or the customer first taps or types (the browser's final answer).
 */
let lcpWatched = false;
export const watchFirstPage = () => {
  if (lcpWatched || typeof PerformanceObserver === "undefined" || !PerformanceObserver.supportedEntryTypes?.includes("largest-contentful-paint")) return;
  lcpWatched = true;
  let last = 0;
  let sent = false;
  const po = new PerformanceObserver((list) => {
    for (const e of list.getEntries()) last = Math.max(last, e.startTime);
  });
  po.observe({ type: "largest-contentful-paint", buffered: true });
  const send = () => {
    if (sent) return;
    sent = true;
    po.disconnect();
    if (last > 0) webTimer.record("first_page", last);
    void analytics.flush();
  };
  addEventListener("pointerdown", send, { once: true, capture: true });
  addEventListener("keydown", send, { once: true, capture: true });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") send();
  });
};

if (typeof window !== "undefined") watchFirstPage();

/** Home ready: the visit opened on Home and every row has its first answer (once per visit). */
let homeDone = false;
export const homeReady = () => {
  if (homeDone || !openedHere("/")) return;
  homeDone = true;
  webTimer.record("home", performance.now());
};
