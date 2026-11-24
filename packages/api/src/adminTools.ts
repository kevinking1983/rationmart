import type { Json } from "@ration/shared";

import type { Client } from "./client";

/** The Console's settings (Business Console > Settings). */
export interface AdminSettings {
  /** 10-minute and 2-day: the freshness promise is shown and picking keeps it. */
  freshness_promise: boolean;
}

export interface UnmetDemandReport {
  days: number;
  /** Searches that found nothing, or nothing in stock (most frequent first). */
  searches: { query: string; times: number; people: number; no_results: number; last_at: string }[];
  /** Items viewed while out of stock, and how long items were out. */
  items: { store_id: string; store: string; product_id: string; item_code: string | null; name: string; unit_label: string; views_while_out: number; people: number; hours_out: number; out_now: boolean; notify_me?: number }[];
  /** "Notify me when back" taps in the period (product pages and the assistant). */
  notify_me?: number;
  /** People who opened their cart, and how many placed an order within two hours. */
  checkouts: { started: number; ordered: number };
  checkout_errors: { code: string; times: number }[];
  /** People asking to be told when an area they are in is served. */
  waitlist: number;
  /** "Tell me when you deliver here" sign-ups from places no store serves (0084). */
  area_waitlist?: number;
}

const ok = async <T>(p: PromiseLike<{ data: T | null; error: unknown }>): Promise<T> => {
  const { data, error } = await p;
  if (error) throw error;
  return data as T;
};

/** Admin-only: the Console's settings and the unmet-demand report. */
export const createAdminToolsApi = (client: Client) => ({
  settings: {
    get: async (): Promise<AdminSettings> => (await ok(client.rpc("admin_settings_get"))) as unknown as AdminSettings,
    set: async (patch: Partial<AdminSettings>): Promise<AdminSettings> =>
      (await ok(client.rpc("admin_settings_set", { p_settings: patch as Json }))) as unknown as AdminSettings,
  },

  reports: {
    /** What customers wanted but could not buy, over the last `days` days (optionally one location). */
    unmetDemand: async (days: number, storeId?: string | null): Promise<UnmetDemandReport> =>
      (await ok(client.rpc("admin_unmet_demand", { p_days: days, p_store_id: storeId ?? undefined }))) as unknown as UnmetDemandReport,
  },
});
