/**
 * POST /place-order
 * Body: { store_id, address_id, items: [{product_id, quantity}], payment_method, coupon_code?, tip?, note?, expected_total?, slot_start?, use_wallet? }
 * Header: Idempotency-Key (the app sends a UUID per checkout attempt)
 *
 * 1. Authenticates the user; for online methods, checks a gateway is configured before anything is reserved
 *    (Cashfree, or Razorpay as the backup: _shared/gateway.ts).
 * 2. Runs the transactional place_order RPC (stock, pricing, coupon all server-side). With
 *    expected_total (the total the customer confirmed), a different total fails with PRICE_CHANGED.
 * 3. For online methods, creates the gateway's order and returns the checkout parameters (Cashfree:
 *    the payment session; Razorpay: the order for its checkout). If that fails, the order is
 *    cancelled again so no stock or coupon stays held (and a wallet part goes back at once).
 *
 * use_wallet (0089): the RATION wallet pays what it can and payment_method pays the rest: the
 * gateway's order is opened for the rest only, or the rider collects it. A wallet that covers the
 * whole total makes it a wallet order (placed, no checkout). The answer adds wallet_paid and to_pay.
 *
 * B2B (section: "b2b"): b2b_place_order; the order waits for the retailer to confirm stock and is
 * paid afterwards (on delivery, or online through pay-order), so no gateway order is created here.
 */
import { errorResponse, handleOptions, HttpError, json } from "../_shared/http.ts";
import { startCheckout, storeTestMode } from "../_shared/checkout.ts";
import { chosenGateway, methodAllowed, readPaymentSettings, type Gateway } from "../_shared/gateway.ts";
import { claimKey, tableKeyStore } from "../_shared/idempotency.ts";
import { onlineAmount, type PlacedOrder } from "../_shared/split.ts";
import { adminClient, requireUser } from "../_shared/supabase.ts";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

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
  /** Pay what the RATION wallet can and the rest with payment_method (not for B2B). */
  use_wallet?: boolean;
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
    const db = adminClient();
    // The demo store (0116, "Demo for reviewers") takes Cashfree's test mode: no real money.
    const testMode = online ? await storeTestMode(db, body.store_id) : false;
    const gateway: Gateway | null = online ? chosenGateway(Deno.env, testMode) : null;
    if (online && !gateway) throw new HttpError(400, "PAYMENT_UNAVAILABLE", "Online payment is not set up yet");
    const idempotencyKey = req.headers.get("Idempotency-Key");
    // Console > Settings > Payment options (0087); B2B orders are paid after the shop confirms them.
    if (!b2b && !methodAllowed(body.payment_method, await readPaymentSettings(db))) {
      throw new HttpError(400, body.payment_method === "cod" ? "COD_UNAVAILABLE" : "PAYMENT_UNAVAILABLE",
        body.payment_method === "cod" ? "Cash on delivery is not available right now" : "This way to pay is not available right now");
    }

    // The key is claimed before anything is placed, so the same try arriving twice places one order
    // (_shared/idempotency.ts); a try that fails gives the key back.
    const keys = idempotencyKey ? tableKeyStore(db) : null;
    if (idempotencyKey && keys) {
      const claim = await claimKey(keys, idempotencyKey, user.id);
      if (claim.kind === "answer") return json(claim.response);
      if (claim.kind === "busy") throw new HttpError(409, "ORDER_IN_PROGRESS", "Your order is still being placed. Check Your orders in a moment.");
    }
    try {
      return json(await place(db, body, user, b2b, gateway, testMode, keys && idempotencyKey ? (response) => keys.save(idempotencyKey, user.id, response) : null));
    } catch (e) {
      if (keys && idempotencyKey) await keys.release(idempotencyKey, user.id).catch(() => undefined);
      throw e;
    }
  } catch (e) {
    return errorResponse(e);
  }
});

/** Places the order (B2B: waits for the shop) and starts its online payment; save keeps the answer for the key. */
const place = async (
  db: SupabaseClient,
  body: PlaceOrderBody,
  user: Awaited<ReturnType<typeof requireUser>>,
  b2b: boolean,
  gateway: Gateway | null,
  testMode: boolean,
  save: ((response: Record<string, unknown>) => Promise<void>) | null,
): Promise<Record<string, unknown>> => {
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
    if (save) await save(response);
    return response;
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
    p_use_wallet: body.use_wallet === true && body.payment_method !== "ration_wallet",
  });
  if (error) throw new Error(error.message);
  const placed = data as PlacedOrder;

  let checkout: Record<string, unknown> | null = null;
  const amount = onlineAmount(placed, gateway !== null);
  if (gateway && amount !== null) {
    try {
      checkout = await startCheckout(db, Deno.env, gateway, { id: placed.order_id, order_number: placed.order_number, amount }, user, body.payment_method, testMode);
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
  if (save) await save(response);
  return response;
};
