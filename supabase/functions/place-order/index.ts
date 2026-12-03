/**
 * POST /place-order
 * Body: { store_id, address_id, items: [{product_id, quantity}], payment_method, coupon_code?, tip?, note?, expected_total?, slot_start?, use_wallet?, carry_bags? }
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
import { onlineAmount, type PlacedOrder } from "../_shared/split.ts";
import { adminClient, requireUser } from "../_shared/supabase.ts";
import { carryBagsParam } from "./bags.ts";
import { claimKey, dbKeyStore } from "./idempotency.ts";
import { timed } from "../_shared/timing.ts";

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
  /** Carry bags (0141): true or false from the checkout; left out by older apps (the server gives bags then). */
  carry_bags?: boolean;
}

Deno.serve(timed("place-order", async (req) => {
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

    // Claimed before anything is placed, so a second press with the same key (a lost or slow
    // answer) gets this order back instead of placing another (idempotency.ts, hunt-server).
    const keys = dbKeyStore(db as unknown as Parameters<typeof dbKeyStore>[0]);
    if (idempotencyKey) {
      const claim = await claimKey(keys, idempotencyKey, user.id);
      if (claim.kind === "done") return json(claim.response);
    }
    try {
      return json(await placeNow());
    } catch (e) {
      // Nothing was placed (or it was closed again): the key is free for another try.
      if (idempotencyKey) await keys.release(idempotencyKey, user.id).catch((r) => console.error("could not free the checkout key:", r instanceof Error ? r.message : r));
      throw e;
    }

    // The order is placed: a key that cannot be saved stays claimed (a retry is told to check its
    // orders) rather than freed for a second order.
    async function saveAnswer(response: Record<string, unknown>) {
      await keys.save(idempotencyKey!, user.id, response).catch((r) => console.error("could not save the checkout answer:", r instanceof Error ? r.message : r));
    }

    async function placeNow(): Promise<Record<string, unknown>> {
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
        if (idempotencyKey) await saveAnswer(response);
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
        // Older apps send nothing: null, and the server gives bags (their ₹5 handling fee).
        p_carry_bags: carryBagsParam(body.carry_bags),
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
      if (idempotencyKey) await saveAnswer(response);
      return response;
    }
  } catch (e) {
    return errorResponse(e);
  }
}));
