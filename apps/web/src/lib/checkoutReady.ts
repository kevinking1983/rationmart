"use client";

/**
 * checkout build (point 26 A and C): the cart keeps checking the busy rule, and the payment page is
 * made ready while the customer looks at the cart (the shared rules: packages/api checkoutReady.ts).
 */
import {
  BUSY_RECHECK_MS, PAYMENT_OPTIONS_KEY, PAYMENT_OPTIONS_STALE_MS, cartBusyText, fetchBusyNow, gatewayToWarm, locationWithBusy, prefetchPaymentsNow, watchCartBusy,
  type PaymentOptions,
} from "@ration/api";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { ordersApi } from "./api";
import { loadCashfree, loadRazorpayScript } from "./payments";
import { supabase } from "./supabase";
import { useLocation } from "@/stores/location";

/**
 * While `open` (the cart drawer showing, or checkout), a 10-minute cart with items asks the store's
 * busy state now and every minute, and the answer goes into the location's store (so Home and the cart
 * agree). Answers what the cart says while paused ("... Your cart is saved."), or null.
 */
export function useCartBusy(items: number, open = true): string | null {
  const storeId = useLocation((s) => s.store?.id ?? null);
  const section = useLocation((s) => s.section);
  const on = open && watchCartBusy({ section, storeId, items });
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
    if (next) useLocation.setState(next);
  }, [busy.data]);
  const store = useLocation((s) => s.store);
  return section === "ten_min" ? cartBusyText(store) : null;
}

/**
 * While the cart (drawer) shows items: the payment options are fetched into the query checkout reads,
 * and the checkout page is fetched, so Checkout opens ready.
 */
export function usePrefetchCheckout(items: number, open: boolean) {
  const qc = useQueryClient();
  const router = useRouter();
  useEffect(() => {
    if (!open || items <= 0) return;
    router.prefetch("/checkout");
    if (prefetchPaymentsNow({ items, fetchedAt: qc.getQueryState([...PAYMENT_OPTIONS_KEY])?.dataUpdatedAt })) {
      void qc.prefetchQuery({ queryKey: [...PAYMENT_OPTIONS_KEY], queryFn: ordersApi.paymentOptions, staleTime: PAYMENT_OPTIONS_STALE_MS });
    }
  }, [open, items, qc, router]);
}

/**
 * At checkout: the gateway's script (the window that opens on Pay) is loaded once the way to pay is
 * known, so the payment window opens without waiting for it. A script that does not load is loaded
 * again on Pay, as before.
 */
export function useWarmGateway(options: (PaymentOptions & { loading?: boolean }) | null, p: { b2b: boolean; acceptsAtOnce: boolean; online: boolean }) {
  const gateway = options && !options.loading && p.online ? gatewayToWarm(options, p) : null;
  useEffect(() => {
    if (gateway === "cashfree") void loadCashfree().catch(() => undefined);
    else if (gateway === "razorpay") void loadRazorpayScript().catch(() => undefined);
  }, [gateway]);
}
