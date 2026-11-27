/**
 * Opens the gateway's order for a RATION order waiting for online payment and answers what the
 * website and the app need to show the gateway's checkout (never a secret). Used by place-order
 * and pay-order.
 */
import { cashfreeConfigFromEnv, cashfreeOrderId, createCashfreeOrder, customerPhone, paymentMethodsFor } from "./cashfree.ts";
import type { Gateway } from "./gateway.ts";
import { HttpError } from "./http.ts";
import { createRazorpayOrder, razorpayConfigFromEnv } from "./razorpay.ts";
import type { adminClient } from "./supabase.ts";

type Env = { get(k: string): string | undefined };

export interface CheckoutOrder {
  id: string;
  order_number: string;
  /** Paise to pay online: the total, or the rest after the RATION wallet's part (0089). */
  amount: number;
}

const attach = async (db: ReturnType<typeof adminClient>, orderId: string, providerOrderId: string, provider: Gateway) => {
  const { error } = await db.rpc("attach_provider_order", { p_order_id: orderId, p_provider_order_id: providerOrderId, p_provider: provider });
  if (error) throw new Error(error.message);
};

/** The customer's mobile for Cashfree: from the login, else from their profile. */
export const phoneFor = async (db: ReturnType<typeof adminClient>, user: { id: string; phone: string | null }): Promise<string> => {
  const fromLogin = customerPhone(user.phone);
  if (fromLogin) return fromLogin;
  const { data } = await db.from("profiles").select("phone").eq("id", user.id).maybeSingle();
  const fromProfile = customerPhone((data as { phone?: string | null } | null)?.phone ?? null);
  if (!fromProfile) throw new HttpError(400, "PHONE_REQUIRED", "Add your mobile number to pay online");
  return fromProfile;
};

export const startCheckout = async (
  db: ReturnType<typeof adminClient>,
  env: Env,
  gateway: Gateway,
  order: CheckoutOrder,
  user: { id: string; phone: string | null },
  method: string,
): Promise<Record<string, unknown>> => {
  if (gateway === "cashfree") {
    const cfg = cashfreeConfigFromEnv(env);
    const cf = await createCashfreeOrder(cfg, {
      orderId: cashfreeOrderId(order.order_number),
      amountPaise: order.amount,
      customerId: user.id,
      phone: await phoneFor(db, user),
      methods: paymentMethodsFor(method),
      note: `RationMart order ${order.order_number}`,
      tags: { ration_order_id: order.id, order_number: order.order_number },
    });
    await attach(db, order.id, cf.order_id, "cashfree");
    return {
      provider: "cashfree",
      cf_order_id: cf.order_id,
      payment_session_id: cf.payment_session_id,
      mode: cfg.env,
      hosted_url: cfg.hostedUrl,
      amount: order.amount,
      order_number: order.order_number,
    };
  }
  const cfg = razorpayConfigFromEnv(env);
  const rzp = await createRazorpayOrder(cfg, { amountPaise: order.amount, receipt: order.order_number, notes: { order_id: order.id, user_id: user.id } });
  await attach(db, order.id, rzp.id, "razorpay");
  return {
    provider: "razorpay",
    key_id: cfg.keyId,
    razorpay_order_id: rzp.id,
    amount: rzp.amount,
    currency: rzp.currency,
    name: "RationMart",
    description: `Order ${order.order_number}`,
    prefill: { contact: user.phone ?? undefined },
    theme: { color: "#20543B" },
  };
};
