/**
 * customer build (0166, R36): "We're now open" to the waitlist without a login, by SMS. The database's
 * timed job (run_open_waitlist_sms) posts a batch (type WAITLIST_SMS): one entry per number, with the
 * sign-ups it covers. Each is sent with the text of Console > Settings > SMS messages (no values) and
 * what happened goes back (open_waitlist_sms_sent): "sent", "not ready: ..." or why it failed. Never
 * logs the number. Kept apart from index.ts so it can be tested without a database.
 */
import type { SmsKind } from "../_shared/sms.ts";

export type WaitlistSmsKind = Extract<SmsKind, "waitlist_open" | "business_open">;

export interface WaitlistSmsSend {
  ids: string[];
  phone: string;
  kind: WaitlistSmsKind;
}

export interface WaitlistSmsResult {
  ids: string[];
  result: string;
}

const KINDS: readonly string[] = ["waitlist_open", "business_open"];

/** Sends every entry, one at a time; a failure on one never stops the others. Entries that make no sense are left out. */
export const sendWaitlistSms = async (
  sends: unknown,
  send: (kind: WaitlistSmsKind, phone: string) => Promise<string>,
): Promise<WaitlistSmsResult[]> => {
  const out: WaitlistSmsResult[] = [];
  for (const s of Array.isArray(sends) ? (sends as Partial<WaitlistSmsSend>[]) : []) {
    const ids = Array.isArray(s?.ids) ? s.ids.filter((x): x is string => typeof x === "string" && x.length > 0) : [];
    if (!ids.length || typeof s?.phone !== "string" || !KINDS.includes(String(s?.kind))) continue;
    let result: string;
    try {
      result = await send(s.kind as WaitlistSmsKind, s.phone);
    } catch (e) {
      result = `failed: ${e instanceof Error ? e.message.slice(0, 200) : "error"}`;
    }
    out.push({ ids, result });
  }
  return out;
};
