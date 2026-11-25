"use client";

import { b2bAccessFor, type B2bAccess } from "@ration/api";
import { useQuery } from "@tanstack/react-query";

import { b2bApi, queryKeys } from "@/lib/api";
import { useAuth } from "@/stores/auth";

/** The signed-in customer's business name and GSTIN (B2B orders need one); null when not saved yet. */
export const useBusinessProfile = (enabled = true) => {
  const userId = useAuth((s) => s.session?.user.id ?? "");
  return useQuery({ queryKey: queryKeys.business(userId), queryFn: () => b2bApi.businessProfile(userId), enabled: enabled && !!userId });
};

/**
 * B2B opens only after login and a GSTIN that passes its check character (0099): "login",
 * "business" (ask for the business name and GSTIN), "ok", or "loading" while the login or the
 * profile loads.
 */
export const useB2bAccess = (): B2bAccess | "loading" => {
  const status = useAuth((s) => s.status);
  const business = useBusinessProfile(status === "signed_in");
  if (status === "loading" || (status === "signed_in" && business.isLoading)) return "loading";
  return b2bAccessFor(status === "signed_in", business.data);
};
