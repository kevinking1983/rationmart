import type { Json } from "@ration/shared";

import type { Client } from "./client";

export type AnalyticsEventName =
  | "app_open"
  | "search"
  | "product_view"
  | "add_to_cart"
  | "remove_from_cart"
  | "checkout_view"
  | "checkout_started"
  | "checkout_error"
  | "order_placed"
  /** The website's "Get the app" download button (0095); payload.from: popup or top_bar. */
  | "app_download"
  /** speed build (0152): a screen's time (payload: screen, ms, v, net only; no user id is kept on it). */
  | "screen_timing";

export interface AnalyticsEvent {
  event: AnalyticsEventName;
  section?: "ten_min" | "two_day" | "b2b" | null;
  store_id?: string | null;
  product_id?: string | null;
  /** search: what was typed. */
  query?: string | null;
  /** search: products found. */
  results?: number | null;
  /** search: of those, in stock; product_view: units available. */
  available?: number | null;
  /** cart: units after the change; checkout: lines in the cart. */
  quantity?: number | null;
  /** Small extras (checkout_view: the cart lines; checkout_error: the code; order_placed: the order id). */
  payload?: Record<string, unknown> | null;
}

const newSessionId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

/**
 * What shoppers search, see and put in their cart, for the "Unmet customer demand" and "Usage"
 * reports and later forecasting. One instance is one visit (a session, from the app or site
 * opening). Events are queued and sent in batches; failures are dropped silently, so logging never
 * gets in a shopper's way. Nothing here decides anything.
 */
export const createAnalytics = (client: Client, app: "app" | "web") => {
  const session = newSessionId();
  let queue: AnalyticsEvent[] = [];
  let timer: ReturnType<typeof setTimeout> | null = null;
  let searchTimer: ReturnType<typeof setTimeout> | null = null;
  let lastSearch = "";

  const flush = async () => {
    if (timer) clearTimeout(timer);
    timer = null;
    const batch = queue.slice(0, 50);
    queue = queue.slice(50);
    if (!batch.length) return;
    try {
      await client.rpc("log_events", { p_session: session, p_app: app, p_events: batch as unknown as Json });
    } catch {
      // Never surfaces to the shopper.
    }
    if (queue.length) void flush();
  };

  const track = (e: AnalyticsEvent) => {
    queue.push(e);
    if (queue.length >= 20) void flush();
    else if (!timer) timer = setTimeout(() => void flush(), 5000);
  };

  return {
    track,
    flush,
    /**
     * A search, recorded once the shopper settles on it (1.5 s after the results last changed), not
     * on every keystroke. Call it whenever results arrive.
     */
    search: (query: string, results: { available: number }[], ctx: Pick<AnalyticsEvent, "section" | "store_id"> = {}) => {
      const q = query.trim().toLowerCase();
      if (searchTimer) clearTimeout(searchTimer);
      if (q.length < 2) return;
      searchTimer = setTimeout(() => {
        if (q === lastSearch) return;
        lastSearch = q;
        track({ event: "search", query: q, results: results.length, available: results.filter((r) => r.available > 0).length, ...ctx });
      }, 1500);
    },
  };
};

export type Analytics = ReturnType<typeof createAnalytics>;
