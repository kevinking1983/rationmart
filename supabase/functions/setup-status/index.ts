/**
 * POST /setup-status  {}  (an admin's login): for the Console's "Built, waiting for you" card (needs build,
 * review point 209). Answers, for each key the functions use, only whether it is present (never its value),
 * and for each Edge Function whether it answers at its address. Only reads; changes nothing.
 */
import { errorResponse, handleOptions, HttpError, json } from "../_shared/http.ts";
import { adminClient, requireUser } from "../_shared/supabase.ts";
import { timed } from "../_shared/timing.ts";
import { functionStates, keyStates } from "./check.ts";

Deno.serve(timed("setup-status", async (req) => {
  const options = handleOptions(req);
  if (options) return options;
  try {
    if (req.method !== "POST") throw new HttpError(405, "METHOD_NOT_ALLOWED");
    const user = await requireUser(req);
    const { data: me, error } = await adminClient().from("profiles").select("role").eq("id", user.id).maybeSingle();
    if (error) throw new Error(error.message);
    if (me?.role !== "admin") throw new HttpError(403, "FORBIDDEN");
    const keys = keyStates((k) => Deno.env.get(k));
    const functions = await functionStates(Deno.env.get("SUPABASE_URL") ?? "");
    return json({ at: new Date().toISOString(), keys, functions });
  } catch (e) {
    return errorResponse(e);
  }
}));
