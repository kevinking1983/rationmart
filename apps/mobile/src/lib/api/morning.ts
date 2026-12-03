import { createMorningApi, type MorningCheckout } from "@ration/api";
import { useQuery } from "@tanstack/react-query";

import { openCheckout } from "@/lib/payments";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/stores/auth";

/** Morning deliveries (0144, morning build): booking, the calendar, paying, the rider's photo. */
export const morningApi = createMorningApi(supabase);

export const myMorningsKey = (userId: string) => ["my-mornings", userId] as const;

/** The customer's bookings (Account > Morning deliveries and the calendar). */
export const useMyMornings = () => {
  const userId = useAuth((s) => s.session?.user.id ?? "");
  return useQuery({ queryKey: myMorningsKey(userId), queryFn: morningApi.customer.mine, enabled: !!userId, staleTime: 15_000 });
};

/**
 * Pays a booking or a change through Cashfree (the website's payment page, as dues), then asks the
 * server whether the money came: "paid", "pending" (do not pay again) or not.
 */
export const payMorning = async (paymentId: string, method?: "upi" | "card" | "netbanking" | null) => {
  const r: MorningCheckout = await morningApi.customer.pay(paymentId, method);
  if (r.checkout) await openCheckout(r.checkout);
  return morningApi.customer.check(paymentId);
};

export const morningPaidText = (payment: string, status: string): string | null =>
  status === "captured" ? null : payment === "pending" ? "Your payment is still being confirmed. Do not pay again: check here in a few minutes." : "The payment did not go through. You can try again.";
