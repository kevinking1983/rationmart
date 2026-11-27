import type { FreshItem } from "@ration/api";

/** Small word helpers shared by Home, For you and Cook tonight (warm, short, never pushy). */

/** "Toor Dal, Oil and Rice"; more than `max`: "Toor Dal, Oil, Rice and 2 more". */
export function joinNames(names: readonly string[], max = 3): string {
  const shown = names.slice(0, max);
  const more = names.length - shown.length;
  if (more > 0) return `${shown.join(", ")} and ${more} more`;
  if (shown.length <= 1) return shown[0] ?? "";
  return `${shown.slice(0, -1).join(", ")} and ${shown[shown.length - 1]}`;
}

/** "1 item" / "3 items". */
export const items = (n: number) => `${n} ${n === 1 ? "item" : "items"}`;

/** Paise as rupees without paise ("₹1,240"), for totals in buttons and big numbers. */
export const rupees = (paise: number) => `₹${Math.round(paise / 100).toLocaleString("en-IN")}`;

/** A date (YYYY-MM-DD or ISO) the Indian way: "14 Jan". */
export const shortDate = (day: string) =>
  new Date(day.length === 10 ? `${day}T00:00:00+05:30` : day).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });

/** The meal for this time of day in India: breakfast till 11, lunch till 3, a snack till 6, then dinner. */
export function mealNow(now = new Date()): "breakfast" | "lunch" | "snack" | "dinner" {
  const h = Number(now.toLocaleString("en-US", { hour: "numeric", hour12: false, timeZone: "Asia/Kolkata" })) % 24;
  return h < 11 ? "breakfast" : h < 15 ? "lunch" : h < 18 ? "snack" : "dinner";
}

/**
 * What a fresh item can truly say (0118): loose items are packed for each order; otherwise the day
 * its batch came in, or its best before. Packed goods never say "Packed today".
 */
export const freshWords = (f: Pick<FreshItem, "packed_for_order" | "arrived_today" | "best_before" | "shelf_life">): string | null =>
  f.packed_for_order ? "Packed for your order" : f.arrived_today ? "Came in today" : f.best_before ? `Best before ${shortDate(f.best_before)}` : f.shelf_life;
