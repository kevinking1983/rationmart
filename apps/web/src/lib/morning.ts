"use client";

import { createMorningApi } from "@ration/api";
import { useQuery } from "@tanstack/react-query";

import { openDuesCheckout } from "./payments";
import { supabase } from "./supabase";
import { useAuth } from "@/stores/auth";

/** Morning deliveries (0144, morning build): booking, the calendar, paying, the rider's photo. */
export const morningApi = createMorningApi(supabase);

export const myMorningsKey = (userId: string) => ["my-mornings", userId] as const;

export const useMyMornings = () => {
  const userId = useAuth((s) => s.session?.user.id ?? "");
  return useQuery({ queryKey: myMorningsKey(userId), queryFn: morningApi.customer.mine, enabled: !!userId, staleTime: 15_000 });
};

/**
 * Pays a booking or a change in Cashfree's window (as dues: not an order, so nothing is kept for
 * /payment/return), then asks the server whether the money came.
 */
export const payMorning = async (paymentId: string, method?: "upi" | "card" | "netbanking" | null) => {
  const r = await morningApi.customer.pay(paymentId, method);
  if (r.checkout) await openDuesCheckout(r.checkout);
  return morningApi.customer.check(paymentId);
};

export const morningPaidText = (payment: string, status: string): string | null =>
  status === "captured" ? null : payment === "pending" ? "Your payment is still being confirmed. Do not pay again: check here in a few minutes." : "The payment did not go through. You can try again.";
