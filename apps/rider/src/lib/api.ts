import { createAiApi, createLaunchApi, createOpsApi, createRiderApi, createTrackingApi } from "@ration/api";

import { supabase } from "@/lib/supabase";

export const riderApi = createRiderApi(supabase);
export const trackingApi = createTrackingApi(supabase);
export { RIDER_CAN_DECLINE, RIDER_NEXT, describeRiderError } from "@ration/api";
/** "Please update": the delivery app's version settings. */
export const launchApi = createLaunchApi(supabase);
export { updateNeed, type AppStatus } from "@ration/api";
/** The rider assistant (0058): next stop, today's cash, commands, the "customer not answering" ticket. */
export const opsApi = createOpsApi(supabase);
/** AI feature switches and decisions on what the AI read (company rule: the rider decides). */
export const aiApi = createAiApi(supabase);
