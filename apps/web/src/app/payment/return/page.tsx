"use client";

import { PAYMENT_FAILED_MESSAGE, settlePayment, type SheetResult } from "@ration/api";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";

import { Spinner } from "@/components/ui";
import { ordersApi } from "@/lib/api";
import { APP_RETURN_KEY, PENDING_ORDER_KEY, PENDING_PAY_KEY } from "@/lib/payments";
import { useCart } from "@/stores/cart";
import { word } from "@ration/shared/src/words";

/**
 * Where a payment that left the page comes back: Cashfree (?cf_order=..., when a bank or card took
 * the customer away) or the open-source stack's mock gateway (Razorpay's fields). The server says
 * what happened; a payment started from the app goes back to the app.
 */
function PaymentReturn() {
  const router = useRouter();
  const params = useSearchParams();
  const [message, setMessage] = useState("Checking your payment…");

  useEffect(() => {
    const run = async () => {
      const back = sessionStorage.getItem(APP_RETURN_KEY);
      if (back) {
        sessionStorage.removeItem(APP_RETURN_KEY);
        window.location.replace(back);
        return;
      }
      const orderId = sessionStorage.getItem(PENDING_ORDER_KEY);
      if (!orderId) return setMessage(word("payment.noPaymentIsWaiting"));
      const error = params.get("error");
      const sheet: SheetResult = params.get("cf_order")
        ? { kind: "cashfree_done" }
        : error
          ? { kind: "closed" }
          : {
              kind: "razorpay_success",
              razorpay_order_id: params.get("razorpay_order_id") ?? "",
              razorpay_payment_id: params.get("razorpay_payment_id") ?? "",
              razorpay_signature: params.get("razorpay_signature") ?? "",
            };
      // Pay now on an order that waits for payment (a confirmed B2B order, an accepted photo bill):
      // a failed payment leaves it open for another try, and the cart is not this order's.
      const existing = sessionStorage.getItem(PENDING_PAY_KEY) === "1";
      const outcome = await settlePayment(ordersApi, orderId, sheet, { closeOnFailure: !existing });
      sessionStorage.removeItem(PENDING_ORDER_KEY);
      sessionStorage.removeItem(PENDING_PAY_KEY);
      if (existing) {
        if (outcome === "failed") setMessage(word("payment.yourOrderIsStill", { PAYMENT_FAILED_MESSAGE }));
        setTimeout(() => router.replace(`/account/orders/${orderId}${outcome === "checking" ? "?checking=1" : ""}`), outcome === "failed" ? 2000 : 0);
        return;
      }
      if (outcome === "failed") {
        setMessage(word("payment.yourCartIsStill", { PAYMENT_FAILED_MESSAGE }));
        setTimeout(() => router.replace("/checkout"), 2000);
        return;
      }
      useCart.getState().clear();
      router.replace(`/account/orders/${orderId}?${outcome === "paid" ? "placed=1" : "checking=1"}`);
    };
    void run();
  }, [params, router]);

  return <div className="py-20 text-center"><Spinner /><p className="mt-4 text-muted">{message}</p></div>;
}

export default function PaymentReturnPage() {
  return <Suspense><PaymentReturn /></Suspense>;
}
