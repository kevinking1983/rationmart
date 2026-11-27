import { OPENING_SOON_OFF, type OpeningSoon } from "@ration/api";

import { env } from "./env";

/**
 * "Opening soon" for server-rendered pages (the policy pages), from public.opening_soon() (0116),
 * refreshed every five minutes. Off when the database cannot be reached (for example at build time).
 */
export const getOpeningSoon = async (): Promise<OpeningSoon> => {
  try {
    const res = await fetch(`${env.supabaseUrl}/rest/v1/rpc/opening_soon`, {
      method: "POST",
      headers: { apikey: env.supabaseAnonKey, Authorization: `Bearer ${env.supabaseAnonKey}`, "Content-Type": "application/json" },
      body: "{}",
      next: { revalidate: 300 },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return OPENING_SOON_OFF;
    const s = (await res.json()) as Partial<OpeningSoon> | null;
    return { on: s?.on === true, city: s?.city || OPENING_SOON_OFF.city, areas: Array.isArray(s?.areas) ? s.areas.filter((a): a is string => typeof a === "string") : [] };
  } catch {
    return OPENING_SOON_OFF;
  }
};
