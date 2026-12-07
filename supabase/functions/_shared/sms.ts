/**
 * SMS messages in DLT's format (Console > Settings > SMS messages, migration 0111). Each message has
 * its exact text with {#var#} where a value goes, and the DLT template ID it was approved under; the
 * system sends exactly that text with the values filled in, through MSG91 with the template ID and
 * the sender ID (the DLT header). A message without a template ID, or with no sender ID, is not sent.
 */
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

// customer build (0166, R36): the two waitlist texts ("We're now open"), sent by notify-order (waitlistSms.ts).
// recall build (0195): the recall's safety notice and the instant refund's "done in minutes".
export type SmsKind = "login_otp" | "order_placed" | "out_for_delivery" | "delivered" | "refund_done" | "waitlist_open" | "business_open" | "recall" | "refund_instant";

const SMS_KINDS: readonly string[] = ["login_otp", "order_placed", "out_for_delivery", "delivered", "refund_done", "waitlist_open", "business_open", "recall", "refund_instant"];
/** One of the SMS messages (a database message's SMS names its kind). */
export const isSmsKind = (k: string): k is SmsKind => SMS_KINDS.includes(k);

export interface SmsMessage {
  kind: SmsKind;
  body: string;
  dlt_template_id: string | null;
}

export interface SmsConfig {
  authKey: string;
  senderId: string | null;
  /** MSG91's text SMS address (MSG91_SMS_URL), for a test stack. */
  url?: string;
}

const VAR = "{#var#}";

/**
 * The text to send: each {#var#} replaced by the next value, in order. Null when the values do not fit
 * (a different number of them, a value too long for DLT's 30 characters, or one that is empty).
 */
export const fillSms = (body: string, values: string[]): string | null => {
  const parts = body.split(VAR);
  if (parts.length - 1 !== values.length) return null;
  if (values.some((v) => !v.trim() || v.length > 30)) return null;
  return parts.reduce((out, part, i) => out + part + (i < values.length ? values[i] : ""), "");
};

/** Why a message cannot be sent now, or null when it can. */
export const smsNotReady = (m: SmsMessage | null, cfg: SmsConfig): string | null => {
  if (!m) return "no such message";
  if (!m.dlt_template_id) return "no DLT template ID yet (Console > Settings > SMS messages)";
  if (!cfg.senderId) return "no sender ID yet (Console > Settings > SMS messages)";
  if (!cfg.authKey) return "MSG91_AUTH_KEY is not set";
  return null;
};

/** An Indian mobile as MSG91 takes it ("919876543210"), or null. */
export const smsMobile = (raw: string | null | undefined): string | null => {
  const digits = String(raw ?? "").replace(/\D/g, "");
  const n = digits.length === 10 ? `91${digits}` : digits;
  return /^91[6-9]\d{9}$/.test(n) ? n : null;
};

/** The request that sends one text SMS with its DLT template ID (MSG91's text SMS API, transactional route). */
export const smsRequest = (cfg: SmsConfig, mobile: string, text: string, dltTemplateId: string): { url: string; init: RequestInit } => {
  const q = new URLSearchParams({
    authkey: cfg.authKey,
    mobiles: mobile,
    message: text,
    sender: cfg.senderId ?? "",
    route: "4",
    country: "91",
    DLT_TE_ID: dltTemplateId,
  });
  return { url: `${(cfg.url ?? "https://api.msg91.com/api/sendhttp.php").replace(/\?$/, "")}?${q}`, init: { method: "GET" } };
};

type Db = SupabaseClient;

/** The message and the sender ID from the database (service role). */
export const loadSms = async (db: Db, kind: SmsKind): Promise<{ message: SmsMessage | null; senderId: string | null }> => {
  const [m, s] = await Promise.all([
    db.from("sms_messages").select("kind, body, dlt_template_id").eq("kind", kind).maybeSingle(),
    db.from("sms_settings").select("sender_id").eq("id", true).maybeSingle(),
  ]);
  if (m.error) throw new Error(m.error.message);
  if (s.error) throw new Error(s.error.message);
  return { message: (m.data as SmsMessage | null) ?? null, senderId: ((s.data as { sender_id: string | null } | null)?.sender_id) ?? null };
};

/**
 * Sends one message to one mobile: "sent", or why not ("not ready: ...", "bad values", "bad number",
 * "failed: ..."). SMS_SENDING=off sends nothing. Never throws for a send that fails.
 */
export const sendSms = async (
  db: Db,
  kind: SmsKind,
  phone: string | null | undefined,
  values: string[],
  env: (k: string) => string | undefined = (k) => Deno.env.get(k),
  doFetch: typeof fetch = fetch,
): Promise<string> => {
  if (env("SMS_SENDING") === "off") return "not ready: SMS sending is off";
  const mobile = smsMobile(phone);
  if (!mobile) return "bad number";
  const { message, senderId } = await loadSms(db, kind);
  const cfg: SmsConfig = { authKey: env("MSG91_AUTH_KEY") ?? "", senderId, url: env("MSG91_SMS_URL") };
  const why = smsNotReady(message, cfg);
  if (why) return `not ready: ${why}`;
  const text = fillSms(message!.body, values);
  if (!text) return "bad values";
  const { url, init } = smsRequest(cfg, mobile, text, message!.dlt_template_id!);
  try {
    const res = await doFetch(url, init);
    const body = await res.text();
    // MSG91 answers 200 with a request id, or a JSON/text error.
    return res.ok && !/error|invalid|fail/i.test(body) ? "sent" : `failed: ${res.status} ${smsSafeText(body.slice(0, 200), cfg.authKey)}`;
  } catch (e) {
    // A network error names the whole address, with the auth key, the number and the text (the
    // login code): this answer is logged and kept by the database's calls (hunt-server).
    return `failed: ${smsSafeText(e instanceof Error ? e.message : String(e), cfg.authKey)}`;
  }
};

/** Text safe to log: no address's query (MSG91's key, the number, the message) and never the key itself. */
export const smsSafeText = (text: string, authKey = ""): string => {
  let out = text.replace(/(https?:\/\/[^\s?)"']*)\?[^\s)"']*/gi, "$1?(hidden)");
  if (authKey && authKey.length >= 6) out = out.split(authKey).join("(hidden)");
  return out;
};
