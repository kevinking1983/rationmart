/**
 * POST /delivery-eta  Body: { order_id } (logged in) or { token } (a share link, no login needed)
 * The time on the live map: "About 6 min · 1.8 km by road" from our road map (OSRM_URL), or the
 * distance only when it does not answer within 5 seconds (eta.ts). Answers
 * { on_the_way, source, minutes, metres, stops_before, updated_at }; never the other drops' points.
 * The login check is off in config.toml (the website opens share links for anyone); handler.ts checks.
 */
import { createClient } from "npm:@supabase/supabase-js@2";

import { errorResponse, handleOptions, HttpError, json } from "../_shared/http.ts";
import { adminClient, requireUser } from "../_shared/supabase.ts";
import { createRouteCache, type RoutePoints } from "./eta.ts";
import { handleEta } from "./handler.ts";
import { timed } from "../_shared/timing.ts";

// Shared by every request this worker serves.
const cache = createRouteCache();

const points = async (args: { p_order_id?: string; p_token?: string }): Promise<RoutePoints | null> => {
  const { data, error } = await adminClient().rpc("track_route_points", args);
  if (error) throw new Error(error.message);
  return (data as RoutePoints | null) ?? null;
};

Deno.serve(timed("delivery-eta", async (req) => {
  const options = handleOptions(req);
  if (options) return options;
  try {
    if (req.method !== "POST") throw new HttpError(405, "METHOD_NOT_ALLOWED");
    const answer = await handleEta({
      osrmUrl: Deno.env.get("OSRM_URL") ?? null,
      cache,
      pointsByToken: (token) => points({ p_token: token }),
      checkOrder: async (orderId) => {
        await requireUser(req);
        // As the person: order_rider refuses anyone but the customer, admins and the store's staff.
        const client = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_ANON_KEY") ?? "", {
          global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
          auth: { persistSession: false },
        });
        const { error } = await client.rpc("order_rider", { p_order_id: orderId });
        if (error) throw new HttpError(403, "FORBIDDEN");
      },
      pointsByOrder: (orderId) => points({ p_order_id: orderId }),
    }, await req.json().catch(() => null));
    return json(answer);
  } catch (e) {
    return errorResponse(e);
  }
}));
