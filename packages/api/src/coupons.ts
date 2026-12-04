import type { CouponRule } from "@ration/shared";

import type { Client } from "./client";

export interface Coupon extends CouponRule {
  id: string;
  title: string;
  description: string | null;
  first_order_only: boolean;
}

type UntypedRpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
const rpc = (client: Client) => (client as unknown as { rpc: UntypedRpc }).rpc.bind(client);

export const createCouponsApi = (client: Client) => ({
  /**
   * The coupons offered at checkout (0087): listed coupons that reach this customer at this
   * location (dates, uses left, stores, PIN codes, sections, new or returning customers), and the
   * customer's own refund coupons. Private codes are never listed: see lookup.
   * b2bfix: the PIN code is required (the delivery address's, null when there is none): a coupon aimed at PIN
   * codes is never listed or found without it, though place_order takes it with the address's.
   */
  list: async (storeId: string | null, pincode: string | null): Promise<Coupon[]> => {
    const { data, error } = await rpc(client)("customer_coupons", { p_store_id: storeId ?? null, p_pincode: pincode ?? null });
    if (error) throw error;
    return (data ?? []) as Coupon[];
  },

  /** A code the customer typed, private ones too: the coupon when it can be used here, else null. */
  lookup: async (code: string, storeId: string | null, pincode: string | null): Promise<Coupon | null> => {
    const trimmed = code.trim();
    if (trimmed.length < 3) return null;
    const { data, error } = await rpc(client)("coupon_by_code", { p_code: trimmed, p_store_id: storeId ?? null, p_pincode: pincode ?? null });
    if (error) throw error;
    return (data as Coupon | null) ?? null;
  },
});
