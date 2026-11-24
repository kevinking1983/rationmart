/**
 * India days. Every report counts a day in India time, midnight to midnight (decided 24 Nov 2026),
 * whatever time zone the browser or phone is set to. A day is written YYYY-MM-DD, as the database's
 * reports take it (from/to cover whole India days, inclusive).
 *
 * India has one time zone and no summer time, so the day is worked out from the fixed +05:30 offset
 * (this also works on phones whose JavaScript has no time-zone data).
 */
export const INDIA_TIME_ZONE = "Asia/Kolkata";

const INDIA_OFFSET_MS = 5.5 * 3_600_000;
const DAY_MS = 86_400_000;

/** The India day (YYYY-MM-DD) of a moment; now when none is given. */
export const indiaDay = (at: Date | number | string = Date.now()): string =>
  new Date(new Date(at).getTime() + INDIA_OFFSET_MS).toISOString().slice(0, 10);

/** The India day n days before today (0 = today). */
export const indiaDaysAgo = (n: number, now: Date | number = Date.now()): string => indiaDay(new Date(now).getTime() - n * DAY_MS);

/** A day n days after (or before, when negative) a YYYY-MM-DD day. */
export const addDays = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

/** Shows a YYYY-MM-DD India day, e.g. "31 Mar 2025" (pass other date options to change it). */
export const formatIndiaDay = (day: string, options: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" }): string =>
  new Date(`${day.slice(0, 10)}T12:00:00+05:30`).toLocaleDateString("en-IN", { ...options, timeZone: INDIA_TIME_ZONE });
