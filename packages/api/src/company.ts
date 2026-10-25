import { companyFromDetails, type Company } from "@ration/shared";

import type { Client } from "./client";

export const createCompanyApi = (client: Client) => ({
  /** Company and brand details for legal, about and contact pages (falls back to the built-in values). */
  get: async (brand = "RATION"): Promise<Company> => {
    const { data, error } = await client.rpc("company_details", { p_brand: brand });
    if (error) throw error;
    return companyFromDetails(data);
  },
});
