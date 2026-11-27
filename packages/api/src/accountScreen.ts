/**
 * The words on the customer's Account screen and its settings (m-account build, wave 2 of the
 * customer redesign; mockup screen 8, Account and settings). The app and the website show the same
 * lines (one design, both places), so they are written once here.
 *
 * Warm, never poking (the owner's rule 3): no countdowns, no "days left", nothing the data cannot back.
 */
import type { Address } from "./addresses";
import type { AccountSummary, CustomerSavings, LastOrderToRate, NotificationPrefs, OffersFrequency, ProductRequestStatus } from "./discover";
import type { AddressKind } from "./forOthers";

const IST = "Asia/Kolkata";

/** "1st", "2nd", "3rd", "4th", "11th", "21st". */
export const ordinalDay = (n: number): string => {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th"}`;
};

/** "ordering with us since March" (with the year when it was not this year, in India time). */
export const orderingSince = (firstOrderAt: string | null | undefined, now: Date = new Date()): string | null => {
  if (!firstOrderAt) return null;
  const at = new Date(firstOrderAt);
  if (Number.isNaN(at.getTime())) return null;
  const year = (d: Date) => d.toLocaleDateString("en-IN", { year: "numeric", timeZone: IST });
  const month = at.toLocaleDateString("en-IN", { month: "long", timeZone: IST });
  return `ordering with us since ${month}${year(at) === year(now) ? "" : ` ${year(at)}`}`;
};

/** The line under the name in the green header: "Madhapur · ordering with us since March". */
export const accountHeaderLine = (area: string | null | undefined, firstOrderAt: string | null | undefined, now: Date = new Date()): string | null => {
  const parts = [area?.trim() || null, orderingSince(firstOrderAt, now)].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
};

/**
 * "You saved this year": the amount (paise) and the line under it, from customer_savings('year');
 * null when nothing was saved (the box hides: never a ₹0 box).
 */
export const savedThisYear = (s: CustomerSavings | null | undefined): { amount: number; line: string } | null => {
  if (!s || !(s.total > 0)) return null;
  const on = s.coupons > 0 || s.combos > 0 ? "on MRP and offers" : "on MRP";
  return { amount: s.total, line: s.orders > 0 ? `${on}, across ${s.orders} ${s.orders === 1 ? "order" : "orders"}` : on };
};

/** "18 items, ready for the 1st": the saved monthly list; null without a plan (or an empty one). */
export const monthlyListLine = (plan: AccountSummary["plan"] | null | undefined): string | null => {
  if (!plan || !(plan.items > 0)) return null;
  const items = `${plan.items} ${plan.items === 1 ? "item" : "items"}`;
  const day = Number(/^\d{4}-\d{2}-(\d{2})/.exec(plan.next_date ?? "")?.[1]);
  return day ? `${items}, ready for the ${ordinalDay(day)}` : `${items}, ready when you are`;
};

/** The one-tap rating card's title: "Your last order: delivered in 9 minutes". */
export const lastOrderLine = (r: Pick<LastOrderToRate, "minutes">): string =>
  r.minutes != null && r.minutes > 0 ? `Your last order: delivered in ${r.minutes} ${r.minutes === 1 ? "minute" : "minutes"}` : "Your last order was delivered";

/** Offers: off, weekly or daily, in the order shown. */
export const OFFERS_CHOICES: { value: OffersFrequency; label: string; hint: string }[] = [
  { value: "off", label: "Off", hint: "No offers" },
  { value: "weekly", label: "Weekly", hint: "Once a week at most" },
  { value: "daily", label: "Daily", hint: "Up to once a day" },
];

/** "Order updates on; offers once a week": the Notifications row's line. */
export const notificationsSummary = (p: Pick<NotificationPrefs, "order_updates" | "offers"> | null | undefined): string | null => {
  if (!p) return null;
  const offers = p.offers === "daily" ? "offers up to once a day" : p.offers === "weekly" ? "offers once a week" : "no offers";
  return `Order updates ${p.order_updates ? "on" : "off"}; ${offers}`;
};

/** A product request's state for the customer. */
export const REQUEST_STATUS_LINE: Record<ProductRequestStatus, string> = {
  open: "Asked. We'll tell you when it arrives",
  added: "It's in! Tap to see it",
  declined: "We couldn't stock this one",
};

// ---------------------------------------------------------------------------------------------
// Addresses by who they are for (0120)
// ---------------------------------------------------------------------------------------------

/** The groups on the Addresses screen, in order. */
export const ADDRESS_GROUPS: { kind: AddressKind; title: string; hint: string }[] = [
  { kind: "mine", title: "Yours", hint: "Where you get your orders" },
  { kind: "family", title: "Your family", hint: "Their address, your payment" },
  { kind: "someone_else", title: "Saved for others", hint: "Friends and others you send to" },
];

/** Saved addresses by kind (one-time addresses for someone else are never listed). */
export const addressesByKind = <A extends Pick<Address, "kind" | "saved">>(list: A[]): Record<AddressKind, A[]> => {
  const out: Record<AddressKind, A[]> = { mine: [], family: [], someone_else: [] };
  for (const a of list) if (a.saved !== false) out[a.kind ?? "mine"].push(a);
  return out;
};

/** The address's title: "Home", "Work", the first line for Other; for family or someone else, who it is for. */
export const addressTitle = (a: Pick<Address, "kind" | "for_name" | "recipient_name" | "label" | "line1">): string => {
  if (a.kind !== "mine" && a.kind) {
    const who = a.for_name?.trim() || a.recipient_name?.trim();
    if (who) return who;
  }
  return a.label === "other" ? a.line1 : a.label.charAt(0).toUpperCase() + a.label.slice(1);
};

/** The address in one line: "Flat 4, MG Road, Hyderabad, 500081". */
export const addressText = (a: Pick<Address, "line1" | "line2" | "city" | "pincode">): string =>
  [a.line1, a.line2, a.city, a.pincode].filter(Boolean).join(", ");

/** Who receives it, for family and someone else: "Receiver: Ravi". Phones are not repeated on lists. */
export const receiverLine = (a: Pick<Address, "kind" | "recipient_name" | "for_name">): string | null => {
  if (a.kind === "mine" || !a.kind) return null;
  const name = a.recipient_name?.trim();
  // Without a family name the receiver's name is already the title.
  if (!name || !a.for_name?.trim() || name === a.for_name.trim()) return null;
  return `Receiver: ${name}`;
};
