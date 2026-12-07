import { formatInr, type OrderStatus, type PaymentMethod } from "@ration/shared";

import { refundSplitText } from "./bill";
import { sessionUserId, type Client } from "./client";
import { errorMessage } from "./errors";
import { timeLabel } from "./storeControl";
import { ridersPaused, ridersPausedText } from "./stores";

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
  /** Set while a retailer's changes wait for the customer: the quantity originally ordered. */
  original_quantity?: number | null;
  change?: "reduced" | "removed" | "substitute" | null;
  substitute_for?: string | null;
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
  /** Who the address is for (0120); missing on orders before it. */
  kind?: "mine" | "family" | "someone_else";
  for_name?: string | null;
  location_request_id?: string | null;
  /** heavy build (0150): the floor and the lift; missing on orders before and on addresses saved before. */
  floor?: number | null;
  lift?: boolean | null;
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
  /** B2B: the buyer's business name and GSTIN at order time (b2border, 0151: and the rest of the business form). */
  business_snapshot?: {
    business_name: string;
    gstin: string | null;
    legal_name?: string | null;
    business_type?: string | null;
    billing?: { line: string | null; city: string | null; pincode: string | null } | null;
    state_code?: string | null;
    receiving_days?: number[] | null;
    receiving_times?: { from: string; to: string }[] | null;
  } | null;
  /** b2border (0151): B2B, the chosen delivery time inside the receiving hours. */
  deliver_from?: string | null;
  deliver_to?: string | null;
  /** b2border (0151): made from a standing order. */
  standing_order_id?: string | null;
  /** standing build (0173): the total when made at the cut-off, an estimate; the bill is made as it leaves the shop. */
  standing_estimate?: number | null;
  /** standing build (0173): when its bill was made (at the prices as it left); null while still an estimate. */
  standing_billed_at?: string | null;
  /** standing build (0173): a prepaid standing order, paid online once billed, or at the door. */
  standing_prepaid?: boolean | null;
  /** Deadline for the next step (retailer confirmation, customer review, payment). */
  respond_by?: string | null;
  /** B2B photo order billed by total: the retailer's own bill, in the order-photos bucket. */
  bill_photo_path?: string | null;
  /** What the RATION wallet pays of the order now (0089); the rest is paid online or on delivery. */
  wallet_paid?: number;
  /** twoday (0194): a redelivery fee added to the order (in its delivery fee and total), collected at the door. */
  redelivery_fee?: number;
  photo_request_id?: string | null;
  /** Who the order is for (0120): from the address's kind. */
  for_whom?: "me" | "family" | "someone_else";
  address_snapshot: AddressSnapshot;
  created_at: string;
  order_items: OrderItem[];
  order_events?: OrderEvent[];
}

export const ORDER_COLUMNS =
  "id, order_number, user_id, store_id, status, payment_method, subtotal, discount, delivery_fee, handling_fee, tip, total, coupon_code, promised_at, delivered_at, cancelled_at, cancel_reason, rider_id, customer_note, channel, slot_start, slot_end, business_snapshot, deliver_from, deliver_to, standing_order_id, standing_estimate, standing_billed_at, standing_prepaid, respond_by, bill_photo_path, photo_request_id, wallet_paid, redelivery_fee, for_whom, address_snapshot, created_at, order_items(id, product_id, name, unit_label, image_url, quantity, unit_price, mrp, line_total, original_quantity, change, substitute_for)";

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
  /** "b2b" sends the order to the retailer to confirm (b2b_place_order). */
  section?: "ten_min" | "two_day" | "b2b";
  /** The RATION wallet pays what it can and payment_method pays the rest (0089; B2B too since 0151). */
  use_wallet?: boolean;
  /** b2border (0151): B2B, the chosen delivery time's start (b2bOrders deliveryTimes). */
  deliver_from?: string | null;
  /** pricing build (0141): carry bags (ticked by default; left out by older apps, which means bags). */
  carry_bags?: boolean;
}

export interface RazorpayCheckout {
  /** Missing on answers from before Cashfree: Razorpay. */
  provider?: "razorpay";
  key_id: string;
  razorpay_order_id: string;
  amount: number;
  currency: string;
  name: string;
  description: string;
  prefill: { contact?: string };
  theme: { color: string };
}

/** Cashfree's checkout: the payment session the website opens, or the website's payment page the app opens. */
export interface CashfreeCheckout {
  provider: "cashfree";
  cf_order_id: string;
  payment_session_id: string;
  mode: "sandbox" | "production";
  /** The website's payment page for the app (null when the server has no website address). */
  hosted_url: string | null;
  amount: number;
  order_number: string;
  /** checkout build (point 133): Cashfree's UPI intent link, when asked for with upiLink (null: none given). */
  upi_link?: string | null;
}

export type PaymentCheckout = RazorpayCheckout | CashfreeCheckout;

export const isCashfree = (c: PaymentCheckout): c is CashfreeCheckout => c.provider === "cashfree";

export interface PlaceOrderResult {
  order_id: string;
  order_number: string;
  status: OrderStatus;
  total: number;
  /** How the rest is paid; "ration_wallet" when the wallet covered everything. */
  payment_method?: PaymentMethod;
  /** Paise the RATION wallet paid. */
  wallet_paid?: number;
  /** Paise still to pay online or on delivery. */
  to_pay?: number;
  checkout: PaymentCheckout | null;
}

/**
 * The RATION wallet plus another way to pay (0089): the wallet pays what it can, the rest is paid
 * online or on delivery. covers: the wallet pays it all (a wallet order, nothing else to choose).
 */
export const walletSplit = (total: number, balance: number, useWallet: boolean): { wallet: number; rest: number; covers: boolean } => {
  const wallet = useWallet ? Math.max(0, Math.min(balance, total)) : 0;
  return { wallet, rest: total - wallet, covers: total > 0 && wallet >= total };
};

/** What is still to pay on an order (online, or to the delivery partner): the total less the wallet's part. */
export const amountDue = (o: Pick<Order, "total"> & { wallet_paid?: number | null }): number => Math.max(0, o.total - (o.wallet_paid ?? 0));

/** What checkout may offer, from the server's own settings (payment-options). */
export interface PaymentOptions {
  online: boolean;
  provider: "cashfree" | "razorpay" | null;
  /** UPI first; cards and netbanking under "More ways to pay". */
  methods: ("upi" | "card" | "netbanking")[];
  /** The app can pay online (Razorpay's SDK, or Cashfree through the website's payment page). */
  app: boolean;
  /** Cash on delivery for 10-minute and 2-day orders (Console > Settings > Payment options; 0087). */
  cod: boolean;
}

export const NO_ONLINE_PAYMENTS: PaymentOptions = { online: false, provider: null, methods: [], app: false, cod: true };

/** Shown after a payment that failed or was cancelled. */
export const PAYMENT_FAILED_MESSAGE = "Payment did not go through. Try another UPI app or card.";
/** Shown when the order is saved but the payment is not confirmed yet: never place it again. */
export class PaymentFailedError extends Error {
  /** walletBack: paise of the RATION wallet that went back to it when the order closed (0089). */
  constructor(public walletBack = 0) {
    super(walletBack > 0 ? `${PAYMENT_FAILED_MESSAGE} The ${formatInr(walletBack)} from your RationMart wallet is back in your wallet.` : PAYMENT_FAILED_MESSAGE);
  }
}
export const PAYMENT_CHECKING_MESSAGE =
  "Your order is saved, but we could not confirm the payment yet. If money was taken it will show as paid shortly; otherwise you can pay from the order page. Do not place the order again.";

/** What happened in the gateway's checkout, as the website or app saw it. */
export type SheetResult =
  | { kind: "razorpay_success"; razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }
  /** The customer closed the checkout (Razorpay) without paying. */
  | { kind: "closed" }
  /** Cashfree's checkout closed: the server says what happened. */
  | { kind: "cashfree_done" }
  /** Something went wrong and we cannot tell whether money was taken. */
  | { kind: "error" };

/** paid: the order is placed. failed: nothing was taken and the order is closed, so the customer may try again. checking: do not place again. */
export type PaymentOutcome = "paid" | "failed" | "checking";

export interface OrderAdjustment {
  id: string;
  kind: "short_pick" | "cheaper_substitute";
  item_name: string;
  amount: number;
  destination: "original" | "wallet";
  /**
   * To the original payment: the part of amount that went back to the RATION wallet because it
   * came from there (the refund was bigger than what the online payment still held, 0093).
   */
  to_wallet?: number;
  /** "₹80 refunded: Amul Butter was out of stock" */
  note: string;
  created_at: string;
}

/** Where a short pick's money went, in one line: "To your RATION wallet.", or both parts when it split (0093). */
export const adjustmentWhere = (a: Pick<OrderAdjustment, "amount" | "destination" | "to_wallet">, method: PaymentMethod | null | undefined): string =>
  a.destination === "wallet" ? "To your RationMart wallet."
    : a.to_wallet && a.to_wallet > 0 ? `${refundSplitText(a.amount - a.to_wallet, method, a.to_wallet)}.`
      : "To your original payment.";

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

  verifyPayment: (input: { order_id: string; razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string } | { order_id: string; provider: "cashfree" }) =>
    invoke<{ order_id: string; status: OrderStatus; payment?: "paid" | "pending" | "failed" | "none" }>(client, "verify-payment", { ...input }),

  /** Whether online payment is offered: the server answers from its own keys, not the build. */
  paymentOptions: async (): Promise<PaymentOptions> => {
    try {
      return { ...NO_ONLINE_PAYMENTS, ...(await invoke<PaymentOptions>(client, "payment-options", {})) };
    } catch {
      return NO_ONLINE_PAYMENTS;
    }
  },

  /** Online payment for an order waiting for it (B2B after confirmation, an accepted photo bill). */
  pay: (order_id: string) => invoke<PlaceOrderResult>(client, "pay-order", { order_id }),

  /**
   * checkout build (point 133): the UPI intent link for an order waiting for payment through Cashfree
   * (the same Cashfree order and session as its checkout), or null when Cashfree gives none.
   */
  upiLink: async (order_id: string): Promise<string | null> => {
    try {
      const r = await invoke<PlaceOrderResult>(client, "pay-order", { order_id, upi_intent: true });
      const c = r.checkout;
      return c && isCashfree(c) && typeof c.upi_link === "string" ? c.upi_link : null;
    } catch {
      return null;
    }
  },

  /** Accept or decline a retailer's changes or a bill built from a photo. */
  respond: async (orderId: string, accept: boolean, paymentMethod?: PaymentMethod): Promise<OrderStatus> => {
    const { data, error } = await client.rpc("respond_to_proposal", { p_order_id: orderId, p_accept: accept, p_payment_method: paymentMethod });
    if (error) throw new OrderError(error.message.split(":")[0], error.message);
    return data as OrderStatus;
  },

  /**
   * Once ordered is ordered: customers cannot cancel an order. This only closes an order whose
   * online payment never completed (the payment sheet was cancelled or failed at checkout), so its
   * stock is free again at once; anything else is refused (ORDER_CANNOT_BE_CANCELLED).
   */
  closeUnpaid: (order_id: string, reason: "Payment cancelled" | "Payment failed") =>
    invoke<{ order_id: string; status: OrderStatus; refund_online: number; refund_wallet?: number }>(client, "cancel-order", { order_id, reason }),

  /** Money given back on the order without a ticket: short picks and cheaper replacements. */
  adjustments: async (orderId: string): Promise<OrderAdjustment[]> => {
    const { data, error } = await (client as unknown as { from: (t: string) => { select: (c: string) => { eq: (k: string, v: string) => { order: (c: string) => PromiseLike<{ data: unknown; error: unknown }> } } } })
      .from("order_adjustments").select("id, kind, item_name, amount, destination, to_wallet, note, created_at").eq("order_id", orderId).order("created_at");
    if (error) throw error;
    return (data ?? []) as OrderAdjustment[];
  },

  /** The customer's rating of a delivered order (1 to 5), within 14 days of delivery. */
  rate: async (orderId: string, rating: number, note?: string): Promise<void> => {
    const { error } = await client.rpc("customer_rate_order", { p_order_id: orderId, p_rating: rating, p_note: note ?? undefined });
    if (error) throw new OrderError(error.message.split(":")[0], error.message);
  },
  rating: async (orderId: string): Promise<number | null> => {
    const { data, error } = await client.rpc("customer_order_rating", { p_order_id: orderId });
    if (error) throw error;
    return (data as number | null) ?? null;
  },

  list: async (): Promise<Order[]> => {
    const uid = await sessionUserId(client);
    if (!uid) return [];
    const { data, error } = await client.from("orders").select(ORDER_COLUMNS).eq("user_id", uid).order("created_at", { ascending: false }).limit(50);
    if (error) throw error;
    return asPlaced(client, (data ?? []) as unknown as Order[]);
  },

  get: async (id: string): Promise<Order | null> => {
    const { data, error } = await client.from("orders").select(`${ORDER_COLUMNS}, order_events(id, status, note, created_at)`).eq("id", id).maybeSingle();
    if (error) throw error;
    if (!data) return null;
    return (await asPlaced(client, [data as unknown as Order]))[0];
  },
});

/**
 * Orders changed through a customer service ticket (before tickets stopped changing orders) keep,
 * for the customer, the items and amounts they placed (order_customer_copies).
 */
const asPlaced = async (client: Client, orders: Order[]): Promise<Order[]> => {
  if (!orders.length) return orders;
  const { data, error } = await client.from("order_customer_copies").select("order_id, snapshot").in("order_id", orders.map((o) => o.id));
  if (error || !data?.length) return orders;
  const copies = new Map(data.map((c) => [c.order_id, c.snapshot as unknown as { order: Partial<Order>; items: Order["order_items"] }]));
  return orders.map((o) => {
    const c = copies.get(o.id);
    if (!c) return o;
    const money = { subtotal: c.order.subtotal, discount: c.order.discount, delivery_fee: c.order.delivery_fee, handling_fee: c.order.handling_fee, tip: c.order.tip, total: c.order.total };
    return { ...o, ...Object.fromEntries(Object.entries(money).filter(([, v]) => v !== undefined)), order_items: c.items ?? o.order_items };
  });
};

/** The server's total when an order was refused because prices or fees changed, else null. */
export const priceChangedTotal = (e: unknown): number | null =>
  e instanceof OrderError && e.code === "PRICE_CHANGED" && /^\d+$/.test(e.message) ? Number(e.message) : null;

export const describeOrderError = (e: unknown): string => {
  // The launch event: ordering is closed (also from database calls such as a photo list).
  if ((e instanceof OrderError && e.code === "ORDERING_PAUSED") || errorMessage(e).startsWith("ORDERING_PAUSED")) return "Ordering is not open yet.";
  // Open dues (0073), also from database calls such as a photo list or accepting a bill.
  if (!(e instanceof OrderError) && errorMessage(e).startsWith("COD_BLOCKED_DUES")) return "Cash on delivery is off until your dues are paid. Pay them in Account > Dues, or pay online.";
  // Outside the store's opening hours (0066): "STORE_CLOSED_HOURS:07:00", or the code with the time as the message.
  const hours = (e instanceof OrderError && e.code === "STORE_CLOSED_HOURS" ? `STORE_CLOSED_HOURS:${e.message}` : errorMessage(e)).match(/^STORE_CLOSED_HOURS:\s*(\d{1,2}:\d{2})/);
  if (hours) return `Closed, opens at ${timeLabel(hours[1])}. Your cart is saved: order then.`;
  if (!(e instanceof OrderError) && errorMessage(e).startsWith("STORE_CLOSED")) return "Closed for now. Your cart is saved: please try again later.";
  // New 10-minute orders paused by the busy rule (0081): "RIDERS_BUSY:10", or the code with the minutes as the message.
  const busy = ridersPaused(e);
  if (busy) return ridersPausedText(busy);
  if (e instanceof OrderError) {
    switch (e.code) {
      case "ORDER_CANNOT_BE_CANCELLED":
        return "A placed order cannot be cancelled. If something is wrong with it, get help from the order page.";
      case "ORDER_NOT_DELIVERED":
        return "You can rate an order once it is delivered.";
      case "RATING_CLOSED":
        return "Orders can be rated within 14 days of delivery.";
      case "PRICE_CHANGED": {
        const total = priceChangedTotal(e);
        return `Prices have changed since you added these items${total === null ? "" : `: the new total is ${formatInr(total)}`}. Check your cart and place the order again.`;
      }
      case "INVITE_ONLY":
        return "RationMart is invite-only right now. Join the waitlist and we will let you know when you can order.";
      case "SECTION_CLOSED":
        return "This section is not taking orders right now. Join the waitlist and we will let you know when it opens.";
      // b2border (0151)
      case "DELIVERY_TIME_UNAVAILABLE":
        return "That delivery time is no longer available. Choose another one.";
      case "SLOT_REQUIRED":
        return "Choose a delivery slot.";
      case "SLOT_UNAVAILABLE":
      case "SLOT_FULL":
        return "That delivery slot is no longer available. Choose another one.";
      case "BUSINESS_PROFILE_REQUIRED":
        return "Add your business name and GSTIN before ordering from B2B.";
      case "BUYER_GSTIN_REQUIRED":
        return "Add your GSTIN before ordering from B2B: shops bill B2B orders with GST.";
      case "BUYER_GSTIN_INVALID":
        return "Your saved GSTIN does not look right. Correct it under Your business, then order.";
      case "SHOP_GSTIN_REQUIRED":
        return "This shop cannot take orders until it adds its GSTIN. Choose another shop.";
      case "GSTIN_REQUIRED":
        return "Enter your 15-character GSTIN.";
      case "BELOW_MINIMUM":
        // pricing build (0141): every section has a minimum order now (Pricing and margins).
        return `The minimum order is ${/^\d+$/.test(e.message) ? formatInr(Number(e.message)) : "higher"}. Add more items.`;
      case "COD_BLOCKED_DUES":
        return "Cash on delivery is off until your dues are paid. Pay them in Account > Dues, or pay online.";
      case "PAYMENT_METHOD_NOT_ALLOWED":
        return "That payment method is not available for this order.";
      case "NOT_AWAITING_PAYMENT":
        return "This order is not waiting for payment.";
      case "B2B_NOT_AVAILABLE":
        return "B2B ordering is not open yet.";
      case "PAYMENT_UNAVAILABLE":
        return "Online payment is not available right now. Try again in a few minutes or choose cash on delivery.";
      case "OUT_OF_STOCK":
        return `${e.message} is out of stock. Remove it to continue.`;
      case "NOT_ORDERABLE":
        return `${e.message} is coming soon and can't be ordered yet. Remove it to continue.`;
      case "STORE_CLOSED":
        return "Closed for now. Your cart is saved: please try again later.";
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
      // sources build (0190, point 152): one welcome offer per home (while its switch is On).
      case "WELCOME_USED_AT_HOME":
        return "This welcome offer was already used at this address.";
      case "COUPON_NOT_HERE":
        return "This coupon is not for this order (it is for other stores, areas or customers).";
      case "COD_UNAVAILABLE":
        return "Cash on delivery is not available right now. Please pay online.";
      case "INSUFFICIENT_WALLET":
        return "Your RationMart wallet does not have enough balance.";
      case "WALLET_OFF":
        return "The wallet is not available right now. Please choose another way to pay.";
      case "ORDER_IN_PROGRESS":
        return "Your order is still being placed. Please check Your orders before you try again.";
      case "PAYMENT_PENDING":
        return "Your payment is still being confirmed. Do not pay again: check the order in a few minutes.";
      case "PHONE_REQUIRED":
        return "Add your mobile number to your account to pay online, or choose cash on delivery.";
      case "CASHFREE_NOT_CONFIGURED":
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

/**
 * After a failed Place order: whether the next try is a new order (a new Idempotency-Key). Only when
 * this one was refused or its payment closed; a lost answer (INTERNAL, or no answer at all) and a try
 * still being placed (ORDER_IN_PROGRESS, hunt-customer) keep the key, so trying again gets that same
 * order back instead of a second one.
 */
export const newOrderTry = (e: unknown): boolean =>
  e instanceof PaymentFailedError || (e instanceof OrderError && e.code !== "INTERNAL" && e.code !== "ORDER_IN_PROGRESS");

type OrdersApi = ReturnType<typeof createOrdersApi>;

/**
 * After the gateway's checkout closes: the order is paid, or it failed and is closed (the cart is
 * kept and the customer may try another UPI app or card), or we cannot tell yet ("checking": the
 * order is kept and must never be placed again). The same for the website and the app (audit X-H3).
 * closeOnFailure false (pay-order: B2B, a photo bill): a failed payment leaves the order waiting.
 */
export const settlePayment = async (api: OrdersApi, orderId: string, sheet: SheetResult, opts: { closeOnFailure?: boolean } = {}): Promise<PaymentOutcome> => {
  const close = opts.closeOnFailure ?? true;
  try {
    if (sheet.kind === "razorpay_success") {
      const { kind: _kind, ...fields } = sheet;
      await api.verifyPayment({ order_id: orderId, ...fields });
      return "paid";
    }
    if (sheet.kind === "error") return "checking";
    if (sheet.kind === "cashfree_done") {
      const v = await api.verifyPayment({ order_id: orderId, provider: "cashfree" });
      if (v.payment === "paid" || v.status !== "pending_payment") return "paid";
      if (v.payment === "pending") return "checking";
    }
    // Paying for an order that waits for payment (B2B, a photo bill): it stays open for another try.
    if (!close) return "failed";
    // Nothing was taken: close the order so its stock is free and no second charge can follow. The
    // server asks Cashfree first and places the order instead if a payment went through after all.
    const closed = await api.closeUnpaid(orderId, sheet.kind === "closed" ? "Payment cancelled" : "Payment failed");
    return closed.status === "placed" ? "paid" : "failed";
  } catch {
    return "checking";
  }
};
