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

/**
 * search build (0191, review point 148): where an add to cart came from, sent in the add_to_cart event's payload
 * ({ source }) by the app and the website, so Reports > Search quality can say what search, Home, Mira, dishes and
 * lists bring to the cart. Search: the words as the search recorded them and the result's position (1 = first).
 * Home: the place on Home (a row's or shelf's key). Dish: the dish's name; list: which list. An add from anywhere
 * else (a category, the product page, the cart, buy again) carries no source and counts as "other".
 */
export type AddSource =
  | { from: "search"; query: string; position: number }
  | { from: "home"; place: string }
  | { from: "mira" }
  | { from: "dish"; dish?: string | null }
  | { from: "list"; list?: string | null };

/** The add_to_cart payload for a source: the search words cut and lower-cased as the search event keeps them. */
export const addSourcePayload = (source: AddSource | null | undefined): Record<string, unknown> | null => {
  if (!source) return null;
  if (source.from === "search") {
    const query = source.query.trim().toLowerCase().slice(0, 120);
    const position = Math.max(1, Math.min(9999, Math.round(source.position)));
    return query.length >= 2 && Number.isFinite(position) ? { source: { from: "search", query, position } } : null;
  }
  if (source.from === "home") return { source: { from: "home", place: source.place.slice(0, 40) } };
  if (source.from === "dish") return { source: { from: "dish", ...(source.dish ? { dish: source.dish.slice(0, 60) } : {}) } };
  if (source.from === "list") return { source: { from: "list", ...(source.list ? { list: source.list.slice(0, 40) } : {}) } };
  return { source: { from: "mira" } };
};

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
