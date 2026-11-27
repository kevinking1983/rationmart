/**
 * Supabase Auth "Send SMS" hook backed by MSG91.
 * Configure in Dashboard > Authentication > Hooks > Send SMS with this function's URL and
 * the hook secret (SEND_SMS_HOOK_SECRET). verify_jwt = false in supabase/config.toml.
 * Payload: { user: { phone }, sms: { otp } }
 *
 * SMS_SENDING=off (before MSG91 is set up): nothing is sent. People with a fixed login code log in
 * with it ([auth.sms.test_otp], from the system's settings), which Auth checks without calling this
 * hook; everyone else simply never receives a code.
 *
 * Every SMS is paid, so before sending (smsGuard.ts): Indian mobile numbers only, and the limits in
 * public.sms_send_check (0063): 3 codes to a number in 10 minutes, 10 in a day, and the overall
 * ceiling an hour from Console > Settings > Login codes (0087; 300 to start). Every answer is
 * counted per hour for the Console's graph and alerts. A refusal goes back to Auth as a hook error,
 * which the app shows.
 */
import { Webhook } from "npm:standardwebhooks@1";

import { json } from "../_shared/http.ts";
import { adminClient } from "../_shared/supabase.ts";
import { guardSms, hookError } from "./smsGuard.ts";

interface SendSmsPayload {
  user: { phone: string };
  sms: { otp: string };
}

Deno.serve(async (req) => {
  const secret = Deno.env.get("SEND_SMS_HOOK_SECRET") ?? "";
  const authKey = Deno.env.get("MSG91_AUTH_KEY") ?? "";
  const templateId = Deno.env.get("MSG91_OTP_TEMPLATE_ID") ?? "";
  const sendingOff = Deno.env.get("SMS_SENDING") === "off";
  if (!secret || (!sendingOff && (!authKey || !templateId))) return json({ error: "SMS hook not configured" }, 500);

  const raw = await req.text();
  const headers = Object.fromEntries(req.headers);
  let payload: SendSmsPayload;
  try {
    const wh = new Webhook(secret.replace("v1,whsec_", ""));
    payload = wh.verify(raw, headers) as SendSmsPayload;
  } catch {
    return json({ error: "INVALID_SIGNATURE" }, 401);
  }

  if (sendingOff) {
    console.log(`send-sms: sending is off; no code sent to a number ending ${payload.user.phone.slice(-4)}`);
    return json({});
  }

  // Reviewer logins (Console > Settings, 0116) log in with their fixed code: nothing is sent or counted.
  const { data: reviewer, error: reviewerError } = await adminClient().rpc("reviewer_login_skips_sms", { p_phone: payload.user.phone });
  if (!reviewerError && reviewer === true) {
    console.log(`send-sms: a reviewer login; no code sent to a number ending ${payload.user.phone.slice(-4)}`);
    return json({});
  }

  const verdict = await guardSms(payload.user.phone, {
    check: async (args) => {
      const { data, error } = await adminClient().rpc("sms_send_check", args);
      if (error) throw new Error(error.message);
      return String(data);
    },
  });
  if (verdict !== "ok") {
    console.log(`send-sms: refused (${verdict}) for a number ending ${payload.user.phone.slice(-4)}`);
    return json(hookError(verdict));
  }

  // MSG91 OTP API with a DLT-approved template that contains the ##OTP## variable.
  const base = (Deno.env.get("MSG91_BASE_URL") ?? "https://control.msg91.com").replace(/\/$/, "");
  const res = await fetch(`${base}/api/v5/otp`, {
    method: "POST",
    headers: { authkey: authKey, "Content-Type": "application/json" },
    body: JSON.stringify({ template_id: templateId, mobile: payload.user.phone.replace(/^\+/, ""), otp: payload.sms.otp, otp_expiry: 10 }),
  });
  if (!res.ok) return json({ error: "SMS_SEND_FAILED", detail: await res.text() }, 500);
  return json({});
});
