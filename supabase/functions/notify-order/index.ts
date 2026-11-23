/**
 * Called by the database (trigger orders_notify, migration 0008, via pg_net) whenever an
 * order's status or rider changes, with Authorization: Bearer <SUPABASE_SERVICE_ROLE_KEY>.
 * Sends the customer a push for the new status and alerts a newly assigned rider.
 * Enable once per project: select public.set_notify_config('<functions url>', '<service role key>');
 */
import { errorResponse, handleOptions, HttpError, json } from "../_shared/http.ts";
import { adminClient } from "../_shared/supabase.ts";
import { waitingMessages, type WaitingStage } from "./waiting.ts";

interface OrderRow {
  id: string;
  user_id: string;
  rider_id: string | null;
  order_number: string;
  status: string;
  store_id: string;
  /** Set on B2B orders. */
  business_snapshot: Record<string, unknown> | null;
}

interface WebhookPayload {
  type: "UPDATE" | "INSERT" | "DELETE";
  table: string;
  record: OrderRow;
  old_record: OrderRow | null;
}

interface SupportPayload {
  type: "SUPPORT";
  table: "support_messages";
  record: { ticket_id: string; ticket_number: string; user_id: string };
}

/** The rider tapped Arrived within the radius of the pin (rider_arrived, migration 0073). Sent once per order. */
interface ArrivedPayload {
  type: "ARRIVED";
  table: "orders";
  record: { id: string; user_id: string; order_number: string };
}

/** An item a customer asked about is back at their location (trigger stock_alerts_back, migration 0054). Sent once. */
interface BackInStockPayload {
  type: "BACK_IN_STOCK";
  table: "stock_alerts";
  record: { user_id: string; product_id: string; store_id: string; name: string };
}

/**
 * An order nobody has accepted yet (run_order_wait_checks, migration 0086), each stage sent once:
 * "store" to the location's manager (the people in `to`), "admins" to every admin (in `to`) and the
 * customer, "cancel" to the customer, who may now cancel it with a full refund.
 */
interface WaitingPayload {
  type: "WAITING";
  stage: WaitingStage;
  record: { id: string; order_number: string; user_id: string; store_id: string; channel: string };
  to: string[];
}

const MESSAGES: Record<string, { title: string; body: string }> = {
  awaiting_customer: { title: "Please review your order", body: "Order #{n} has changes or a bill for you to check. Open it to accept or decline." },
  pending_payment: { title: "Order confirmed: pay now", body: "Order #{n} is confirmed. Complete the payment within 2 hours to keep it." },
  placed: { title: "Order confirmed", body: "The store has your order #{n}. We will update you as it moves." },
  accepted: { title: "Being prepared", body: "Your order #{n} is being prepared at the store." },
  packing: { title: "Packing now", body: "Your items for #{n} are being packed." },
  picked_up: { title: "Rider picked up", body: "Your rider has picked up order #{n}." },
  out_for_delivery: { title: "On the way", body: "Order #{n} is out for delivery. Keep your phone handy." },
  delivered: { title: "Delivered", body: "Order #{n} has been delivered. Enjoy!" },
  cancelled: { title: "Order cancelled", body: "Order #{n} was cancelled. Any payment is being refunded." },
};

type Db = ReturnType<typeof adminClient>;

/** Delivers one notification to every device of a user (Expo push, or ntfy on the test stack). Returns devices reached. */
const sendTo = async (db: Db, userId: string, title: string, body: string, data: Record<string, string>): Promise<number> => {
  if (Deno.env.get("PUSH_PROVIDER") === "ntfy") {
    const base = (Deno.env.get("NTFY_URL") ?? "http://host.docker.internal:4020").replace(/\/$/, "");
    const res = await fetch(`${base}/ration-${userId}`, { method: "POST", headers: { Title: title, Tags: "shopping_bags", Priority: "high" }, body });
    return res.ok ? 1 : 0;
  }
  const { data: tokens } = await db.from("push_tokens").select("token").eq("user_id", userId);
  if (!tokens?.length) return 0;
  // EXPO_ACCESS_TOKEN is needed once "enhanced push security" is switched on for the Expo project.
  const accessToken = Deno.env.get("EXPO_ACCESS_TOKEN");
  const res = await fetch("https://exp.host/--/api/v2/push/send", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json", ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}) },
    // channelId: the high-importance "orders" channel both apps create, so alerts pop up on Android.
    body: JSON.stringify(tokens.map((t) => ({ to: t.token, title, body, sound: "default", channelId: "orders", priority: "high", data }))),
  });
  const result = (await res.json()) as { data?: { status: string; details?: { error?: string } }[] };
  const dead = tokens.filter((_, i) => result.data?.[i]?.details?.error === "DeviceNotRegistered").map((t) => t.token);
  if (dead.length) await db.from("push_tokens").delete().in("token", dead);
  return tokens.length - dead.length;
};

Deno.serve(async (req) => {
  const options = handleOptions(req);
  if (options) return options;
  try {
    const auth = req.headers.get("Authorization") ?? "";
    if (auth !== `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}`) throw new HttpError(401, "UNAUTHENTICATED");

    const raw = (await req.json()) as WebhookPayload | SupportPayload | BackInStockPayload | ArrivedPayload | WaitingPayload;
    if (raw.type === "WAITING") {
      const r = raw.record;
      const db = adminClient();
      const words = waitingMessages(raw.stage, r.order_number, r.channel);
      let sent = 0;
      if (words.staff) {
        for (const userId of raw.to ?? []) sent += await sendTo(db, userId, words.staff.title, words.staff.body, { order_id: r.id, role: r.channel === "b2b" ? "partner" : "staff" });
      }
      if (words.customer) sent += await sendTo(db, r.user_id, words.customer.title, words.customer.body, { order_id: r.id, status: "waiting" });
      return json({ ok: true, sent });
    }
    if (raw.type === "ARRIVED") {
      const r = raw.record;
      const sent = await sendTo(adminClient(), r.user_id, "Your delivery partner is here", `Your delivery partner is at your address with order #${r.order_number}. Please answer their call.`, { order_id: r.id, status: "arrived" });
      return json({ ok: true, sent });
    }
    if (raw.type === "BACK_IN_STOCK") {
      const r = raw.record;
      const sent = await sendTo(adminClient(), r.user_id, "Back in stock", `${r.name} is back. Open RATION to add it to your cart.`, { product_id: r.product_id, store_id: r.store_id, role: "customer" });
      return json({ ok: true, sent });
    }
    // A support agent replied to a customer's ticket (trigger support_messages_notify, migration 0017).
    if (raw.type === "SUPPORT") {
      const t = raw.record;
      const sent = await sendTo(adminClient(), t.user_id, "Reply from RATION support", `There is a new reply on your help request #${t.ticket_number}.`, { ticket_id: t.ticket_id, role: "support" });
      return json({ ok: true, sent });
    }
    const payload = raw;
    if (payload.table !== "orders") return json({ ok: true, skipped: true });
    const { record, old_record } = payload;
    const db = adminClient();

    // A new B2B order: alert the retailer's owner and staff (trigger orders_notify_insert, migrations
    // 0015 and 0022): to confirm it, or (shops with stock in RATION) accepted already, to pack.
    const alertShop = async (title: string, body: string) => {
      const { data: members } = await db.from("store_members").select("user_id").eq("store_id", record.store_id).in("role", ["owner", "staff"]);
      let sent = 0;
      for (const m of members ?? []) sent += await sendTo(db, m.user_id, title, body, { order_id: record.id, role: "partner" });
      return sent;
    };
    if (payload.type === "INSERT" && record.status === "awaiting_confirmation") {
      return json({ ok: true, sent: await alertShop("New B2B order", `Order #${record.order_number} is waiting for you to confirm stock.`) });
    }
    if (payload.type === "INSERT" && record.status === "placed" && record.business_snapshot) {
      return json({ ok: true, sent: await alertShop("New B2B order", `Order #${record.order_number} was accepted from your stock. Please pack it.`) });
    }
    // A bill built from the customer's photo, waiting for them to accept.
    if (payload.type === "INSERT" && record.status === "awaiting_customer") {
      const m = MESSAGES.awaiting_customer;
      const sent = await sendTo(db, record.user_id, m.title, m.body.replace("{n}", record.order_number), { order_id: record.id, status: record.status });
      return json({ ok: true, sent });
    }
    if (payload.type !== "UPDATE" || !old_record) return json({ ok: true, skipped: true });

    // Rider alerts: a new assignment, or an order becoming ready for pickup.
    const riderAssigned = record.rider_id && record.rider_id !== old_record.rider_id;
    const becameReady = record.rider_id && record.status === "ready" && old_record.status !== "ready";
    if (riderAssigned || becameReady) {
      await sendTo(db, record.rider_id!, riderAssigned ? "New delivery assigned" : "Order ready for pickup", `Order #${record.order_number} is ${riderAssigned ? "yours" : "packed and waiting at the store"}.`, { order_id: record.id, role: "rider" });
    }

    if (old_record.status === record.status) return json({ ok: true, skipped: true });
    // An online payment arrived for a B2B order accepted from stock: the shop can pack it now.
    if (record.status === "placed" && old_record.status === "pending_payment" && record.business_snapshot) {
      await alertShop("New B2B order", `Order #${record.order_number} is paid. Please pack it.`);
    }
    const message = MESSAGES[record.status];
    if (!message) return json({ ok: true, skipped: true });
    const body = message.body.replace("{n}", record.order_number);

    const sent = await sendTo(db, record.user_id, message.title, body, { order_id: record.id, status: record.status });
    return json({ ok: true, sent });
  } catch (e) {
    return errorResponse(e);
  }
});
