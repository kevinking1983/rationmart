/**
 * console build (R77): Settings > Support limits' "sorted within" hours (support_settings.resolution_hours)
 * on the help desk. A ticket still not resolved or closed after that many hours from when it came in
 * is marked on the support inbox.
 */
export const openTooLong = (t: { status: string; created_at: string }, resolutionHours: number | null | undefined, now: number): boolean =>
  !!resolutionHours && resolutionHours > 0 && t.status !== "resolved" && t.status !== "closed" && now - new Date(t.created_at).getTime() > resolutionHours * 3_600_000;

/**
 * rv-ops review: "Needs you today" > support tickets past their first-reply time (core.needs_you_today) counts
 * every ticket not resolved or closed with no reply yet, so its list (the inbox's overdue view) looks in all
 * those statuses, not only the New and open tab: a ticket sent for approval before anyone replied is in both.
 */
export const OVERDUE_STATUSES = ["new", "open", "waiting_customer", "waiting_approval"] as const;

/** Past its first-reply time with no reply yet, and not resolved or closed (as core.needs_you_today). */
export const pastFirstReply = (t: { status: string; first_response_at: string | null; first_response_due: string }, now: number): boolean =>
  !t.first_response_at && t.status !== "resolved" && t.status !== "closed" && new Date(t.first_response_due).getTime() <= now;
