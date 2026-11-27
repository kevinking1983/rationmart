import type { FamilyAddress } from "@ration/api";

import type { Address } from "@/lib/api/addresses";
import type { DeliveryLocation } from "@/stores/location";

import { firstNameOf } from "../cart/checkoutRules";
import type { ReceiverPoint } from "./who";

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The header's name for a saved address: "Home", "Amma & Nanna", "For Ravi". */
export const placeLabel = (a: Pick<Address, "label" | "line1" | "kind" | "for_name" | "recipient_name">): string =>
  a.kind === "family" ? (a.for_name?.trim() || a.recipient_name?.trim() || "Family")
    : a.kind === "someone_else" ? `For ${firstNameOf(a.recipient_name) ?? "someone else"}`
      : a.label === "other" ? a.line1 : cap(a.label);

/** A saved address as the delivery location (the store serving it is looked up by setLocation). */
export const locationOfAddress = (a: Address): DeliveryLocation => ({
  lat: a.lat,
  lng: a.lng,
  label: placeLabel(a),
  line1: [a.line1, a.line2].filter(Boolean).join(", "),
  city: a.city,
  state: a.state,
  pincode: a.pincode,
  addressId: a.id,
  addressLabel: a.label,
});

/** A family address (my_family_addresses) as the delivery location. */
export const locationOfFamily = (a: FamilyAddress): DeliveryLocation => ({
  lat: a.lat,
  lng: a.lng,
  label: a.for_name,
  line1: [a.line1, a.line2].filter(Boolean).join(", "),
  city: a.city,
  state: "",
  pincode: a.pincode,
  addressId: a.id,
  addressLabel: "other",
});

/** The one-time receiver's point as the delivery location (no saved address yet: made at Place order). */
export const locationOfReceiver = (name: string, p: ReceiverPoint): DeliveryLocation => ({
  lat: p.lat,
  lng: p.lng,
  label: `For ${firstNameOf(name) ?? name}`,
  line1: [p.house, p.area].filter(Boolean).join(", "),
  city: p.city,
  state: p.state,
  pincode: p.pincode,
});

/** "Kukatpally" or the city: the short place under a name in the sheet. */
export const shortPlace = (a: { line2?: string | null; line1: string; city: string }): string => {
  const area = (a.line2 ?? "").split(",")[0]?.trim();
  return area || a.city || a.line1;
};
