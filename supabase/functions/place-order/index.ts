/**
 * POST /place-order
 * Body: { store_id, address_id, items: [{product_id, quantity}], payment_method, coupon_code?, tip?, note?, expected_total?, slot_start? }
 * Header: Idempotency-Key (the app sends a UUID per checkout attempt)
 *
 * 1. Authenticates the user; for online methods, checks a gateway is configured before anything is reserved
 *    (Cashfree, or Razorpay as the backup: _shared/gateway.ts).
 * 2. Runs the transactional place_order RPC (stock, pricing, coupon all server-side). With
 *    expected_total (the total the customer confirmed), a different total fails with PRICE_CHANGED.
 * 3. For online methods, creates the gateway's order and returns the checkout parameters (Cashfree:
 *    the payment session; Razorpay: the order for its checkout). If that fails, the order is
 *    cancelled again so no stock or coupon stays held.
 *
 * B2B (section: "b2b"): b2b_place_order; the order waits for the retailer to confirm stock and is
 * paid afterwards (on delivery, or online through pay-order), so no gateway order is created here.
 */
import { errorResponse, handleOptions, HttpError, json } from "../_shared/http.ts";
import { startCheckout } from "../_shared/checkout.ts";
import { chosenGateway, methodAllowed, readPaymentSettings, type Gateway } from "../_shared/gateway.ts";
import { adminClient, requireUser } from "../_shared/supabase.ts";

const ONLINE_METHODS = new Set(["upi", "card", "netbanking", "wallet"]);
const ALL_METHODS = new Set([...ONLINE_METHODS, "cod", "ration_wallet"]);

interface PlaceOrderBody {
  store_id: string;
  address_id: string;
  items: { product_id: string; quantity: number }[];
  payment_method: string;
  coupon_code?: string | null;
  tip?: number;
  note?: string | null;
  expected_total?: number | null;
  slot_start?: string | null;
  section?: "ten_min" | "two_day" | "b2b";
}

Deno.serve(async (req) => {
  const options = handleOptions(req);
  if (options) return options;
  try {
    if (req.method !== "POST") throw new HttpError(405, "METHOD_NOT_ALLOWED");
    const user = await requireUser(req);
    const body = (await req.json()) as PlaceOrderBody;
    if (!body.store_id || !body.address_id || !Array.isArray(body.items) || !ALL_METHODS.has(body.payment_method)) {
      throw new HttpError(400, "BAD_REQUEST");
    }
    const b2b = body.section === "b2b";
    const online = ONLINE_METHODS.has(body.payment_method) && !b2b;
    const gateway: Gateway | null = online ? chosenGateway(Deno.env) : null;
    if (online && !gateway) throw new HttpError(400, "PAYMENT_UNAVAILABLE", "Online payment is not set up yet");
    const idempotencyKey = req.headers.get("Idempotency-Key");
    const db = adminClient();
    // Console > Settings > Payment options (0087); B2B orders are paid after the shop confirms them.
    if (!b2b && !methodAllowed(body.payment_method, await readPaymentSettings(db))) {
      throw new HttpError(400, body.payment_method === "cod" ? "COD_UNAVAILABLE" : "PAYMENT_UNAVAILABLE",
        body.payment_method === "cod" ? "Cash on delivery is not available right now" : "This way to pay is not available right now");
    }

    if (idempotencyKey) {
      const { data: prior } = await db.from("idempotency_keys").select("response").eq("key", idempotencyKey).eq("user_id", user.id).maybeSingle();
      if (prior?.response) return json(prior.response);
    }

    if (b2b) {
      const { data: b2bData, error: b2bError } = await db.rpc("b2b_place_order", {
        p_user_id: user.id,
        p_store_id: body.store_id,
        p_address_id: body.address_id,
        p_items: body.items,
        p_payment_method: body.payment_method,
        p_customer_note: body.note ?? null,
        p_expected_total: typeof body.expected_total === "number" ? body.expected_total : null,
      });
      if (b2bError) throw new Error(b2bError.message);
      const response = { ...(b2bData as Record<string, unknown>), checkout: null };
      if (idempotencyKey) await db.from("idempotency_keys").upsert({ key: idempotencyKey, user_id: user.id, response });
      return json(response);
    }

    const { data, error } = await db.rpc("place_order", {
      p_user_id: user.id,
      p_store_id: body.store_id,
      p_address_id: body.address_id,
      p_items: body.items,
      p_payment_method: body.payment_method,
      p_coupon_code: body.coupon_code ?? null,
      p_tip: body.tip ?? 0,
      p_customer_note: body.note ?? null,
      p_expected_total: typeof body.expected_total === "number" ? body.expected_total : null,
      p_slot_start: body.slot_start ?? null,
    });
    if (error) throw new Error(error.message);
    const placed = data as { order_id: string; order_number: string; status: string; total: number };

    let checkout: Record<string, unknown> | null = null;
    if (gateway) {
      try {
        checkout = await startCheckout(db, Deno.env, gateway, { id: placed.order_id, order_number: placed.order_number, total: placed.total }, user, body.payment_method);
      } catch (e) {
        console.error(`order ${placed.order_number}: could not start payment:`, e instanceof Error ? e.message : e);
        const { error: cancelError } = await db.rpc("cancel_order", {
          p_order_id: placed.order_id,
          p_actor: user.id,
          p_reason: "Payment could not be started",
          p_by_customer: false,
        });
        if (cancelError) console.error(`order ${placed.order_number}: cancel failed, expiry will release it:`, cancelError.message);
        throw e instanceof HttpError ? e : new HttpError(502, "PAYMENT_UNAVAILABLE", "Online payment is not available right now");
      }
    }

    const response = { ...placed, checkout };
    if (idempotencyKey) {
      await db.from("idempotency_keys").upsert({ key: idempotencyKey, user_id: user.id, response });
    }
    return json(response);
  } catch (e) {
    return errorResponse(e);
  }
});
