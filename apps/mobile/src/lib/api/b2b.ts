import { b2bAccessFor, createB2bApi, type B2bAccess } from "@ration/api";
import { useQuery } from "@tanstack/react-query";

import { queryKeys } from "@/lib/query";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/stores/auth";

export type { B2bAccess, BusinessProfile, PhotoRequest, Retailer } from "@ration/api";
export { B2B_LOGIN_TEXT, GSTIN_EXAMPLE, GSTIN_PATTERN, businessProfileProblem, describeBusinessError, gstinValid, retailerAsStore, tidyGstin } from "@ration/api";
export const b2bApi = createB2bApi(supabase);

/** The signed-in customer's business name and GSTIN (B2B orders need one); null when not saved yet. */
export const useBusinessProfile = (enabled = true) => {
  const userId = useAuth((s) => s.session?.user.id ?? "");
  return useQuery({ queryKey: queryKeys.business(userId), queryFn: () => b2bApi.businessProfile(userId), enabled: enabled && !!userId });
};

/**
 * B2B opens only after login and a GSTIN that passes its check character (0099): "login",
 * "business" (ask for the business name and GSTIN), "ok", or "loading" while the profile loads.
 */
export const useB2bAccess = (): B2bAccess | "loading" => {
  const signedIn = useAuth((s) => s.status === "signed_in");
  const business = useBusinessProfile(signedIn);
  if (signedIn && business.isLoading) return "loading";
  return b2bAccessFor(signedIn, business.data);
};
