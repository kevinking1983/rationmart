/**
 * Called by the database (trigger orders_notify, migration 0008, via pg_net) whenever an
 * order's status or rider changes, with Authorization: Bearer <SUPABASE_SERVICE_ROLE_KEY>.
 * Sends the customer a push for the new status (messages.ts) and alerts a newly assigned rider.
 * New orders come through the insert trigger (orders_notify_insert, 0083: every order placed at once).
 * Enable once per project: select public.set_notify_config('<functions url>', '<service role key>');
 *
 * SMS (0111): order placed, out for delivery and delivered also go by SMS, and a finished refund
 * (type "SMS", from the database) sends "refund done": exactly the texts of Console > Settings > SMS
 * messages, each only once it has its DLT template ID (_shared/sms.ts).
 */
import { errorResponse, handleOptions, HttpError, json } from "../_shared/http.ts";
import { adminClient } from "../_shared/supabase.ts";
import { areaOpenMessage, b2bPackMessage, followsOrderUpdates, morningEndsMessage, morningOrderMessage, newOrderMessage, orderMessage, orderUpdatesOn, photoMessage, productAddedMessage, type StandingBill, type StandingEvening, standingBillMessage, standingEveningMessage, standingSwitchMessage } from "./messages.ts";
import { waitingMessages, type WaitingStage } from "./waiting.ts";
import { riderAlert, type RiderAlertKind } from "./riderAlert.ts";
import { isSmsKind, sendSms, type SmsKind } from "../_shared/sms.ts";
import { orderSmsKind, smsValues } from "./sms.ts";
import { neverFails } from "./push.ts";
import { type NudgeSend, sendNudges } from "./nudge.ts";
import { sendWaitlistSms } from "./waitlistSms.ts";
import { sendWaitlistPush } from "./waitlistPush.ts";
import { timed } from "../_shared/timing.ts";
// messages build (0186): every customer message kept in Account > Messages.
import { type InboxDeps, keepAndSend, type KeepMessage, messageData, type MessageResult, type MessageSend, NO_PHONE, type PushOutcome, sendMessages } from "./inbox.ts";
import { isServiceCall } from "../_shared/serviceKey.ts";

interface OrderRow {
  id: string;
  /** morning build (0144): "morning" orders have their own messages. */
  channel?: string;
  user_id: string;
  rider_id: string | null;
  order_number: string;
  status: string;
  store_id: string;
  /** Set on B2B orders. */
  business_snapshot: Record<string, unknown> | null;
  /** b2border (0151): cod when a prepaid standing order unpaid by its day is paid at the door. */
  payment_method?: string | null;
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

/**
 * An admin notified the waitlist for a store's area (admin_notify_area_waitlist, migration 0084). Sent once;
 * customer build (0166, R37): a sign-up (id) the push reached on no phone goes back to waiting.
 */
interface AreaOpenPayload {
  type: "AREA_OPEN";
  table: "area_waitlist";
  record: { id?: string; user_id: string; store_id: string; kind: string; area: string | null };
}

/** customer build (0166, R36): "We're now open" by SMS to the waitlist without a login (run_open_waitlist_sms). */
interface WaitlistSmsPayload {
  type: "WAITLIST_SMS";
  sends: unknown;
}

/** waitlist build (0175, point 132): "We're now open" as an app notification when a store opens near the spot (run_open_waitlist_sms). */
interface WaitlistPushPayload {
  type: "WAITLIST_PUSH";
  sends: unknown;
}


/** discover build (0118): requested products marked added in Console > Product requests ("It's in"). Sent once per request. */
interface ProductAddedPayload {
  type: "PRODUCT_ADDED";
  table: "product_requests";
  record: { user_id: string; product_id: string; name: string; store_id: string | null };
}

/** The store's message about a handwritten list (send_photo_request_message, migration 0121, photocall build). */
interface PhotoMessagePayload {
  type: "PHOTO_MESSAGE";
  record: { id: string; user_id: string; body: string };
}

/** morning build (0144): "Your morning deliveries end on Friday." two days before the last one. */
interface MorningPayload {
  type: "MORNING";
  kind: "ends";
  record: { booking_id: string; user_id: string; day_name: string };
}

/** b2border build (0151): the evening before a standing order's day (run_b2b_jobs). Sent once per day. */
interface StandingEveningPayload {
  type: "STANDING";
  kind: "evening";
  record: StandingEvening & { standing_order_id: string; user_id: string };
}

/** standing build (0173): a prepaid standing order's bill as it leaves; standing orders paused or back on. */
interface StandingBillPayload {
  type: "STANDING";
  kind: "bill";
  record: StandingBill & { user_id: string; order_id: string };
}
interface StandingSwitchPayload {
  type: "STANDING";
  kind: "paused" | "resumed";
  record: { user_id: string; day_name?: string | null };
}
type StandingPayload = StandingEveningPayload | StandingBillPayload | StandingSwitchPayload;

/** A finished refund (triggers refunds_sms and wallet_refund_sms, migration 0111): "refund done" by SMS. */
interface SmsPayload {
  type: "SMS";
  kind: SmsKind;
  user_id: string;
  order_id: string;
  values: string[];
}

/** notify build (0143): reminders planned by the database (run_notifier), sent and reported back. */
interface NudgePayload {
  type: "NUDGE";
  sends: NudgeSend[];
}

/** messages build (0186): messages the database kept and asks to push (public.message_add with p_push). */
interface MessagePayload {
  type: "MESSAGE";
  sends: MessageSend[];
}

type Db = ReturnType<typeof adminClient>;

/** notify build (0143): one batch of reminders (nudge.ts); what reached the phones goes back to the database. */
const nudge = async (db: Db, sends: NudgeSend[]) => {
  const results = await sendNudges(sends ?? [], {
    tokensOf: async (userId) => {
      if (Deno.env.get("PUSH_PROVIDER") === "ntfy") return [`ntfy:${userId}`];
      const { data } = await db.from("push_tokens").select("token").eq("user_id", userId);
      return (data ?? []).map((t) => t.token as string);
    },
    post: async (messages) => {
      if (Deno.env.get("PUSH_PROVIDER") === "ntfy") {
        const base = (Deno.env.get("NTFY_URL") ?? "http://host.docker.internal:4020").replace(/\/$/, "");
        const out: (string | null)[] = [];
        for (const m of messages) {
          const res = await fetch(`${base}/ration-${m.to.slice(5)}`, { method: "POST", headers: { Title: m.title, Tags: "shopping_bags" }, body: m.body });
          out.push(res.ok ? null : `ntfy ${res.status}`);
        }
        return out;
      }
      const accessToken = Deno.env.get("EXPO_ACCESS_TOKEN");
      const res = await fetch("https://exp.host/--/api/v2/push/send", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json", ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}) },
        body: JSON.stringify(messages),
      });
      const result = (await res.json()) as { data?: { status: string; details?: { error?: string } }[] };
      return messages.map((_, i) => (result.data?.[i]?.status === "ok" ? null : result.data?.[i]?.details?.error ?? "not delivered"));
    },
    forget: async (tokens) => {
      await db.from("push_tokens").delete().in("token", tokens);
    },
    // console build (P3): each reminder is confirmed as soon as it is sent, not at the end of the batch.
    confirm: async (result) => {
      const { error } = await db.rpc("notify_sends_delivered", { p_results: [result] });
      if (error) throw new Error(error.message);
    },
  });
  return results;
};

/** discover build (0118): the customer's order-updates switch (on when unset or unreadable). */
const wantsOrderUpdates = async (db: Db, userId: string): Promise<boolean> => {
  try {
    const { data } = await db.from("notification_prefs").select("order_updates").eq("user_id", userId).maybeSingle();
    return orderUpdatesOn(data as { order_updates?: boolean | null } | null);
  } catch {
    return true;
  }
};

/** How the rider came to have the order (0138); an offer when it cannot be told, as before. */
const riderAlertKind = async (db: Db, orderId: string, riderId: string): Promise<RiderAlertKind> => {
  const { data, error } = await db.rpc("rider_alert_kind", { p_order_id: orderId, p_rider_id: riderId });
  return !error && (data === "own" || data === "assigned") ? data : "offer";
};

/** One SMS to a customer (their login number). Logged without the number; never fails the push. */
const smsTo = async (db: Db, userId: string, kind: SmsKind, values: string[] | null): Promise<string> => {
  if (!values) return "bad values";
  try {
    const { data } = await db.from("profiles").select("phone").eq("id", userId).maybeSingle();
    const result = await sendSms(db, kind, (data as { phone: string | null } | null)?.phone, values);
    if (result !== "sent") console.log(`notify-order: ${kind} SMS not sent (${result})`);
    return result;
  } catch (e) {
    console.log(`notify-order: ${kind} SMS not sent (${e instanceof Error ? e.message : String(e)})`);
    return "failed";
  }
};

/**
 * Delivers one notification to every device of a user (Expo push, or ntfy on the test stack). Returns
 * devices reached; never throws (push.ts), so a push service that is down never stops the SMS.
 */
const sendTo = (db: Db, userId: string, title: string, body: string, data: Record<string, string>, channelId = "orders"): Promise<number> =>
  neverFails(data.status ?? data.role ?? "a", async () => (await pushTo(db, userId, title, body, data, channelId)).devices);

/** messages build (0186): the same push, answering why none was reached (kept with the message); never throws. */
const deliver = async (db: Db, userId: string, title: string, body: string, data: Record<string, string>, channelId = "orders"): Promise<PushOutcome> => {
  let error = "not delivered";
  const devices = await neverFails(data.status ?? data.role ?? "a", async () => {
    const r = await pushTo(db, userId, title, body, data, channelId);
    if (r.error) error = r.error;
    return r.devices;
  }, (line) => {
    error = line.replace(/^notify-order: .*? push not delivered \((.*)\)$/, "$1").slice(0, 300);
    console.error(line);
  });
  return devices > 0 ? { devices } : { devices: 0, error };
};

/** messages build (0186): Account > Messages, through the database's own functions (service role). */
const inbox = (db: Db): InboxDeps => ({
  add: async (args) => {
    const { data, error } = await db.rpc("message_add", args);
    if (error) throw new Error(error.message);
    return String(data);
  },
  report: async (r: MessageResult) => {
    const { error } = await db.rpc("notify_sends_delivered", { p_results: [r] });
    if (error) throw new Error(error.message);
  },
});

/**
 * messages build (0186): a customer message, kept in Account > Messages, pushed (push: false when the customer switched
 * order updates off: kept, not pushed) and its result recorded with the SMS sent alongside. Returns the phones reached.
 */
const tell = (db: Db, m: KeepMessage, data: Record<string, string>, opts: { push?: boolean; sms?: string | null; channelId?: string } = {}): Promise<number> =>
  keepAndSend(inbox(db), m, (extra) => (opts.push === false ? null : deliver(db, m.userId, m.title, m.body, { ...data, ...extra }, opts.channelId)), opts.sms);

const pushTo = async (db: Db, userId: string, title: string, body: string, data: Record<string, string>, channelId: string): Promise<PushOutcome> => {
  if (Deno.env.get("PUSH_PROVIDER") === "ntfy") {
    const base = (Deno.env.get("NTFY_URL") ?? "http://host.docker.internal:4020").replace(/\/$/, "");
    const res = await fetch(`${base}/ration-${userId}`, { method: "POST", headers: { Title: title, Tags: "shopping_bags", Priority: "high" }, body });
    return res.ok ? { devices: 1 } : { devices: 0, error: `ntfy ${res.status}` };
  }
  const { data: tokens } = await db.from("push_tokens").select("token").eq("user_id", userId);
  if (!tokens?.length) return { devices: 0, error: NO_PHONE };
  // EXPO_ACCESS_TOKEN is needed once "enhanced push security" is switched on for the Expo project.
  const accessToken = Deno.env.get("EXPO_ACCESS_TOKEN");
  const res = await fetch("https://exp.host/--/api/v2/push/send", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json", ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}) },
    // channelId: the high-importance "orders" channel both apps create, so alerts pop up on Android;
    // new orders for riders use the delivery app's louder "new_orders" channel.
    body: JSON.stringify(tokens.map((t) => ({ to: t.token, title, body, sound: "default", channelId, priority: "high", data }))),
  });
  const result = (await res.json()) as { data?: { status: string; details?: { error?: string } }[] };
  const dead = tokens.filter((_, i) => result.data?.[i]?.details?.error === "DeviceNotRegistered").map((t) => t.token);
  if (dead.length) await db.from("push_tokens").delete().in("token", dead);
  const reached = tokens.length - dead.length;
  return reached > 0 ? { devices: reached } : { devices: 0, error: result.data?.find((d) => d?.details?.error)?.details?.error ?? "not delivered" };
};

Deno.serve(timed("notify-order", async (req) => {
  const options = handleOptions(req);
  if (options) return options;
  try {
    const auth = req.headers.get("Authorization") ?? "";
    if (!isServiceCall(auth, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"))) throw new HttpError(401, "UNAUTHENTICATED");

    const raw = (await req.json()) as WebhookPayload | SupportPayload | BackInStockPayload | ArrivedPayload | WaitingPayload | AreaOpenPayload | SmsPayload | ProductAddedPayload | PhotoMessagePayload | NudgePayload | MorningPayload | StandingPayload | WaitlistSmsPayload | WaitlistPushPayload | MessagePayload;
    // notify build (0143): the reminders (run_notifier).
    if (raw.type === "NUDGE") {
      const results = await nudge(adminClient(), raw.sends);
      return json({ ok: true, sent: results.filter((r) => r.devices > 0).length, of: results.length });
    }
    // messages build (0186): a message the database kept (message_add with p_push); the result goes back.
    if (raw.type === "MESSAGE") {
      const db = adminClient();
      const results = await sendMessages(raw.sends, (s) => deliver(db, s.user_id, s.title, s.body, messageData(s)), async (r) => {
        const { error } = await db.rpc("notify_sends_delivered", { p_results: [r] });
        if (error) throw new Error(error.message);
      }, console.log, (s) => (isSmsKind(s.sms.kind) ? smsTo(db, s.user_id, s.sms.kind, smsValues(s.sms.kind, "", s.sms.values)) : Promise.resolve("bad values")),
      // rv-msgs (0200): an order update (the 2-day window) is not pushed while the customer has order updates off.
      (userId) => wantsOrderUpdates(db, userId));
      return json({ ok: true, sent: results.filter((r) => r.devices > 0).length, of: results.length });
    }
    if (raw.type === "PHOTO_MESSAGE") {
      const m = photoMessage(String(raw.record.body ?? ""));
      return json({ ok: true, sent: await sendTo(adminClient(), raw.record.user_id, m.title, m.body, { photo_request_id: raw.record.id, role: "customer" }) });
    }
    // morning build (0144): the message before a booking's last delivery.
    if (raw.type === "MORNING") {
      const m = morningEndsMessage(String(raw.record.day_name ?? ""));
      return json({ ok: true, sent: await sendTo(adminClient(), raw.record.user_id, m.title, m.body, { booking_id: raw.record.booking_id, role: "customer" }) });
    }
    // b2border build (0151): the standing order's evening message (always sent: the business's own order).
    if (raw.type === "STANDING") {
      // standing build (0173): the bill of a prepaid one (pay online now, or at the door), and the switch.
      const st = raw as StandingPayload;
      switch (st.kind) {
        // messages build (0186): each kept in Account > Messages (kind standing; the bill opens its order).
        case "bill": {
          const m = standingBillMessage(st.record);
          return json({ ok: true, sent: await tell(adminClient(), { userId: st.record.user_id, kind: "standing", ...m, orderId: st.record.order_id }, { order_id: st.record.order_id, role: "customer" }) });
        }
        case "paused":
        case "resumed": {
          const m = standingSwitchMessage(st.kind === "resumed", st.record.day_name);
          return json({ ok: true, sent: await tell(adminClient(), { userId: st.record.user_id, kind: "standing", ...m }, { role: "customer" }) });
        }
        default: {
          // The 7 pm message (0151/0173).
          const m = standingEveningMessage(st.record);
          return json({ ok: true, sent: await tell(adminClient(), { userId: st.record.user_id, kind: "standing", ...m }, { standing_order_id: st.record.standing_order_id, role: "customer" }) });
        }
      }
    }
    // customer build (0166, R36): "We're now open" by SMS; what went is reported back.
    if (raw.type === "WAITLIST_SMS") {
      const db = adminClient();
      const results = await sendWaitlistSms(raw.sends, (kind, phone) => sendSms(db, kind, phone, []));
      for (const r of results) if (r.result !== "sent") console.log(`notify-order: waitlist SMS not sent (${r.result})`);
      if (results.length) {
        const { error } = await db.rpc("open_waitlist_sms_sent", { p_results: results });
        if (error) console.log(`notify-order: waitlist SMS sent but not recorded (${error.message})`);
      }
      return json({ ok: true, sent: results.filter((r) => r.result === "sent").length, of: results.length });
    }
    // waitlist build (0175, point 132): "We're now open" to the app sign-ups a store's opening told; each
    // result goes back (and is logged there). No login, so no user id: the token the app gave when joining,
    // or on the test stack the sign-up's own ntfy topic.
    if (raw.type === "WAITLIST_PUSH") {
      const db = adminClient();
      const ntfy = Deno.env.get("PUSH_PROVIDER") === "ntfy";
      const results = await sendWaitlistPush(raw.sends, async (messages) => {
        if (ntfy) {
          const base = (Deno.env.get("NTFY_URL") ?? "http://host.docker.internal:4020").replace(/\/$/, "");
          const ids = (Array.isArray(raw.sends) ? raw.sends : []) as { id?: string; token?: string }[];
          const out: (string | null)[] = [];
          for (const m of messages) {
            const id = ids.find((x) => x.token?.trim() === m.to)?.id ?? "unknown";
            const res = await fetch(`${base}/ration-waitlist-${id}`, { method: "POST", headers: { Title: m.title, Tags: "shopping_bags" }, body: m.body });
            out.push(res.ok ? null : `ntfy ${res.status}`);
          }
          return out;
        }
        const accessToken = Deno.env.get("EXPO_ACCESS_TOKEN");
        const res = await fetch("https://exp.host/--/api/v2/push/send", {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json", ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}) },
          body: JSON.stringify(messages.map((m) => ({ ...m, sound: "default", channelId: "orders", priority: "high" }))),
        });
        const result = (await res.json()) as { data?: { status: string; details?: { error?: string } }[] };
        return messages.map((_, i) => (result.data?.[i]?.status === "ok" ? null : result.data?.[i]?.details?.error ?? "not delivered"));
      });
      if (results.length) {
        const { error } = await db.rpc("open_waitlist_push_sent", { p_results: results });
        if (error) console.log(`notify-order: waitlist notifications sent but not recorded (${error.message})`);
      }
      return json({ ok: true, sent: results.filter((r) => r.result === "sent").length, of: results.length });
    }
    if (raw.type === "SMS") {
      const r = raw;
      return json({ ok: true, sms: await smsTo(adminClient(), r.user_id, r.kind, smsValues(r.kind, "", r.values)) });
    }
    if (raw.type === "WAITING") {
      const r = raw.record;
      const db = adminClient();
      const words = waitingMessages(raw.stage, r.order_number, r.channel);
      let sent = 0;
      if (words.staff) {
        for (const userId of raw.to ?? []) sent += await sendTo(db, userId, words.staff.title, words.staff.body, { order_id: r.id, role: r.channel === "b2b" ? "partner" : "staff" });
      }
      // messages build (0186): the customer's part is an order update, kept in Messages.
      if (words.customer) sent += await tell(db, { userId: r.user_id, kind: "order", ...words.customer, orderId: r.id }, { order_id: r.id, status: "waiting" });
      return json({ ok: true, sent });
    }
    if (raw.type === "AREA_OPEN") {
      const r = raw.record;
      const m = areaOpenMessage(r.kind, r.area);
      const db = adminClient();
      // messages build (0186): kept in Messages (kind open), as "We're now open".
      const sent = await tell(db, { userId: r.user_id, kind: "open", ...m }, { store_id: r.store_id, role: "customer" });
      // customer build (0166, R37): reached no phone (no app, or the push failed): it waits again.
      if (!sent && r.id) {
        const { error } = await db.rpc("area_waitlist_not_reached", { p_id: r.id, p_store_id: r.store_id });
        if (error) console.log(`notify-order: an area message reached nobody and could not be put back (${error.message})`);
      }
      return json({ ok: true, sent });
    }
    if (raw.type === "ARRIVED") {
      const r = raw.record;
      const sent = await tell(adminClient(), { userId: r.user_id, kind: "order", title: "Your delivery partner is here", body: `Your delivery partner is at your address with order #${r.order_number}. Please answer their call.`, orderId: r.id }, { order_id: r.id, status: "arrived" });
      return json({ ok: true, sent });
    }
    if (raw.type === "BACK_IN_STOCK") {
      const r = raw.record;
      // messages build (0186): kept in Messages; a tap there opens the product.
      const sent = await tell(adminClient(), { userId: r.user_id, kind: "product", title: "Back in stock", body: `${r.name} is back. Open RationMart to add it to your cart.`, productId: r.product_id }, { product_id: r.product_id, store_id: r.store_id, role: "customer" });
      return json({ ok: true, sent });
    }
    // discover build (0118): a product the customer asked for is in.
    if (raw.type === "PRODUCT_ADDED") {
      const r = raw.record;
      const m = productAddedMessage(r.name);
      const sent = await tell(adminClient(), { userId: r.user_id, kind: "product", ...m, productId: r.product_id }, { product_id: r.product_id, ...(r.store_id ? { store_id: r.store_id } : {}), role: "customer" });
      return json({ ok: true, sent });
    }
    // A support agent replied to a customer's ticket (trigger support_messages_notify, migration 0017).
    if (raw.type === "SUPPORT") {
      const t = raw.record;
      const sent = await sendTo(adminClient(), t.user_id, "Reply from RationMart support", `There is a new reply on your help request #${t.ticket_number}.`, { ticket_id: t.ticket_id, role: "support" });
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
    if (payload.type === "INSERT") {
      let sent = 0;
      if (record.status === "placed" && record.business_snapshot) {
        sent += await alertShop("New B2B order", `Order #${record.order_number} was accepted from your stock. Please pack it.`);
      }
      // The customer: a bill built from their photo to accept, or an order placed at once (cash on
      // delivery or the RATION wallet, 0083) confirmed, as online orders are when their payment arrives.
      const m = newOrderMessage(record);
      const smsKind = orderSmsKind("INSERT", record.status, null);
      const sms = smsKind ? await smsTo(db, record.user_id, smsKind, smsValues(smsKind, record.order_number)) : null;
      // discover build (0118): order-status pushes only while order updates are on (SMS unchanged);
      // a bill to accept is always sent (fixes build). messages build (0186): kept in Messages either way, with the SMS.
      if (m) {
        const push = !followsOrderUpdates(record.status) || (await wantsOrderUpdates(db, record.user_id));
        sent += await tell(db, { userId: record.user_id, kind: "order", ...m, orderId: record.id }, { order_id: record.id, status: record.status }, { push, sms });
      }
      return json({ ok: true, sent, sms });
    }
    if (payload.type !== "UPDATE" || !old_record) return json({ ok: true, skipped: true });

    // morning build (0144): a morning order is quiet (the rider took the round themselves; no doorbell,
    // no SMS at 5:30 am): only the bag at the door, while order updates are on.
    if (record.channel === "morning") {
      const m = old_record.status !== record.status ? morningOrderMessage(record.status) : null;
      if (!m) return json({ ok: true, skipped: true });
      // messages build (0186): kept in Messages even while order updates are off (then not pushed).
      const push = await wantsOrderUpdates(db, record.user_id);
      const sent = await tell(db, { userId: record.user_id, kind: "order", ...m, orderId: record.id }, { order_id: record.id, status: record.status }, { push });
      return push ? json({ ok: true, sent }) : json({ ok: true, skipped: true });
    }
    // Rider alerts: a new assignment (to accept in time), or an order becoming ready for pickup.
    const alert = riderAlert(record, old_record, record.rider_id && record.rider_id !== old_record.rider_id ? await riderAlertKind(db, record.id, record.rider_id) : "offer");
    if (alert && record.rider_id) {
      await sendTo(db, record.rider_id, alert.title, alert.body, { order_id: record.id, role: "rider" }, alert.channelId);
    }

    if (old_record.status === record.status) return json({ ok: true, skipped: true });
    // An online payment arrived for a B2B order accepted from stock: the shop can pack it now.
    if (record.status === "placed" && old_record.status === "pending_payment" && record.business_snapshot) {
      // b2border (0151): or a prepaid standing order unpaid by its day, now paid at the door.
      const m = b2bPackMessage(record.order_number, record.payment_method);
      await alertShop(m.title, m.body);
    }
    const smsKind = orderSmsKind("UPDATE", record.status, old_record.status);
    const sms = smsKind ? await smsTo(db, record.user_id, smsKind, smsValues(smsKind, record.order_number)) : null;
    const message = orderMessage(record.status, record.order_number);
    if (!message) return json({ ok: true, skipped: true, sms });
    // discover build (0118): the customer switched order updates off (Account > Notifications). A
    // bill waiting for them (awaiting_customer) still goes (fixes build). messages build (0186): kept in
    // Messages either way (not pushed while off), with the SMS sent above.
    const push = !followsOrderUpdates(record.status) || (await wantsOrderUpdates(db, record.user_id));
    const sent = await tell(db, { userId: record.user_id, kind: "order", ...message, orderId: record.id }, { order_id: record.id, status: record.status }, { push, sms });
    return push ? json({ ok: true, sent, sms }) : json({ ok: true, skipped: true, sms });
  } catch (e) {
    return errorResponse(e);
  }
}));
