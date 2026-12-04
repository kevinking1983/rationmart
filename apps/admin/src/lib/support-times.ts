/**
 * console build (R77): Settings > Support limits' "sorted within" hours (support_settings.resolution_hours)
 * on the help desk. A ticket still not resolved or closed after that many hours from when it came in
 * is marked on the support inbox.
 */
export const openTooLong = (t: { status: string; created_at: string }, resolutionHours: number | null | undefined, now: number): boolean =>
  !!resolutionHours && resolutionHours > 0 && t.status !== "resolved" && t.status !== "closed" && now - new Date(t.created_at).getTime() > resolutionHours * 3_600_000;
