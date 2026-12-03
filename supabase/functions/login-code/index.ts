/**
 * POST /login-code  Body: { phone, token, shouldCreateUser? }
 * The website's and the Console's login-code request with the "are you human?" token: Cloudflare
 * confirms the token, then an SMS code is asked for. Answers { sent: true }, or the refusal with the
 * login service's own words (see handler.ts). Called with the app key before anybody is logged in.
 */
import { createClient } from "npm:@supabase/supabase-js@2";

import { errorResponse, handleOptions, HttpError, json } from "../_shared/http.ts";
import { clientIp, handleLoginCode, turnstileVerify } from "./handler.ts";
import { timed } from "../_shared/timing.ts";

Deno.serve(timed("login-code", async (req) => {
  const options = handleOptions(req);
  if (options) return options;
  try {
    if (req.method !== "POST") throw new HttpError(405, "METHOD_NOT_ALLOWED");
    const secret = Deno.env.get("TURNSTILE_SECRET_KEY") ?? "";
    const answer = await handleLoginCode({
      on: secret.length > 0,
      verify: (token, ip) => turnstileVerify(secret, token, ip),
      // With the app key, exactly as the page would ask; the person's address goes along for the
      // login service's own limits per address.
      sendCode: async (phone, shouldCreateUser, ip) => {
        const auth = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_ANON_KEY") ?? "", {
          auth: { persistSession: false, autoRefreshToken: false },
          global: { headers: ip ? { "X-Forwarded-For": ip } : {} },
        }).auth;
        const { error } = await auth.signInWithOtp({ phone, options: { channel: "sms", shouldCreateUser } });
        if (!error) return null;
        return { message: error.message, status: (error as { status?: number }).status, code: (error as { code?: string }).code };
      },
    }, await req.json().catch(() => null), clientIp(req.headers));
    return json(answer.body, answer.status);
  } catch (e) {
    return errorResponse(e);
  }
}));
