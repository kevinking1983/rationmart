import { COMPANY, companyFromDetails, type Company } from "@ration/shared";

import { env } from "./env";

/**
 * Company details for server-rendered pages, from public.company_details() and refreshed hourly.
 * Falls back to the built-in values when the database cannot be reached (for example at build time in CI).
 */
export const getCompany = async (): Promise<Company> => {
  try {
    const res = await fetch(`${env.supabaseUrl}/rest/v1/rpc/company_details`, {
      method: "POST",
      headers: { apikey: env.supabaseAnonKey, Authorization: `Bearer ${env.supabaseAnonKey}`, "Content-Type": "application/json" },
      body: "{}",
      next: { revalidate: 3600 },
      signal: AbortSignal.timeout(5000),
    });
    return res.ok ? companyFromDetails(await res.json()) : COMPANY;
  } catch {
    return COMPANY;
  }
};
