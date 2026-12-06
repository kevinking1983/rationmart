import { createDiscoverApi, createFamilyCartApi, createMessagesApi } from "@ration/api";

import { supabase } from "@/lib/supabase";

/**
 * The Account screen's data (m-account build): savings, the monthly list, the one-tap rating,
 * notification choices and product requests (0118), and the family cart (0122).
 */
export const myAccountApi = createDiscoverApi(supabase);
export const familyCartApi = createFamilyCartApi(supabase);
/** messages build (0186): Account > Messages (read from the server each time; nothing kept on the phone). */
export const messagesApi = createMessagesApi(supabase);

export const accountKeys = {
  summary: (userId: string) => ["account-summary", userId] as const,
  savingsYear: (userId: string) => ["savings", "year", userId] as const,
  lastOrder: (userId: string) => ["last-order-to-rate", userId] as const,
  notifications: (userId: string) => ["notification-prefs", userId] as const,
  requests: (userId: string) => ["product-requests", userId] as const,
  familyCart: (userId: string) => ["family-cart", userId] as const,
  messages: (userId: string) => ["account-messages", userId] as const,
  messagesUnread: (userId: string) => ["account-messages-unread", userId] as const,
};
