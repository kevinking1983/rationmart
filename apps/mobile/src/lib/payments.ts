/**
 * Online payment in the app. Cashfree (the main gateway) opens the website's payment page in the
 * phone's browser, which shows Cashfree's checkout with the customer's UPI apps first and comes
 * back to the app; the server then says what happened. Razorpay (the switchable backup) uses its
 * native SDK, only in a development or production build (not Expo Go), loaded lazily so the rest
 * of the app runs without it. Whether online payment is offered at all comes from the server.
 *
 * checkout build (point 133): "Pay with any UPI app" on Android opens Cashfree's UPI intent link with
 * the phone's own chooser of UPI apps (no new package: the app's link opener), and comes back to the
 * app after; the order is then confirmed as from Cashfree's page (webhook, verify-payment).
 */
import { useQuery } from "@tanstack/react-query";
import { AppState } from "react-native";
import * as Linking from "expo-linking";
import * as WebBrowser from "expo-web-browser";

import { NO_ONLINE_PAYMENTS, PAYMENT_OPTIONS_KEY, PAYMENT_OPTIONS_STALE_MS, isCashfree, type CashfreeCheckout, type PaymentCheckout, type RazorpayCheckout, type SheetResult } from "@ration/api";

import { ordersApi } from "@/lib/api/orders";
import { env } from "@/lib/env";

type RazorpaySuccess = { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string };
type RazorpayModule = { open(options: Record<string, unknown>): Promise<RazorpaySuccess> };

const loadRazorpay = (): RazorpayModule | null => {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require("react-native-razorpay") as { default?: RazorpayModule } & RazorpayModule;
    return mod.default ?? mod;
  } catch {
    return null;
  }
};

/** What checkout may offer, from the server's keys (not from the build). */
export const usePaymentOptions = () => {
  // The View cart bar fetches the same query early (checkout build: lib/checkoutReady.ts).
  const q = useQuery({ queryKey: [...PAYMENT_OPTIONS_KEY], queryFn: ordersApi.paymentOptions, staleTime: PAYMENT_OPTIONS_STALE_MS });
  const options = q.data ?? NO_ONLINE_PAYMENTS;
  // The app can pay only where the server says so (Cashfree needs the website's payment page).
  // loading: until the first answer the options are only a placeholder; the cart offers none yet.
  return { ...options, online: options.online && options.app, loading: q.isPending };
};

/**
 * Open-source test stack: the mock gateway's hosted checkout page returns through the app's deep
 * link with the same three fields Razorpay's SDK resolves with.
 */
const openMockCheckout = async (checkout: RazorpayCheckout): Promise<SheetResult> => {
  const redirect = Linking.createURL("payment");
  const url = `${env.mockGatewayUrl}/checkout?order_id=${encodeURIComponent(checkout.razorpay_order_id)}&redirect=${encodeURIComponent(redirect)}`;
  const result = await WebBrowser.openAuthSessionAsync(url, redirect);
  if (result.type !== "success") return { kind: "closed" };
  const params = Linking.parse(result.url).queryParams ?? {};
  const read = (k: string) => (typeof params[k] === "string" ? (params[k] as string) : "");
  if (read("error")) return { kind: "closed" };
  if (!read("razorpay_payment_id") || !read("razorpay_signature")) return { kind: "error" };
  return { kind: "razorpay_success", razorpay_order_id: read("razorpay_order_id"), razorpay_payment_id: read("razorpay_payment_id"), razorpay_signature: read("razorpay_signature") };
};

const openRazorpay = async (checkout: RazorpayCheckout): Promise<SheetResult> => {
  if (env.paymentProvider === "mock") return openMockCheckout(checkout);
  const Razorpay = loadRazorpay();
  if (!Razorpay) return { kind: "closed" }; // nothing could be paid without the SDK
  try {
    const success = await Razorpay.open({
      key: checkout.key_id,
      order_id: checkout.razorpay_order_id,
      amount: checkout.amount,
      currency: checkout.currency,
      name: checkout.name,
      description: checkout.description,
      prefill: checkout.prefill,
      theme: checkout.theme,
      retry: { enabled: true, max_count: 3 },
    });
    return { kind: "razorpay_success", ...success };
  } catch (e) {
    const err = e as { code?: number | string; description?: string };
    // Razorpay rejects with code 0 / "PAYMENT_CANCELLED" style payloads on user dismissal.
    if (err?.code === 0 || err?.code === 2 || /cancel/i.test(err?.description ?? "")) return { kind: "closed" };
    return { kind: "error" };
  }
};

/** Cashfree: the website's payment page in the browser, back through the app's link. */
const openCashfree = async (checkout: CashfreeCheckout): Promise<SheetResult> => {
  if (checkout.hosted_url) {
    const back = Linking.createURL("payment");
    const url = `${checkout.hosted_url}?session=${encodeURIComponent(checkout.payment_session_id)}&mode=${checkout.mode}&back=${encodeURIComponent(back)}`;
    try {
      await WebBrowser.openAuthSessionAsync(url, back);
    } catch {
      // The server is asked either way.
    }
  }
  return { kind: "cashfree_done" };
};

/** Opens the gateway's checkout and answers what happened there (never throws). */
export const openCheckout = (checkout: PaymentCheckout): Promise<SheetResult> => (isCashfree(checkout) ? openCashfree(checkout) : openRazorpay(checkout));

/**
 * Resolves when the customer comes back to the app after it went to the background (the UPI app, or
 * the phone's chooser), or when it never left after a few seconds (nothing opened), or after the
 * longest a UPI payment waits.
 */
const backInApp = (neverLeftMs = 4000, longestMs = 10 * 60_000) => {
  let left = false;
  let finish = () => {};
  const done = new Promise<void>((resolve) => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state !== "active") left = true;
      else if (left) finish();
    });
    const never = setTimeout(() => { if (!left) finish(); }, neverLeftMs);
    const longest = setTimeout(() => finish(), longestMs);
    finish = () => {
      sub.remove();
      clearTimeout(never);
      clearTimeout(longest);
      resolve();
    };
  });
  return { done, stop: () => finish() };
};

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * checkout build (point 133): pay a Cashfree order with any UPI app. The server asks Cashfree for the
 * UPI intent link of the same Cashfree order (pay-order with upi_intent); the phone opens it with its
 * own chooser, the amount filled in. Without a link (UPI intent not on for the account, no UPI app on
 * the phone) Cashfree's page opens as before. Never throws.
 */
export const openUpiApp = async (orderId: string, checkout: CashfreeCheckout): Promise<SheetResult> => {
  const link = await ordersApi.upiLink(orderId);
  if (!link) return openCashfree(checkout);
  const back = backInApp();
  try {
    await Linking.openURL(link);
  } catch {
    back.stop();
    return openCashfree(checkout);
  }
  await back.done;
  // The UPI app hands back as it sends the payment; Cashfree hears of it a moment later.
  await wait(2000);
  return { kind: "cashfree_done" };
};
