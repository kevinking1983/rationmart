/**
 * POST /reviewer-login  Body: { phone, code, app: "customer" | "delivery" }
 * A reviewer login's fixed code (Console > Settings > Reviewer logins, 0116): answers a session
 * ({ access_token, refresh_token }) for the app to set, or 401 WRONG_CODE. See handler.ts.
 * Called with the app key before anybody is logged in (the gateway's JWT check passes the app key).
 *
 * POST /reviewer-login  Body: { prepare: <login id> }, with an admin's login (0132): makes the
 * reviewer login's account, so the delivery app sends it to the code step. See handler.ts.
 */
import { createClient } from "npm:@supabase/supabase-js@2";

import { errorResponse, handleOptions, HttpError, json } from "../_shared/http.ts";
import { adminClient, requireUser } from "../_shared/supabase.ts";
import { handleReviewerLogin, handleReviewerPrepare, randomPassword, type ReviewerApp, type ReviewerCheck } from "./handler.ts";
import { timed } from "../_shared/timing.ts";

Deno.serve(timed("reviewer-login", async (req) => {
  const options = handleOptions(req);
  if (options) return options;
  try {
    if (req.method !== "POST") throw new HttpError(405, "METHOD_NOT_ALLOWED");
    const db = adminClient();
    const allowed = Deno.env.get("REVIEWER_LOGINS") === "on";
    const body = await req.json().catch(() => null);
    const createUser = async (phone: string) => {
      const { data, error } = await db.auth.admin.createUser({ phone: `+${phone}`, phone_confirm: true });
      if (error || !data.user) throw new Error(error?.message ?? "could not make the login");
      return data.user.id;
    };
    if (body && typeof body === "object" && "prepare" in body) {
      const caller = allowed ? await requireUser(req).catch(() => null) : null;
      const prepared = await handleReviewerPrepare({
        allowed,
        isAdmin: async (id) => {
          const { data } = await db.from("profiles").select("role").eq("id", id).maybeSingle();
          return data?.role === "admin";
        },
        info: async (id) => {
          const { data, error } = await db.rpc("reviewer_login_prepare", { p_login_id: id });
          if (error) throw new Error(error.message);
          return (data as { phone: string; app: ReviewerApp; has_account: boolean } | null) ?? null;
        },
        createUser,
      }, caller, body);
      return json(prepared.body, prepared.status);
    }
    const answer = await handleReviewerLogin({
      allowed,
      check: async (phone, code, app) => {
        const { data, error } = await db.rpc("reviewer_login_check", { p_phone: phone, p_code: code, p_app: app });
        if (error) throw new Error(error.message);
        return data as ReviewerCheck;
      },
      createUser,
      // A login the login service made when the reviewer pressed Continue has its number unconfirmed.
      confirmPhone: async (userId) => {
        const { error } = await db.auth.admin.updateUserById(userId, { phone_confirm: true });
        if (error) throw new Error(error.message);
      },
      setPassword: async (userId, password) => {
        const { error } = await db.auth.admin.updateUserById(userId, { password });
        if (error) throw new Error(error.message);
      },
      // With the service key, as the server (the "are you human?" check is for people's own requests).
      signIn: async (phone, password) => {
        const auth = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "", { auth: { persistSession: false, autoRefreshToken: false } }).auth;
        const { data, error } = await auth.signInWithPassword({ phone: `+${phone}`, password });
        if (error || !data.session) throw new Error(error?.message ?? "could not open the session");
        return data.session;
      },
      ready: async (loginId, userId) => {
        const { data, error } = await db.rpc("reviewer_login_ready", { p_login_id: loginId, p_user_id: userId });
        if (error) throw new Error(error.message);
        return data as { test_order: string | null };
      },
      randomPassword,
    }, body);
    return json(answer.body, answer.status);
  } catch (e) {
    return errorResponse(e);
  }
}));
