/**
 * messages build (0186, review point 150): every message we send a customer is kept in Account > Messages
 * (notify_sends) as a backup to push and SMS. Each customer message notify-order sends is first kept with
 * public.message_add (kind, title, text, the order or product a tap opens), then pushed, and what happened goes
 * back with public.notify_sends_delivered: the phones reached, why not, and the SMS sent with it. The database's
 * own messages (message_add with p_push, type MESSAGE) are pushed here the same way. Kept apart from index.ts so
 * it can be tested without a database or a push service. Keeping a message never stops the push or the SMS.
 */

/** What a message is about (notify_sends.kind): order updates, a business's standing order, a product, "We're now open". */
export type MessageKind = "order" | "standing" | "product" | "open" | (string & Record<never, never>);

export interface KeepMessage {
  userId: string;
  kind: MessageKind;
  title: string;
  body: string;
  orderId?: string | null;
  productId?: string | null;
}

/** What went back to the database for one message. */
export interface MessageResult {
  id: string;
  devices: number;
  error?: string;
  sms?: "sent" | "failed" | "skipped";
}

/** The push's answer: phones reached, and why none when none ("no phone": the customer has no app on a phone). */
export interface PushOutcome {
  devices: number;
  error?: string;
}

/** The error a message carries when the customer switched order updates off (kept, not pushed, not a failure). */
export const SWITCHED_OFF = "switched off";
/** No app on a phone (no push token): kept in Messages only, not a failure. */
export const NO_PHONE = "no phone";

/** The SMS's result in the record: "sent", "skipped" when SMS is not ready (no template, sender ID or key), else "failed"; null: no SMS. */
export const smsState = (result: string | null | undefined): MessageResult["sms"] | undefined => {
  if (result === null || result === undefined || result === "") return undefined;
  if (result === "sent") return "sent";
  if (result.startsWith("not ready")) return "skipped";
  return "failed";
};

/** The arguments of public.message_add for one message (p_push false: notify-order sends it itself). */
export const messageArgs = (m: KeepMessage) => ({
  p_user_id: m.userId,
  p_kind: m.kind,
  p_title: m.title,
  p_body: m.body,
  p_order_id: m.orderId ?? null,
  p_product_id: m.orderId ? null : m.productId ?? null,
  p_push: false,
});

/** The result for one message: the push (or switched off) and the SMS. */
export const messageResult = (id: string, push: PushOutcome | null, sms?: string | null): MessageResult => {
  const out: MessageResult = push
    ? push.devices > 0 ? { id, devices: push.devices } : { id, devices: 0, error: (push.error ?? "not delivered").slice(0, 300) }
    : { id, devices: 0, error: SWITCHED_OFF };
  const s = smsState(sms);
  if (s) out.sms = s;
  return out;
};

export interface InboxDeps {
  /** public.message_add: the new message's id. */
  add: (args: ReturnType<typeof messageArgs>) => Promise<string>;
  /** public.notify_sends_delivered with one result. */
  report: (result: MessageResult) => Promise<void>;
  log?: (line: string) => void;
}

/**
 * Keeps one message, runs its push (null: not pushed, the customer switched order updates off), and reports it with
 * the SMS's result. The push always runs, even when keeping the message failed; returns the phones reached.
 * `sms` may be a promise (the SMS sent alongside); its result is awaited before the report.
 */
export const keepAndSend = async (
  deps: InboxDeps,
  m: KeepMessage,
  push: (data: Record<string, string>) => Promise<PushOutcome> | null,
  sms?: string | null | Promise<string | null>,
): Promise<number> => {
  const log = deps.log ?? console.log;
  let id: string | null = null;
  try {
    id = await deps.add(messageArgs(m));
  } catch (e) {
    log(`notify-order: a ${m.kind} message not kept in Messages (${e instanceof Error ? e.message : String(e)})`);
  }
  const running = push(id ? { message_id: id } : {});
  const outcome = running ? await running : null;
  const smsResult = await sms;
  if (id) {
    await deps.report(messageResult(id, outcome, smsResult)).catch((e) =>
      log(`notify-order: a ${m.kind} message sent but its result not kept (${e instanceof Error ? e.message : String(e)})`)
    );
  }
  return outcome?.devices ?? 0;
};

// The database's own messages (message_add with p_push, type MESSAGE) ----------------------------------------------

export interface MessageSend {
  id: string;
  user_id: string;
  kind?: string;
  title: string;
  body: string;
  order_id?: string;
  product_id?: string;
  /**
   * recall build (0195): an SMS to send with it (a kind of Console > Settings > SMS messages and its values, in
   * order), e.g. a recall's safety notice; its result is reported with the push's.
   */
  sms?: { kind: string; values: string[] };
}

/** A send's SMS when it is well formed (a plain kind word and text values), else none. */
const smsOf = (x: unknown): MessageSend["sms"] => {
  const v = x as { kind?: unknown; values?: unknown } | null;
  if (!v || typeof v.kind !== "string" || !/^[a-z][a-z_]{1,29}$/.test(v.kind) || !Array.isArray(v.values) || !v.values.every((y) => typeof y === "string")) return undefined;
  return { kind: v.kind, values: v.values as string[] };
};

/** The entries that make sense (an id, a customer, words), each once. */
export const messageSends = (sends: unknown): MessageSend[] => {
  const seen = new Set<string>();
  const out: MessageSend[] = [];
  for (const s of Array.isArray(sends) ? (sends as Partial<MessageSend>[]) : []) {
    if (typeof s?.id !== "string" || !s.id || typeof s.user_id !== "string" || !s.user_id || typeof s.body !== "string" || !s.body.trim() || seen.has(s.id)) continue;
    seen.add(s.id);
    const sms = smsOf(s.sms);
    out.push({ id: s.id, user_id: s.user_id, kind: s.kind, title: String(s.title ?? "RationMart"), body: s.body, order_id: s.order_id, product_id: s.product_id, ...(sms ? { sms } : {}) });
  }
  return out;
};

/** A message's push data: flat strings; a tap marks it read (message_id) and opens the order when it has one. */
export const messageData = (s: MessageSend): Record<string, string> => {
  const d: Record<string, string> = { message_id: s.id, role: "customer" };
  if (s.kind) d.message_kind = s.kind;
  if (s.order_id) d.order_id = s.order_id;
  if (s.product_id) d.product_id = s.product_id;
  return d;
};

/**
 * rv-msgs (0200): the database's messages that are order updates follow the customer's Order updates switch
 * (Account > Notifications: "when your order is packed, on its way and delivered"), as notify-order's own order
 * updates do: kept in Messages, not pushed while it is off. The 2-day window ("Your delivery time", "New delivery
 * time", 0194) is one; Messages labels it an order update. Not the redelivery offer (it needs an answer, as a bill
 * to accept does) nor a recall's safety notice.
 */
export const ORDER_UPDATE_KINDS: readonly string[] = ["order", "delivery_window"];
export const followsOrderUpdatesKind = (kind: string | null | undefined): boolean => !!kind && ORDER_UPDATE_KINDS.includes(kind);

/**
 * Pushes each database message and reports each result as soon as it is known; one failure never stops the rest.
 * sms (recall build, 0195): sends the SMS a message carries (its result: "sent", or why not); a failed SMS never
 * stops the push, nor the push the SMS.
 * orderUpdatesOn (rv-msgs, 0200): the customer's Order updates switch; an order update is not pushed while it is
 * off (reported "switched off"). Without it every message is pushed.
 */
export const sendMessages = async (
  sends: unknown,
  push: (s: MessageSend) => Promise<PushOutcome>,
  report: (r: MessageResult) => Promise<void>,
  log: (line: string) => void = console.log,
  sms?: (s: MessageSend & { sms: NonNullable<MessageSend["sms"]> }) => Promise<string>,
  orderUpdatesOn?: (userId: string) => Promise<boolean>,
): Promise<MessageResult[]> => {
  const out: MessageResult[] = [];
  for (const s of messageSends(sends)) {
    let r: MessageResult;
    let smsResult: string | null = null;
    if (s.sms && sms) {
      try {
        smsResult = await sms(s as MessageSend & { sms: NonNullable<MessageSend["sms"]> });
      } catch (e) {
        smsResult = `failed: ${e instanceof Error ? e.message.slice(0, 100) : String(e).slice(0, 100)}`;
      }
    }
    try {
      const off = followsOrderUpdatesKind(s.kind) && orderUpdatesOn !== undefined && !(await orderUpdatesOn(s.user_id).catch(() => true));
      r = messageResult(s.id, off ? null : await push(s), smsResult);
    } catch (e) {
      r = { id: s.id, devices: 0, error: e instanceof Error ? e.message.slice(0, 200) : String(e).slice(0, 200) };
      const st = smsState(smsResult);
      if (st) r.sms = st;
    }
    out.push(r);
    await report(r).catch((e) => log(`notify-order: a message sent but its result not kept (${e instanceof Error ? e.message : String(e)})`));
  }
  return out;
};
