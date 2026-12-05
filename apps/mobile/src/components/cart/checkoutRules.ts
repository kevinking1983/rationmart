/**
 * The checkout's small rules (m-checkout build, the Cart and WhoFor mockups), kept free of React and
 * the app's imports so scripts/m-checkout.test.mjs can check them with plain Node. Fixed rules only:
 * nothing here is AI.
 */

/** Delivery instruction tiles (the mockup's). They go to the delivery partner in the order's note. */
export const INSTRUCTIONS = ["Avoid calling", "Don't ring the bell", "Leave at the door", "Pet at home"] as const;
export type Instruction = (typeof INSTRUCTIONS)[number];

/** "Thank your delivery partner": ₹10 / ₹20 / ₹30 (paise), or Other. The whole tip goes to the rider. */
export const TIP_CHOICES = [1000, 2000, 3000] as const;

/** The longest note sent with an order (instructions, the receiver note and anything typed). */
export const NOTE_MAX = 300;

export type FreeDelivery =
  /** The store never charges delivery, or has no free-delivery level: no progress card, just the promise. */
  | { kind: "none" }
  | { kind: "unlocked"; fee: number }
  | { kind: "short"; more: number; progress: number };

/** The free-delivery card: unlocked, or how much more unlocks it (with 0..1 progress). */
export const freeDelivery = (subtotal: number, fees: { delivery_fee: number; free_delivery_above: number }): FreeDelivery => {
  if (fees.delivery_fee <= 0 || fees.free_delivery_above <= 0) return { kind: "none" };
  if (subtotal >= fees.free_delivery_above) return { kind: "unlocked", fee: fees.delivery_fee };
  return { kind: "short", more: fees.free_delivery_above - subtotal, progress: Math.max(0, Math.min(1, subtotal / fees.free_delivery_above)) };
};

/** The order's note for the delivery partner: the ticked tiles, then what was typed, capped. */
export const composeNote = (tiles: readonly string[], typed: string, max = NOTE_MAX): string | null => {
  const parts = [...INSTRUCTIONS.filter((i) => tiles.includes(i)), typed.trim()].filter(Boolean);
  const note = parts.join(". ").slice(0, max).trim();
  return note || null;
};

/** What stops "Deliver to <name>": the first missing piece, in the order the form asks for them. */
export const receiverProblem = (r: { name: string; phoneOk: boolean; hasPoint: boolean; house: string; needsHouse: boolean; forName?: string | null; family?: boolean }): string | null => {
  if (r.family && !(r.forName ?? "").trim() && !r.name.trim()) return "Who is it for? For example, Amma & Nanna.";
  if (!r.family && !r.name.trim()) return "Who receives it? Type their name.";
  if (!r.phoneOk) return "Type their 10-digit mobile number, so the delivery partner can call them.";
  if (!r.hasPoint) return "Where should it go? Ask them for their location, or search or pin it on the map.";
  if (r.needsHouse && !r.house.trim()) return "Add the house, flat or building.";
  return null;
};

/** "Ravi" from "Ravi Kumar"; null for an empty name. */
export const firstNameOf = (name: string | null | undefined): string | null => {
  const f = (name ?? "").trim().split(/\s+/)[0];
  return f ? f : null;
};

/** Two points closer than about a metre are the same place. */
export const sameSpot = (a: { lat: number; lng: number } | null | undefined, b: { lat: number; lng: number } | null | undefined): boolean =>
  !!a && !!b && Math.abs(a.lat - b.lat) < 1e-5 && Math.abs(a.lng - b.lng) < 1e-5;

/**
 * "Pick a replacement, or leave it" for a sold-out line: its other sizes first, then similar items,
 * each once, only what can be ordered now, never the sold-out item itself.
 */
export const replacementPicks = <P extends { id: string; available: number; orderable?: boolean }>(soldOutId: string, sizes: readonly P[], similar: readonly P[], max = 6): P[] => {
  const seen = new Set([soldOutId]);
  const out: P[] = [];
  for (const p of [...sizes, ...similar]) {
    if (seen.has(p.id) || p.available <= 0 || p.orderable === false) continue;
    seen.add(p.id);
    out.push(p);
    if (out.length >= max) break;
  }
  return out;
};

/**
 * "Making sambar? You're 2 items away": the first close dish (dishes_close_to, a fixed rule over
 * what the customer buys) still needing one or two items that are not in the cart yet.
 */
export const dishNudge = <D extends { need: { product_id: string }[] }>(dishes: readonly D[], cartIds: readonly string[]): { dish: D; need: D["need"] } | null => {
  const inCart = new Set(cartIds);
  for (const dish of dishes) {
    const need = dish.need.filter((n) => !inCart.has(n.product_id)) as D["need"];
    if (need.length >= 1 && need.length <= 2) return { dish, need };
  }
  return null;
};

export type PayKey = "upi" | "card" | "netbanking" | "cod";
const PAY_WORD: Record<PayKey, string> = { upi: "UPI", card: "Card", netbanking: "Netbanking", cod: "Cash" };

/** The footer's "PAY USING" line: the wallet, the method, or both. */
export const payLabel = (method: PayKey | null, wallet: { covers: boolean; part: number }): string => {
  if (wallet.covers) return "Wallet";
  if (!method) return "Choose";
  return wallet.part > 0 ? `Wallet + ${PAY_WORD[method]}` : PAY_WORD[method];
};

/** Who the checkout's delivery is for, from the chosen address's kind (and the one-time receiver). */
export const whoLine = (a: { kind?: "mine" | "family" | "someone_else" | null; for_name?: string | null; recipient_name?: string | null } | null, oneTimeName: string | null): { forOther: boolean; text: string } => {
  if (oneTimeName) return { forOther: true, text: `For ${firstNameOf(oneTimeName) ?? oneTimeName}` };
  if (a?.kind === "family") return { forOther: true, text: `For ${(a.for_name ?? "").trim() || firstNameOf(a.recipient_name) || "your family"}` };
  if (a?.kind === "someone_else") return { forOther: true, text: `For ${firstNameOf(a.recipient_name) ?? "someone else"}` };
  return { forOther: false, text: "Me" };
};

/**
 * checkout build (next-level review point 133): "Pay with any UPI app" opens Cashfree's UPI intent link
 * with the phone's own chooser of UPI apps. Android only: there the phone lists every UPI app; an
 * iPhone opens one app of its own choosing (or none), so it keeps Cashfree's page. Separate GPay,
 * PhonePe and Paytm buttons wait for the next store build (the app must see which are installed).
 */
export const upiAppPay = (o: { os: string; provider: "cashfree" | "razorpay" | null; upiOn: boolean }): boolean =>
  o.os === "android" && o.provider === "cashfree" && o.upiOn;
