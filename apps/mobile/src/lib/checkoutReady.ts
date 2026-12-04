/**
 * checkout build (point 26 A and C): the cart keeps checking the busy rule, and the payment page is
 * made ready while the customer looks at the cart (the shared rules: packages/api checkoutReady.ts).
 * Nothing here is saved on the phone: the answers live in memory (React Query) and the location's
 * store, which already holds the store's public details.
 */
import {
  BUSY_RECHECK_MS, PAYMENT_OPTIONS_KEY, PAYMENT_OPTIONS_STALE_MS, cartBusyText, fetchBusyNow, gatewayToWarm, locationWithBusy, prefetchPaymentsNow, watchCartBusy,
  type PaymentOptions,
} from "@ration/api";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as WebBrowser from "expo-web-browser";
import { useEffect } from "react";
import { Platform } from "react-native";

import { ordersApi } from "@/lib/api/orders";
import { supabase } from "@/lib/supabase";
import { useLocation } from "@/stores/location";

/**
 * On the cart (checkout) screen: a 10-minute cart with items asks the store's busy state when the
 * screen opens and every minute while it is open; the answer goes into the location's store (so Home
 * and the cart agree). Answers what the cart says while paused ("... Your cart is saved."), or null.
 */
export function useCartBusy(items: number): string | null {
  const storeId = useLocation((s) => s.store?.id ?? null);
  const section = useLocation((s) => s.section);
  const on = watchCartBusy({ section, storeId, items });
  const busy = useQuery({
    queryKey: ["cart-busy", storeId ?? ""],
    queryFn: () => fetchBusyNow(supabase, storeId!),
    enabled: on,
    staleTime: 0,
    refetchOnMount: "always",
    refetchInterval: on ? BUSY_RECHECK_MS : false,
  });
  useEffect(() => {
    if (!busy.data) return;
    const next = locationWithBusy(useLocation.getState(), busy.data);
    if (next) useLocation.setState(next as Parameters<typeof useLocation.setState>[0]);
  }, [busy.data]);
  const store = useLocation((s) => s.store);
  return section === "ten_min" ? cartBusyText(store) : null;
}

/**
 * While the cart has items (the View cart bar shows): the payment options are fetched into the query
 * the cart reads, so Checkout opens with the ways to pay ready (no "Checking ways to pay…").
 */
export function usePrefetchPayments(items: number) {
  const qc = useQueryClient();
  useEffect(() => {
    if (!prefetchPaymentsNow({ items, fetchedAt: qc.getQueryState([...PAYMENT_OPTIONS_KEY])?.dataUpdatedAt })) return;
    void qc.prefetchQuery({ queryKey: [...PAYMENT_OPTIONS_KEY], queryFn: ordersApi.paymentOptions, staleTime: PAYMENT_OPTIONS_STALE_MS });
  }, [items, qc]);
}

/**
 * On the cart: Cashfree's payment page opens in the phone's browser, so on Android the browser is
 * started in the background while an online way to pay is chosen (Custom Tabs' warm-up), and let go
 * when the cart closes. iPhones open it without this.
 */
export function useWarmPaymentPage(options: (PaymentOptions & { loading?: boolean }) | null, p: { b2b: boolean; acceptsAtOnce: boolean; online: boolean }) {
  const gateway = options && !options.loading && p.online ? gatewayToWarm(options, { ...p, app: true }) : null;
  useEffect(() => {
    if (gateway !== "cashfree" || Platform.OS !== "android") return;
    void WebBrowser.warmUpAsync().catch(() => undefined);
    return () => void WebBrowser.coolDownAsync().catch(() => undefined);
  }, [gateway]);
}
