import { createB2bApi } from "@ration/api";
import { useQuery } from "@tanstack/react-query";

import { queryKeys } from "@/lib/query";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/stores/auth";

export type { BusinessProfile, PhotoRequest, Retailer } from "@ration/api";
export { GSTIN_PATTERN, retailerAsStore } from "@ration/api";
export const b2bApi = createB2bApi(supabase);

/** The signed-in customer's business name and GSTIN (B2B orders need one); null when not saved yet. */
export const useBusinessProfile = (enabled = true) => {
  const userId = useAuth((s) => s.session?.user.id ?? "");
  return useQuery({ queryKey: queryKeys.business(userId), queryFn: () => b2bApi.businessProfile(userId), enabled: enabled && !!userId });
};
