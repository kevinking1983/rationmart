/**
 * POST /morning-route  { day }  with the service key: the database's nightly job (run_morning_jobs,
 * 0144) once a morning's orders are made. Puts each store's doors in driving order by the road map
 * (OSRM, OSRM_URL; route.ts) and saves it through morning_route_save, which leaves a store alone once
 * a rider has taken a round. When the road map is off or down nothing is saved: the database's own
 * order (nearest by straight line) stands, as the pick list and the delivery app say.
 * It checks the caller itself: verify_jwt = false in supabase/config.toml.
 */
import { errorResponse, handleOptions, HttpError, json } from "../_shared/http.ts";
import { adminClient } from "../_shared/supabase.ts";
import { isServiceCall } from "../plan-two-day/service.ts";
import { travelMatrix } from "../plan-two-day/travel.ts";
import { doorOrder } from "./route.ts";
import { timed } from "../_shared/timing.ts";
import { isServiceCall } from "../_shared/serviceKey.ts";

interface StoreDoors {
  store_id: string;
  lat: number;
  lng: number;
  doors: { order_id: string; lat: number; lng: number }[];
}

Deno.serve(timed("morning-route", async (req) => {
  const options = handleOptions(req);
  if (options) return options;
  try {
    if (req.method !== "POST") throw new HttpError(405, "METHOD_NOT_ALLOWED");
    if (!isServiceCall(req.headers.get("Authorization"), Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"))) throw new HttpError(401, "UNAUTHENTICATED");
    const body = await req.json().catch(() => ({}));
    const day = String(body.day ?? "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new HttpError(400, "BAD_REQUEST");
    const db = adminClient();
    const { data, error } = await db.rpc("morning_route_input", { p_day: day });
    if (error) throw new Error(error.message);
    const done = [];
    for (const s of (data ?? []) as StoreDoors[]) {
      const points = [{ lat: Number(s.lat), lng: Number(s.lng) }, ...s.doors.map((d) => ({ lat: Number(d.lat), lng: Number(d.lng) }))];
      const matrix = await travelMatrix(points, { osrmUrl: Deno.env.get("OSRM_URL"), avgSpeedKmh: 20, roadFactor: 1.4 });
      if (matrix.source !== "osrm") {
        done.push({ store_id: s.store_id, travel: matrix.source, why: matrix.why ?? null });
        continue;
      }
      const order = doorOrder(matrix, s.doors.length).map((i) => s.doors[i].order_id);
      const saved = await db.rpc("morning_route_save", { p_day: day, p_store_id: s.store_id, p_order_ids: order });
      done.push({ store_id: s.store_id, travel: "osrm", doors: saved.error ? null : saved.data, error: saved.error?.message ?? null });
    }
    return json({ day, stores: done });
  } catch (e) {
    return errorResponse(e);
  }
}));
