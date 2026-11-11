import type { CouponRule } from "@ration/shared";

import type { Client } from "./client";

export interface Coupon extends CouponRule {
  id: string;
  title: string;
  description: string | null;
  first_order_only: boolean;
}

export const createCouponsApi = (client: Client) => ({
  list: async (): Promise<Coupon[]> => {
    const now = new Date().toISOString();
    const { data, error } = await client
      .from("coupons")
      .select("id, code, title, description, discount_type, discount_value, max_discount, min_order_amount, first_order_only, total_limit, used_count")
      .eq("is_active", true)
      .or(`starts_at.is.null,starts_at.lte.${now}`)
      .or(`ends_at.is.null,ends_at.gte.${now}`);
    if (error) throw error;
    // Everyone's coupons and the customer's own refund coupons (the database shows no one else's);
    // a coupon used up (a refund coupon once used) is not offered.
    return ((data ?? []) as (Coupon & { total_limit: number | null; used_count: number })[])
      .filter((c) => c.total_limit === null || c.used_count < c.total_limit)
      .map(({ total_limit: _limit, used_count: _used, ...c }) => c);
  },
});
