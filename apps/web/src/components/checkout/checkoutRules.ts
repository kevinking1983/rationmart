import type { Bill } from "@ration/shared";

import { normaliseIndianMobile } from "../../lib/phone";

// w-account build: checkout's plain rules (no React), kept apart so scripts/w-account.test.mjs can check
// them: the note the delivery partner sees, what the order saves, and someone else's address.

/** The quick instructions (they go into the note the delivery partner sees on the order). */
export const INSTRUCTIONS = ["Avoid calling", "Don't ring the bell", "Leave at the door", "Pet at home"] as const;
export type Instruction = (typeof INSTRUCTIONS)[number];

/** The order's note: the tiles ticked (in their own order), then anything typed; at most 200 characters, null when empty. */
export const orderNote = (ticked: readonly Instruction[], typed: string): string | null => {
  const parts = [...INSTRUCTIONS.filter((i) => ticked.includes(i)), typed.trim()].filter(Boolean);
  return parts.length ? parts.join(". ").slice(0, 200) : null;
};

/**
 * What the customer saves on this order: MRP, the coupon (a free-delivery coupon's discount is the
 * delivery fee), and the delivery fee waived above the store's free-delivery amount.
 */
export const orderSavings = (bill: Pick<Bill, "item_savings" | "discount" | "delivery_fee">, storeDeliveryFee: number, freeDeliveryCoupon = false): number =>
  bill.item_savings + bill.discount + (bill.delivery_fee === 0 && !freeDeliveryCoupon && storeDeliveryFee > 0 ? storeDeliveryFee : 0);

/** A point on the map with the words the geocoder found for it (lib/maps ResolvedAddress). */
export interface PointWords {
  lat: number;
  lng: number;
  label: string;
  line1: string;
  city: string;
  state: string;
  pincode: string;
}

/**
 * "Someone else" at checkout (0120): the receiver's details stay in the checkout (not an address id),
 * so a one-time address is made fresh for each try at placing the order.
 */
export interface Receiver {
  name: string;
  /** As typed: 10 digits. */
  phone: string;
  /** Where to deliver: from "Ask them" or from search / pin. */
  point: PointWords | null;
  /** House, flat, building. */
  house: string;
  landmark: string;
  /** For the delivery partner (the order's note). */
  note: string;
  /** "Save <name> for next time". */
  save: boolean;
  /** The answered location request (the rider then sees "location shared by <name>"). */
  requestId: string | null;
  requestToken: string | null;
  /** The point came from the receiver. */
  shared: boolean;
  /** leftovers build (0185): the floor (0 ground) and, above it, the lift, as the address forms ask (heavy items). */
  floor: number | null;
  lift: boolean | null;
}

export const EMPTY_RECEIVER: Receiver = { name: "", phone: "", point: null, house: "", landmark: "", note: "", save: true, requestId: null, requestToken: null, shared: false, floor: null, lift: null };

/** What is missing before "Deliver to <name>"; null when ready. */
export const receiverProblem = (r: Receiver): string | null => {
  if (!r.name.trim()) return "Add who receives it.";
  if (!normaliseIndianMobile(r.phone)) return "Add their 10-digit mobile number.";
  if (!r.point) return "Choose where to deliver.";
  if (!r.house.trim()) return "Add the house, flat or building.";
  if (!/^[1-9][0-9]{5}$/.test(r.point.pincode)) return "Add the 6-digit pincode.";
  // leftovers build (0185): the address forms' floor and lift words (packages/api floorFormError).
  if (r.floor == null || !Number.isInteger(r.floor) || r.floor < 0 || r.floor > 30) return "Choose the floor (Ground if it is a house).";
  if (r.floor > 0 && r.lift == null) return "Choose Yes or No for the lift.";
  return null;
};

/** The address fields for addressesApi.create (kind someone_else); call only when receiverProblem is null. */
export const receiverAddress = (r: Receiver) => {
  const p = r.point!;
  return {
    label: "other" as const,
    kind: "someone_else" as const,
    saved: r.save,
    recipient_name: r.name.trim(),
    recipient_phone: `+${normaliseIndianMobile(r.phone)}`,
    line1: r.house.trim(),
    line2: p.line1 || p.label || null,
    landmark: r.landmark.trim() || null,
    city: p.city,
    state: p.state,
    pincode: p.pincode,
    lat: p.lat,
    lng: p.lng,
    is_default: false,
    location_request_id: r.requestId,
    floor: r.floor,
    lift: r.floor != null && r.floor > 0 ? r.lift : null,
  };
};
