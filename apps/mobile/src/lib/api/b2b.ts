import { b2bAccessFor, createB2bApi, createB2bOrdersApi, type B2bAccess } from "@ration/api";
import { useQuery } from "@tanstack/react-query";

import { queryKeys } from "@/lib/query";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/stores/auth";

export type { B2bAccess, BusinessProfile, PhotoRequest, Retailer } from "@ration/api";
export { B2B_LOGIN_TEXT, GSTIN_EXAMPLE, GSTIN_PATTERN, businessProfileProblem, describeBusinessError, gstinValid, retailerAsStore, tidyGstin } from "@ration/api";
export const b2bApi = createB2bApi(supabase);
// b2border build (0151): business details, delivery times, standing orders, order again.
export const b2bOrdersApi = createB2bOrdersApi(supabase);
export {
  B2B_BUY_AGAIN_TITLE, B2B_CANCEL_NOTE, BUSINESS_MESSAGES_LINE, BUSINESS_TYPES, BUSINESS_WAITLIST_CONSENT, DAY_LONG, DAY_SHORT, GST_STATES, HALF_HOURS, OPEN_WAITLIST_PRIVACY, STANDING_BILL_PAY_TEXT, STANDING_OFF_NOTE, STANDING_PRICES_NOTE,
  addDays, businessDetailsComplete, businessDetailsProblem, businessJoinedText, businessTypeLabel, clockWords, dateWords, daysWords, deliveryTimeWords,
  describeBusinessDetailsError, describeBusinessWaitlistError, describeStandingError, emptyBusinessDetails, isoDow, istDate, joinOpenWaitlist, listAmount,
  notHereYetText, orderWindowWords, receivingWords, standingDateNote, standingDateOpen, standingListDays, standingNextDates, standingAmountWords, standingBillPayable, standingPatternWords, standingPromise,
  stateName, waitlistPhone, windowChoices, windowWords,
} from "@ration/api";
export type {
  B2bDeliveryTime, BusinessDetails, BusinessType, OpenWaitlistResult, OrderAgain, ReceivingTime, StandingDate, StandingInput, StandingLine, StandingListLine, StandingMine, StandingOrder,
} from "@ration/api";

/** The signed-in customer's business name and GSTIN (B2B orders need one); null when not saved yet. */
export const useBusinessProfile = (enabled = true) => {
  const userId = useAuth((s) => s.session?.user.id ?? "");
  return useQuery({ queryKey: queryKeys.business(userId), queryFn: () => b2bApi.businessProfile(userId), enabled: enabled && !!userId });
};

/**
 * B2B opens only after login and a GSTIN that passes its check character (0099): "login",
 * "business" (ask for the business name and GSTIN), "ok", or "loading" while the profile loads.
 * b2border (0151): and the type of business (b2bAccessFor).
 */
export const useB2bAccess = (): B2bAccess | "loading" => {
  const signedIn = useAuth((s) => s.status === "signed_in");
  const business = useBusinessProfile(signedIn);
  if (signedIn && business.isLoading) return "loading";
  return b2bAccessFor(signedIn, business.data);
};
