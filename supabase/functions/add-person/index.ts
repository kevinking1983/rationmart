/**
 * POST /add-person  Body: { phone, name?, role, store_id?, member_role? }
 * Admins add a person from the Business Console: creates their phone login if needed, sets
 * their role, name, invite and (retailer staff) shop, then sends them a login code. With real
 * SMS the code goes to their phone; with SMS_SENDING=off (test environment) the send-sms hook
 * keeps it in public.login_codes, where admins read it (Business Console > People).
 */
import { errorResponse, handleOptions, HttpError, json } from "../_shared/http.ts";
import { adminClient, requireUser } from "../_shared/supabase.ts";

const ROLES = ["customer", "rider", "store_staff", "support", "partner", "admin"];

Deno.serve(async (req) => {
  const options = handleOptions(req);
  if (options) return options;
  try {
    if (req.method !== "POST") throw new HttpError(405, "METHOD_NOT_ALLOWED");
    const user = await requireUser(req);
    const { phone, name, role, store_id, member_role } = await req.json();
    const digits = String(phone ?? "").replace(/\D/g, "").replace(/^(91|0)(?=\d{10}$)/, "");
    if (!/^[6-9]\d{9}$/.test(digits)) throw new HttpError(400, "INVALID_PHONE");
    if (!ROLES.includes(role)) throw new HttpError(400, "BAD_REQUEST");

    const db = adminClient();
    const { data: me } = await db.from("profiles").select("role").eq("id", user.id).maybeSingle();
    if (me?.role !== "admin") throw new HttpError(403, "FORBIDDEN");

    // The login (auth user); its profile row is created by the on-signup trigger.
    const created = await db.auth.admin.createUser({ phone: `+91${digits}`, phone_confirm: true });
    const existing = !!created.error;
    if (created.error && (created.error as { status?: number }).status !== 422) throw new Error(created.error.message);

    const { data: id, error } = await db.rpc("admin_add_person", {
      p_actor: user.id,
      p_phone: digits,
      p_name: name ?? null,
      p_role: role,
      p_store_id: store_id ?? null,
      p_member_role: member_role ?? "staff",
    });
    if (error) throw new Error(error.message);

    // Same request the login screen makes: Auth generates a code and passes it to send-sms.
    const otp = await fetch(`${Deno.env.get("SUPABASE_URL")}/auth/v1/otp`, {
      method: "POST",
      headers: { apikey: Deno.env.get("SUPABASE_ANON_KEY") ?? "", "Content-Type": "application/json" },
      body: JSON.stringify({ phone: `+91${digits}`, create_user: false }),
    });
    const reply = otp.ok ? null : ((await otp.json().catch(() => ({}))) as { msg?: string; message?: string });
    const codeError = reply ? (reply.msg ?? reply.message ?? `status ${otp.status}`) : null;
    if (codeError) console.error("add-person: login code not sent:", codeError);

    return json({ id, existing, code_sent: !codeError, code_error: codeError });
  } catch (e) {
    return errorResponse(e);
  }
});
