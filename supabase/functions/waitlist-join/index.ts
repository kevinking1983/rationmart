/**
 * POST /waitlist-join  Body: { name, phone, area, lat?, lng?, pincode?, consent, from: "web" | "app", device, token?, push_token? }
 * The waitlist without a login (0139, waitlist build): see handler.ts. Called with the app key before
 * anybody is logged in (verify_jwt off in config.toml); the database function it calls takes only the
 * service key.
 */
import { clientIp, turnstileVerify } from "../login-code/handler.ts";
import { errorResponse, handleOptions, HttpError, json } from "../_shared/http.ts";
import { adminClient } from "../_shared/supabase.ts";
import { handleWaitlistJoin, keyedHash } from "./handler.ts";
import { timed } from "../_shared/timing.ts";

Deno.serve(timed("waitlist-join", async (req) => {
  const options = handleOptions(req);
  if (options) return options;
  try {
    if (req.method !== "POST") throw new HttpError(405, "METHOD_NOT_ALLOWED");
    const secret = Deno.env.get("TURNSTILE_SECRET_KEY") ?? "";
    // The service key doubles as the hashing key: it never leaves the server.
    const hashKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    const answer = await handleWaitlistJoin({
      checkOn: secret.length > 0,
      verify: (token, ip) => turnstileVerify(secret, token, ip, fetch, "waitlist"),
      hash: (text) => keyedHash(hashKey, text),
      join: async (args) => {
        const { data, error } = await adminClient().rpc("waitlist_join_open", args);
        if (error) throw error;
        return data as { status?: string } | null;
      },
    }, await req.json().catch(() => null), clientIp(req.headers));
    return json(answer.body, answer.status);
  } catch (e) {
    return errorResponse(e);
  }
}));
