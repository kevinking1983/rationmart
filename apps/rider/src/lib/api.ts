import { createAccountApi, createAiApi, createCashApi, createAiReportsApi, createDoorApi, createForOthersApi, createLaunchApi, createMorningApi, createOpsApi, createRiderApi, createRiderAppApi, createRiderTabsApi, createTrackingApi, createTwoDayApi } from "@ration/api";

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
/** The rider's own tab (0060): deliveries earned and pending, payments; paid in person by RATION. */
export const tabApi = createRiderTabsApi(supabase);
/** 2-day work (0068): the rider's shifts and, once the plan is released, their stops in order with times. */
export const twoDayApi = createTwoDayApi(supabase);
/** At the door and rider help (0073): arrival, calls, giving up, the delivery code, help numbers and SOS. */
export const doorApi = createDoorApi(supabase);
export { describeDoorError } from "@ration/api";
/** The delivery app (0085): the pool by distance, the accept timer, problems after pickup, history, the rider's notice. */
export const riderAppApi = createRiderAppApi(supabase);
/** Delete my account (0112): the request goes to an admin, who closes it after the last pay. */
export const accountApi = createAccountApi(supabase);
/** Report an AI answer (0112, 0127: the assistant's reading of a voice command, feature rider_assistant). */
export const aiReportsApi = createAiReportsApi(supabase);
/** Orders for family or someone else (0120): who receives it, and who ordered it (call only if the receiver doesn't pick up). */
export const forOthersApi = createForOthersApi(supabase);
/** Morning deliveries (0144, morning build): the rounds, taking and starting one, the photo at each door. */
export const morningApi = createMorningApi(supabase);
/** Rider cash (0171, cash build): confirming each handover the store recorded; being paused above the cash limit. */
export const cashApi = createCashApi(supabase);
