"use client";

import { NO_ONLINE_PAYMENTS, PAYMENT_OPTIONS_KEY, PAYMENT_OPTIONS_STALE_MS, isCashfree, type CashfreeCheckout, type PaymentCheckout, type RazorpayCheckout, type SheetResult } from "@ration/api";
import { useQuery } from "@tanstack/react-query";

import { ordersApi } from "./api";
import { env } from "./env";

interface RazorpayInstance {
  open(): void;
  on(event: "payment.failed", handler: (resp: { error: { description?: string } }) => void): void;
}

interface CashfreeInstance {
  checkout(options: { paymentSessionId: string; redirectTarget: "_modal" | "_self" }): Promise<{ error?: { message?: string }; redirect?: boolean; paymentDetails?: unknown }>;
}

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => RazorpayInstance;
    Cashfree?: (options: { mode: "sandbox" | "production" }) => CashfreeInstance;
  }
}

const loadScript = (src: string, ready: () => boolean): Promise<void> =>
  new Promise((resolve, reject) => {
    if (ready()) return resolve();
    const s = document.createElement("script");
    s.src = src;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error(`Could not load ${src}`));
    document.body.appendChild(s);
  });

export const loadCashfree = () => loadScript("https://sdk.cashfree.com/js/v3/cashfree.js", () => !!window.Cashfree);
/** Razorpay's checkout script (the backup gateway); the mock gateway of the open-source stack needs none. */
export const loadRazorpayScript = (): Promise<void> =>
  env.paymentProvider === "mock" ? Promise.resolve() : loadScript("https://checkout.razorpay.com/v1/checkout.js", () => !!window.Razorpay);

export const PENDING_ORDER_KEY = "ration.pendingOrder";
/**
 * Set beside PENDING_ORDER_KEY when the payment is for an order that already waits for it (Pay now on
 * the order page: a B2B order the shop confirmed, an accepted photo bill), not a new checkout: back
 * on /payment/return a failed payment then leaves that order open for another try, and the cart
 * (which holds nothing of it) is left alone (hunt-customer).
 */
export const PENDING_PAY_KEY = "ration.pendingPay";

/** Remembers the order for /payment/return, should the gateway send the customer away. */
const rememberPending = (orderId: string, existing: boolean) => {
  sessionStorage.setItem(PENDING_ORDER_KEY, orderId);
  if (existing) sessionStorage.setItem(PENDING_PAY_KEY, "1");
  else sessionStorage.removeItem(PENDING_PAY_KEY);
};
/** The window closed on this page: the page settles the payment itself, so nothing is left for /payment/return. */
const forgetPending = () => {
  sessionStorage.removeItem(PENDING_ORDER_KEY);
  sessionStorage.removeItem(PENDING_PAY_KEY);
};
/** The app link to go back to after paying on the app's payment page (/pay/cashfree). */
export const APP_RETURN_KEY = "ration.appReturn";

/**
 * Whether checkout offers online payment: the server answers from its own keys. `loading` until the
 * first answer: until then the options are only a placeholder (no online payment), and checkout
 * must not show them as a choice (a choice made on them was redrawn once the answer came).
 */
export const usePaymentOptions = () => {
  // The cart drawer fetches the same query early (checkout build: lib/checkoutReady.ts).
  const q = useQuery({ queryKey: [...PAYMENT_OPTIONS_KEY], queryFn: ordersApi.paymentOptions, staleTime: PAYMENT_OPTIONS_STALE_MS });
  return { ...(q.data ?? NO_ONLINE_PAYMENTS), loading: q.isPending };
};

/** Cashfree's checkout in a window over the page; the server then says whether money was taken. */
const openCashfree = async (orderId: string, checkout: CashfreeCheckout, existing: boolean): Promise<SheetResult> => {
  try {
    await loadCashfree();
    // Kept for /payment/return, should Cashfree send the customer away (some banks and cards).
    rememberPending(orderId, existing);
    await window.Cashfree!({ mode: checkout.mode }).checkout({ paymentSessionId: checkout.payment_session_id, redirectTarget: "_modal" });
  } catch {
    // Whatever happened in the window, the server asks Cashfree.
  }
  // Still on this page: a later return from another payment must not settle this order again.
  forgetPending();
  return { kind: "cashfree_done" };
};

/**
 * Razorpay (the backup gateway). Its window lets the customer retry after a failed attempt, so a
 * failure is not the end: only closing the window is. With the mock gateway (open-source test
 * stack) the browser navigates away and /payment/return finishes.
 */
const openRazorpay = async (orderId: string, checkout: RazorpayCheckout, existing: boolean): Promise<SheetResult> => {
  if (env.paymentProvider === "mock") {
    rememberPending(orderId, existing);
    const redirect = `${window.location.origin}/payment/return`;
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- external mock gateway URL
    window.location.href = `${env.mockGatewayUrl}/checkout?order_id=${encodeURIComponent(checkout.razorpay_order_id)}&redirect=${encodeURIComponent(redirect)}`;
    return new Promise(() => undefined); // navigation takes over
  }
  try {
    await loadRazorpayScript();
  } catch {
    return { kind: "closed" }; // nothing could be paid
  }
  return new Promise((resolve) => {
    const rzp = new window.Razorpay!({
      key: checkout.key_id,
      order_id: checkout.razorpay_order_id,
      amount: checkout.amount,
      currency: checkout.currency,
      name: checkout.name,
      description: checkout.description,
      prefill: checkout.prefill,
      theme: checkout.theme,
      retry: { enabled: true, max_count: 3 },
      handler: (resp: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) => resolve({ kind: "razorpay_success", ...resp }),
      modal: { ondismiss: () => resolve({ kind: "closed" }) },
    });
    rzp.open();
  });
};

/**
 * Opens the gateway's checkout for an order and answers what happened there (never throws).
 * existing: paying an order that already waits for payment (the order page's Pay now).
 */
export const openCheckout = (orderId: string, checkout: PaymentCheckout, opts: { existing?: boolean } = {}): Promise<SheetResult> =>
  isCashfree(checkout) ? openCashfree(orderId, checkout, !!opts.existing) : openRazorpay(orderId, checkout, !!opts.existing);

/**
 * Dues (0073) through Cashfree's window. Not an order, so nothing is kept for /payment/return: the
 * Dues page asks the server afterwards (pay-dues check), and the webhook records it either way.
 */
export const openDuesCheckout = async (checkout: CashfreeCheckout): Promise<void> => {
  try {
    await loadCashfree();
    await window.Cashfree!({ mode: checkout.mode }).checkout({ paymentSessionId: checkout.payment_session_id, redirectTarget: "_modal" });
  } catch {
    // Whatever happened in the window, the server asks Cashfree.
  }
};
