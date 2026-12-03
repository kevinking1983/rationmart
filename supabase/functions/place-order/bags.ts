/**
 * Carry bags (0141): the checkout sends true or false; app versions from before the choice send
 * nothing, which reaches place_order as null (the server gives bags then, matching their ₹5
 * handling fee). Anything else counts as not sent.
 */
export const carryBagsParam = (v: unknown): boolean | null => (typeof v === "boolean" ? v : null);
