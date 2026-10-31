import { createLaunchApi, createRiderApi, createTrackingApi } from "@ration/api";

import { supabase } from "@/lib/supabase";

export const riderApi = createRiderApi(supabase);
export const trackingApi = createTrackingApi(supabase);
export { RIDER_CAN_DECLINE, RIDER_NEXT, describeRiderError } from "@ration/api";
/** "Please update": the delivery app's version settings. */
export const launchApi = createLaunchApi(supabase);
export { updateNeed, type AppStatus } from "@ration/api";
