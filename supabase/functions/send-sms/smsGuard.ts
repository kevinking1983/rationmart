/**
 * Whether a login code may be sent: Indian mobile numbers only (SMS to other countries is the usual
 * way bots run up an SMS bill), then the database's per-number and per-hour limits
 * (public.sms_send_check, 0063; the overall ceiling an hour is the Console's setting since 0087). The
 * number is passed on only as a hash and its last 4 digits.
 */
export type SmsVerdict = "ok" | "NOT_INDIAN_MOBILE" | "NUMBER_10MIN" | "NUMBER_DAY" | "ALL_HOUR";

export interface GuardOptions {
  check: (args: { p_phone_hash: string; p_phone_tail: string }) => Promise<string>;
}

/** "+91 98765 43210", "919876543210" → "919876543210"; anything that is not an Indian mobile → null. */
export const indianMobile = (raw: string): string | null => {
  const digits = String(raw ?? "").replace(/\D/g, "");
  return /^91[6-9]\d{9}$/.test(digits) ? digits : null;
};

const sha256 = async (text: string): Promise<string> => {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
};

export const guardSms = async (phone: string, opts: GuardOptions): Promise<SmsVerdict> => {
  const number = indianMobile(phone);
  if (!number) return "NOT_INDIAN_MOBILE";
  const verdict = await opts.check({ p_phone_hash: await sha256(number), p_phone_tail: number.slice(-4) });
  return (["ok", "NUMBER_10MIN", "NUMBER_DAY", "ALL_HOUR"].includes(verdict) ? verdict : "ALL_HOUR") as SmsVerdict;
};

/** What the person sees, as an Auth hook error (Auth passes http_code and message on to the app). */
export const hookError = (verdict: Exclude<SmsVerdict, "ok">) => {
  const message = {
    NOT_INDIAN_MOBILE: "Please use an Indian mobile number.",
    NUMBER_10MIN: "Too many codes for this number. Please wait 10 minutes and try again.",
    NUMBER_DAY: "Too many codes for this number today. Please try again tomorrow.",
    ALL_HOUR: "We are sending a lot of codes right now. Please try again in a few minutes.",
  }[verdict];
  return { error: { http_code: verdict === "NOT_INDIAN_MOBILE" ? 400 : 429, message } };
};

/** No code could be sent (the SMS messages are not set up yet, or MSG91 failed): what the person sees. */
export const smsNotSent = () => ({ error: { http_code: 500, message: "We could not send a login code right now. Please try again in a few minutes." } });
