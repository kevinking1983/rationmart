/**
 * Bill computation shared by the app (cart preview) and mirrored in SQL (place_order).
 * Keep both in sync: the database is the source of truth at checkout.
 *
 * pricing build (0141, review points 3 and 14): the fees and the minimum order come from Console >
 * Pricing and margins (FeeRules, from pricing_fee_rules), no longer from fixed numbers here. The
 * automatic ₹5 handling fee is gone: carry bags are a choice at checkout (ticked by default).
 */
import type { Paise } from "./types";

/** The fallback carry-bag price while a store's rules are loading (the Console's value is the truth). */
export const CARRY_BAG_FEE: Paise = 500;
/** @deprecated The ₹5 handling fee is gone (carry bags by choice): kept for code that still imports it. */
export const HANDLING_FEE: Paise = CARRY_BAG_FEE;
/** The small cart fee app versions before Pricing and margins knew (now a Console value). */
export const SMALL_ORDER_FEE: Paise = 2000;
export const MAX_TIP: Paise = 10000;

/** The three numbers a store carries for app versions from before (stores' columns; the server works them out). */
export interface StoreFees {
  min_order_amount: Paise;
  delivery_fee: Paise;
  free_delivery_above: Paise;
}

/**
 * A store's fees and minimum order (pricing_fee_rules, 0141). 10-minute: a minimum order, a small
 * cart fee below a value, a delivery fee below the free-delivery value, carry bags. 2-day: a minimum
 * (lower in a slot where a van already passes nearby: van_slots), free delivery. B2B: a minimum and
 * a delivery fee (a shop that delivers itself keeps its own), no bags.
 */
export interface FeeRules {
  store_id?: string;
  section: "ten_min" | "two_day" | "b2b";
  min_order: Paise;
  small_cart_fee: Paise;
  small_cart_below: Paise;
  delivery_fee: Paise;
  /** Carts of this or more have free delivery (0: always free). */
  free_delivery_from: Paise;
  bag_fee: Paise;
  /** 2-day: the minimum in a slot where a van already passes near the address. */
  van_min_order: Paise | null;
  /** 2-day: the slots (slot_start) where van_min_order applies, for the address asked about. */
  van_slots: string[];
  self_delivery: boolean;
}

/** Rules from a store's legacy numbers (an answer without pricing_fee_rules): as the server worked them out before. */
export const legacyFeeRules = (store: StoreFees, section: FeeRules["section"] = "ten_min"): FeeRules => ({
  section,
  min_order: section === "b2b" ? store.min_order_amount : 0,
  small_cart_fee: section === "b2b" ? 0 : SMALL_ORDER_FEE,
  small_cart_below: section === "b2b" ? 0 : store.min_order_amount,
  delivery_fee: store.delivery_fee,
  free_delivery_from: store.free_delivery_above,
  bag_fee: section === "b2b" ? 0 : CARRY_BAG_FEE,
  van_min_order: null,
  van_slots: [],
  self_delivery: false,
});

const isRules = (r: FeeRules | StoreFees): r is FeeRules => (r as FeeRules).min_order !== undefined && (r as FeeRules).small_cart_below !== undefined;

/** Whether a slot is one of the van-nearby slots (times compared as instants, whatever the zone written). */
export const isVanSlot = (rules: Pick<FeeRules, "van_slots">, slotStart: string | null | undefined): boolean => {
  if (!slotStart) return false;
  const t = Date.parse(slotStart);
  return rules.van_slots.some((s) => Date.parse(s) === t);
};

/** The minimum order for this cart: the lower van-nearby minimum in such a 2-day slot. */
export const minimumOrder = (rules: FeeRules, slotStart?: string | null): Paise =>
  rules.van_min_order !== null && isVanSlot(rules, slotStart) ? Math.min(rules.min_order, rules.van_min_order) : rules.min_order;

/** The delivery fee before a coupon (free from free_delivery_from). */
export const deliveryFeeFor = (subtotal: Paise, rules: Pick<FeeRules, "delivery_fee" | "free_delivery_from">): Paise =>
  subtotal >= rules.free_delivery_from ? 0 : rules.delivery_fee;

/** The small cart fee (below small_cart_below). */
export const smallCartFeeFor = (subtotal: Paise, rules: Pick<FeeRules, "small_cart_fee" | "small_cart_below">): Paise =>
  subtotal > 0 && subtotal < rules.small_cart_below ? rules.small_cart_fee : 0;

export interface CouponRule {
  code: string;
  discount_type: "flat" | "percent" | "free_delivery";
  discount_value: Paise; // percent uses whole numbers (10 = 10%)
  max_discount: Paise | null;
  min_order_amount: Paise;
}

export interface Bill {
  subtotal: Paise;
  mrp_total: Paise;
  item_savings: Paise;
  discount: Paise;
  delivery_fee: Paise;
  small_order_fee: Paise;
  /** Carry bags (0 when unticked). */
  bag_fee: Paise;
  carry_bags: boolean;
  /** Always 0 now (the old ₹5 handling fee); kept so older screens still add up. */
  handling_fee: Paise;
  tip: Paise;
  total: Paise;
  coupon_code: string | null;
  coupon_error: string | null;
  /** The minimum order for this cart, and how much more it needs (0 when it is reached). */
  min_order: Paise;
  short_of_minimum: Paise;
}

export const couponDiscount = (subtotal: Paise, deliveryFee: Paise, c: CouponRule | null): { discount: Paise; freeDelivery: boolean; error: string | null } => {
  if (!c) return { discount: 0, freeDelivery: false, error: null };
  if (subtotal < c.min_order_amount) {
    return { discount: 0, freeDelivery: false, error: `Add items worth ₹${Math.ceil((c.min_order_amount - subtotal) / 100)} more to use ${c.code}` };
  }
  if (c.discount_type === "free_delivery") return { discount: deliveryFee, freeDelivery: true, error: null };
  // max_discount caps percentage coupons only, as in place_order.
  let discount = c.discount_type === "flat" ? c.discount_value : Math.floor((subtotal * c.discount_value) / 100);
  if (c.discount_type === "percent" && c.max_discount !== null) discount = Math.min(discount, c.max_discount);
  return { discount: Math.min(discount, subtotal), freeDelivery: false, error: null };
};

export interface BillOptions {
  /** Carry bags (ticked by default). */
  carryBags?: boolean;
  /** 2-day: the slot chosen (the van-nearby minimum). */
  slotStart?: string | null;
}

export const computeBill = (
  lines: { price: Paise; mrp: Paise; quantity: number }[],
  fees: FeeRules | StoreFees,
  coupon: CouponRule | null,
  tip: Paise = 0,
  opts: BillOptions = {},
): Bill => {
  const rules = isRules(fees) ? fees : legacyFeeRules(fees);
  const carry_bags = opts.carryBags ?? true;
  const subtotal = lines.reduce((n, l) => n + l.price * l.quantity, 0);
  const mrp_total = lines.reduce((n, l) => n + l.mrp * l.quantity, 0);
  const baseDelivery = deliveryFeeFor(subtotal, rules);
  const small_order_fee = smallCartFeeFor(subtotal, rules);
  const { discount, freeDelivery, error } = couponDiscount(subtotal, baseDelivery, coupon);
  const delivery_fee = freeDelivery ? 0 : baseDelivery;
  const applied = freeDelivery ? 0 : discount;
  const bag_fee = subtotal > 0 && carry_bags ? rules.bag_fee : 0;
  const safeTip = Math.max(0, Math.min(tip, MAX_TIP));
  const total = Math.max(0, subtotal - applied) + delivery_fee + small_order_fee + bag_fee + safeTip;
  const min_order = minimumOrder(rules, opts.slotStart);
  return {
    subtotal,
    mrp_total,
    item_savings: mrp_total - subtotal,
    discount: freeDelivery ? baseDelivery : applied,
    delivery_fee,
    small_order_fee,
    bag_fee,
    carry_bags,
    handling_fee: 0,
    tip: safeTip,
    total,
    coupon_code: coupon && !error ? coupon.code : null,
    coupon_error: error,
    min_order,
    short_of_minimum: Math.max(0, min_order - subtotal),
  };
};

/**
 * B2B bill (mirrors b2b_place_order / recompute_order_totals): items at the retailer's prices plus
 * the delivery fee (Pricing and margins for our own deliveries; a shop that delivers itself keeps
 * its own). No coupon, bags, small cart fee or tip. Below the minimum, coupon_error says so.
 */
export const computeB2bBill = (lines: { price: Paise; mrp: Paise; quantity: number }[], fees: FeeRules | StoreFees): Bill => {
  const rules = isRules(fees) ? fees : legacyFeeRules(fees, "b2b");
  const subtotal = lines.reduce((n, l) => n + l.price * l.quantity, 0);
  const mrp_total = lines.reduce((n, l) => n + l.mrp * l.quantity, 0);
  const delivery_fee = deliveryFeeFor(subtotal, rules);
  return {
    subtotal,
    mrp_total,
    item_savings: mrp_total - subtotal,
    discount: 0,
    delivery_fee,
    small_order_fee: 0,
    bag_fee: 0,
    carry_bags: false,
    handling_fee: 0,
    tip: 0,
    total: subtotal + delivery_fee,
    coupon_code: null,
    coupon_error: subtotal < rules.min_order ? `Minimum order is ₹${Math.ceil(rules.min_order / 100)}` : null,
    min_order: rules.min_order,
    short_of_minimum: Math.max(0, rules.min_order - subtotal),
  };
};
