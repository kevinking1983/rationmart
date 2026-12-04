/**
 * POST /add-person  Body: { phone, name?, role, store_id?, member_role? } (role may be "accountant": the CA, Books only)
 * The company owner adds a person (admin_add_person allows only the owner): creates their phone
 * login if needed and sets their role, name, invite and (retailer or store staff) location. A B2B
 * shop's owner or staff may add delivery partners to their own shop (role "rider" with store_id),
 * and its owner may add staff (role "partner" with store_id). While SMS sending is off
 * (SMS_SENDING=off) it also gives them a random fixed login code, queued in public.tester_codes for
 * the test system's fixed login codes, which take it up at their next start (not on production:
 * TESTER_CODES=off). The code is never returned to the browser. With real SMS, people simply get a
 * code by text when they log in.
 */
import { errorResponse, handleOptions, HttpError, json } from "../_shared/http.ts";
import { adminClient, requireUser } from "../_shared/supabase.ts";
import { timed } from "../_shared/timing.ts";

const ROLES = ["customer", "rider", "store_staff", "support", "partner", "admin", "accountant"];

Deno.serve(timed("add-person", async (req) => {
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
    const shopAddsRider = me?.role === "partner" && role === "rider" && typeof store_id === "string";
    const shopAddsStaff = me?.role === "partner" && role === "partner" && typeof store_id === "string";
    if (me?.role !== "admin" && !shopAddsRider && !shopAddsStaff) throw new HttpError(403, "FORBIDDEN");
    if (shopAddsRider || shopAddsStaff) {
      const { data: member } = await db.from("store_members").select("role").eq("store_id", store_id).eq("user_id", user.id).in("role", shopAddsStaff ? ["owner"] : ["owner", "staff"]).maybeSingle();
      if (!member) throw new HttpError(403, "FORBIDDEN");
    } else {
      // Only the company owner adds people with roles: asked before any login is made. An admin
      // login must have passed the second step (the database cannot see it: this uses the service key).
      if (!user.twoStepOk) throw new HttpError(403, "TWO_STEP_REQUIRED");
      const { data: owner, error: ownerError } = await db.rpc("is_owner", { p_uid: user.id });
      if (ownerError) throw new Error(ownerError.message);
      if (owner !== true) throw new HttpError(403, "FORBIDDEN");
    }

    // The login (auth user); its profile row is created by the on-signup trigger. The functions below
    // find the person by it, so it comes first; a login made here is removed again when they refuse
    // (build pay: a shop partner's refused number kept a login nobody agreed to).
    const created = await db.auth.admin.createUser({ phone: `+91${digits}`, phone_confirm: true });
    const existing = !!created.error;
    if (created.error && (created.error as { status?: number }).status !== 422) throw new Error(created.error.message);
    const madeNow = existing ? null : created.data.user?.id ?? null;

    const { data: id, error } = shopAddsRider
      ? await db.rpc("partner_add_delivery_partner", { p_actor: user.id, p_phone: digits, p_name: name ?? null, p_store_id: store_id })
      : shopAddsStaff
        ? await db.rpc("partner_add_staff", { p_actor: user.id, p_phone: digits, p_name: name ?? null, p_store_id: store_id })
        : await db.rpc("admin_add_person", {
            p_actor: user.id,
            p_phone: digits,
            p_name: name ?? null,
            p_role: role,
            p_store_id: store_id ?? null,
            p_member_role: member_role ?? "staff",
          });
    if (error) {
      if (madeNow) {
        const { error: undoError } = await db.auth.admin.deleteUser(madeNow);
        if (undoError) console.error(`add-person: the login made for a refused number could not be removed: ${undoError.message}`);
      }
      throw new Error(error.message);
    }

    // SMS sending is off: a fixed login code, queued for the system's fixed login codes. Only the test
    // system takes the queue up; production (TESTER_CODES=off) sets fixed codes by hand, so nothing is
    // queued there and the Console says so (build pay: it promised a code nothing would send).
    const smsOff = Deno.env.get("SMS_SENDING") === "off";
    const fixedCode = smsOff && Deno.env.get("TESTER_CODES") !== "off";
    if (fixedCode) {
      const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, "0");
      const row = { phone: `91${digits}`, role: role === "store_staff" ? "staff" : role, name: typeof name === "string" && name.trim() ? name.trim() : null, removed: false, created_at: new Date().toISOString() };
      const { data: queued } = await db.from("tester_codes").select("removed").eq("phone", row.phone).maybeSingle();
      const write = queued && !queued.removed ? db.from("tester_codes").update(row).eq("phone", row.phone) : db.from("tester_codes").upsert({ ...row, code });
      const { error: queueError } = await write;
      if (queueError) throw new Error(queueError.message);
    }

    return json({ id, existing, fixed_code: fixedCode, sms_off: smsOff });
  } catch (e) {
    return errorResponse(e);
  }
}));
