/**
 * POST /what-if  Body: { change, weeks, label }   (an admin, logged in)
 *   aiwait build (To-discuss #317): with piece: k, one piece of the try, signed (pieces.ts); with pieces: [...], the
 *   pieces put together and the try recorded once. The Console sends a try in pieces of 100 weeks.
 * Reports > What-if: tries a change on the simulation (model.ts), records it as the service's
 * recommendation (ai_recommendations) and answers the try as admin_whatif_run shows it. An estimate only: nothing changes for real
 * customers. "Use this value" happens in the Console, through Pricing and margins, after the admin's
 * yes in the confirmation box.
 *
 * It holds no service key. It calls the database with the asking admin's login and the header
 * "x-ration-service: ai", which runs the request as the database role ai_service (0040): it can read
 * admin_whatif_inputs (refused to anyone but an admin, with the second step where they have one) and
 * record the try with ai_record_recommendation (its recommendations record, refused while What-if
 * is off in AI features), and nothing else.
 */
import { createClient } from "npm:@supabase/supabase-js@2";

import { errorResponse, handleOptions, HttpError, json } from "../_shared/http.ts";
import { aiRecordKey } from "../_shared/serviceKey.ts";
import { pieceKey } from "./pieces.ts";
import { requireUser } from "../_shared/supabase.ts";
import { handleWhatIfRequest } from "./handler.ts";
import { timed } from "../_shared/timing.ts";

Deno.serve(timed("what-if", async (req) => {
  const options = handleOptions(req);
  if (options) return options;
  try {
    if (req.method !== "POST") throw new HttpError(405, "METHOD_NOT_ALLOWED");
    await requireUser(req);
    const db = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_ANON_KEY") ?? "", {
      // The AI functions' key (build pay, M2): only they may record a try.
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "", "x-ration-service": "ai", "x-ration-ai-key": await aiRecordKey(Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")) } },
      auth: { persistSession: false },
    });
    const answer = await handleWhatIfRequest(await req.json().catch(() => null), {
      // console build (R29): the limits every AI feature has, before the simulation runs.
      begin: async () => {
        const { error } = await db.rpc("ai_begin", { p_feature: "what_if" });
        if (error) throw new HttpError(error.message.startsWith("AI_TOO_FAST") || error.message.startsWith("AI_LIMIT_REACHED") ? 429 : 403, error.message.split(":")[0] || "FORBIDDEN");
      },
      inputs: async () => {
        const { data, error } = await db.rpc("admin_whatif_inputs");
        if (error) throw new HttpError(error.message.startsWith("FORBIDDEN") ? 403 : 400, error.message.split(":")[0] || "FORBIDDEN");
        return data;
      },
      // aiwait build: the pieces' signing key, from the service key (never the key itself, never sent anywhere).
      secret: () => pieceKey(Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")),
      record: async (run) => {
        const { data, error } = await db.rpc("ai_record_recommendation", { ...run });
        if (error) throw new Error(error.message);
        return String(data);
      },
    });
    return json(answer);
  } catch (e) {
    return errorResponse(e);
  }
}));
