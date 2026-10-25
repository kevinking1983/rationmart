import { formatInr, type OrderStatus, type PaymentMethod } from "@ration/shared";

import type { Client } from "./client";

export interface OrderItem {
  id: string;
  product_id: string;
  name: string;
  unit_label: string;
  image_url: string | null;
  quantity: number;
  unit_price: number;
  mrp: number;
  line_total: number;
}

export interface OrderEvent {
  id: string;
  status: OrderStatus;
  note: string | null;
  created_at: string;
}

export interface AddressSnapshot {
  line1: string;
  line2: string | null;
  landmark: string | null;
  city: string;
  pincode: string;
  label: string;
  lat: number;
  lng: number;
  recipient_name?: string | null;
  recipient_phone?: string | null;
}

export interface Order {
  id: string;
  order_number: string;
  user_id: string;
  store_id: string;
  status: OrderStatus;
  payment_method: PaymentMethod;
  subtotal: number;
  discount: number;
  delivery_fee: number;
  handling_fee: number;
  tip: number;
  total: number;
  coupon_code: string | null;
  promised_at: string | null;
  delivered_at: string | null;
  cancelled_at: string | null;
  cancel_reason: string | null;
  rider_id: string | null;
  customer_note: string | null;
  /** ten_min | two_day | b2b */
  channel: string;
  /** 2-day orders: the booked delivery slot. */
  slot_start: string | null;
  slot_end: string | null;
  address_snapshot: AddressSnapshot;
  created_at: string;
  order_items: OrderItem[];
  order_events?: OrderEvent[];
}

export const ORDER_COLUMNS =
  "id, order_number, user_id, store_id, status, payment_method, subtotal, discount, delivery_fee, handling_fee, tip, total, coupon_code, promised_at, delivered_at, cancelled_at, cancel_reason, rider_id, customer_note, channel, slot_start, slot_end, address_snapshot, created_at, order_items(id, product_id, name, unit_label, image_url, quantity, unit_price, mrp, line_total)";

export interface PlaceOrderInput {
  store_id: string;
  address_id: string;
  items: { product_id: string; quantity: number }[];
  payment_method: PaymentMethod;
  coupon_code?: string | null;
  tip?: number;
  note?: string | null;
  /** The total the customer confirmed; the order is refused with PRICE_CHANGED if it differs. */
  expected_total?: number | null;
  /** 2-day orders: the chosen slot's start (from sectionsApi.slots). */
  slot_start?: string | null;
}

export interface RazorpayCheckout {
  key_id: string;
  razorpay_order_id: string;
  amount: number;
  currency: string;
  name: string;
  description: string;
  prefill: { contact?: string };
  theme: { color: string };
}

export interface PlaceOrderResult {
  order_id: string;
  order_number: string;
  status: OrderStatus;
  total: number;
  checkout: RazorpayCheckout | null;
}

export class OrderError extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

const invoke = async <T>(client: Client, name: string, body: Record<string, unknown>, headers?: Record<string, string>): Promise<T> => {
  const { data, error } = await client.functions.invoke<T>(name, { body, headers });
  if (error) {
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.json === "function") {
      try {
        const payload = (await ctx.json()) as { error?: string; message?: string };
        throw new OrderError(payload.error ?? "INTERNAL", payload.message ?? error.message);
      } catch (e) {
        if (e instanceof OrderError) throw e;
      }
    }
    throw new OrderError("INTERNAL", error.message);
  }
  return data as T;
};

export const createOrdersApi = (client: Client) => ({
  place: (input: PlaceOrderInput, idempotencyKey: string) =>
    invoke<PlaceOrderResult>(client, "place-order", { ...input }, { "Idempotency-Key": idempotencyKey }),

  verifyPayment: (input: { order_id: string; razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) =>
    invoke<{ order_id: string; status: OrderStatus }>(client, "verify-payment", { ...input }),

  cancel: (order_id: string, reason?: string) =>
    invoke<{ order_id: string; status: OrderStatus; refund_online: number }>(client, "cancel-order", { order_id, reason }),

  list: async (): Promise<Order[]> => {
    const { data, error } = await client.from("orders").select(ORDER_COLUMNS).order("created_at", { ascending: false }).limit(50);
    if (error) throw error;
    return (data ?? []) as unknown as Order[];
  },

  get: async (id: string): Promise<Order | null> => {
    const { data, error } = await client.from("orders").select(`${ORDER_COLUMNS}, order_events(id, status, note, created_at)`).eq("id", id).maybeSingle();
    if (error) throw error;
    return (data as unknown as Order | null) ?? null;
  },
});

/** The server's total when an order was refused because prices or fees changed, else null. */
export const priceChangedTotal = (e: unknown): number | null =>
  e instanceof OrderError && e.code === "PRICE_CHANGED" && /^\d+$/.test(e.message) ? Number(e.message) : null;

export const describeOrderError = (e: unknown): string => {
  if (e instanceof OrderError) {
    switch (e.code) {
      case "PRICE_CHANGED": {
        const total = priceChangedTotal(e);
        return `Prices have changed since you added these items${total === null ? "" : `: the new total is ${formatInr(total)}`}. Check your cart and place the order again.`;
      }
      case "INVITE_ONLY":
        return "RATION is invite-only right now. Join the waitlist and we will let you know when you can order.";
      case "SECTION_CLOSED":
        return "This section is not taking orders right now. Join the waitlist and we will let you know when it opens.";
      case "SLOT_REQUIRED":
        return "Choose a delivery slot.";
      case "SLOT_UNAVAILABLE":
      case "SLOT_FULL":
        return "That delivery slot is no longer available. Choose another one.";
      case "B2B_NOT_AVAILABLE":
        return "B2B ordering is not open yet.";
      case "PAYMENT_UNAVAILABLE":
        return "Online payment is not available right now. Try again in a few minutes or choose cash on delivery.";
      case "OUT_OF_STOCK":
        return `${e.message} is out of stock. Remove it to continue.`;
      case "NOT_ORDERABLE":
        return `${e.message} is coming soon and can't be ordered yet. Remove it to continue.`;
      case "STORE_CLOSED":
        return "The store is closed right now. Please try again later.";
      case "ADDRESS_NOT_SERVICEABLE":
        return "This address is outside the delivery area of your store.";
      case "COUPON_INVALID":
        return "That coupon code is not valid.";
      case "COUPON_MIN_ORDER":
        return "Your order is below the minimum for this coupon.";
      case "COUPON_ALREADY_USED":
      case "COUPON_EXHAUSTED":
        return "This coupon has already been used.";
      case "COUPON_FIRST_ORDER_ONLY":
        return "This coupon is only for first orders.";
      case "INSUFFICIENT_WALLET":
        return "Your RATION wallet does not have enough balance.";
      case "RAZORPAY_NOT_CONFIGURED":
        return "Online payment is not set up yet. Choose cash on delivery.";
      case "UNAUTHENTICATED":
        return "Please log in again.";
      default:
        return e.message || "Could not place the order.";
    }
  }
  return e instanceof Error ? e.message : "Could not place the order.";
};
