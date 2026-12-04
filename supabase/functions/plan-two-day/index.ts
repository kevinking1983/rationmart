/**
 * POST /plan-two-day  The nightly 2-day plan (fixed rules, no AI; planner.ts).
 *
 *   { due: true }                        with the service key: the database's job every 10 minutes
 *                                        (run_two_day_jobs, 0068) once a slot's bookings close; plans
 *                                        every slot past its cut-off that has none.
 *   { store_id, slot_start }             staff or an admin: make (or make again) a slot's plan now.
 *   { action: "move", store_id, slot_start, order_id, rider_id }
 *                                        staff or an admin: one order to another rostered rider.
 *
 * Reads the slot through two_day_plan_input (pins, weights and drops only) and saves through
 * two_day_plan_save, which checks the hard limits again. Travel: OSRM (OSRM_URL) only. When the
 * road-map engine is off or down no plan is saved (no silent straight-line backup, decided 23 Nov
 * 2026): the admins are alerted (two_day_road_map_down) and the answer is ROAD_MAP_OFF ("Road map
 * engine is off: plan not released"); the 10-minute job tries again while the slot has no plan.
 * It checks the caller itself: verify_jwt = false in supabase/config.toml.
 */
import { createClient } from "npm:@supabase/supabase-js@2";

import { errorResponse, handleOptions, HttpError, json } from "../_shared/http.ts";
import { adminClient, requireUser } from "../_shared/supabase.ts";
import { makePlan, moveOrder, type Plan, PlanError, type PlanInput } from "./planner.ts";
import { isServiceCall } from "./service.ts";
import { travelMatrix } from "./travel.ts";
import { timed } from "../_shared/timing.ts";
import { isServiceCall } from "../_shared/serviceKey.ts";

type Db = ReturnType<typeof adminClient>;

interface DbInput {
  store: { id: string; name: string; lat: number; lng: number };
  slot_start: string;
  slot_end: string;
  depart_at: string;
  rules: { stop_min: number; area_radius_m: number; avg_speed_kmh: number; road_factor: number };
  riders: { rider_id: string; vehicle_type: string; max_kg: number; max_drops: number }[];
  orders: { order_id: string; lat: number; lng: number; kg: number; drops: number }[];
}

const rpc = async <T>(db: Db, fn: string, args: Record<string, unknown>): Promise<T> => {
  const { data, error } = await db.rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
};

const toInput = (d: DbInput): PlanInput => ({
  depot: { lat: Number(d.store.lat), lng: Number(d.store.lng) },
  slotStart: Date.parse(d.slot_start),
  slotEnd: Date.parse(d.slot_end),
  departAt: Date.parse(d.depart_at),
  stopMin: Number(d.rules.stop_min),
  areaRadiusM: Number(d.rules.area_radius_m),
  riders: d.riders.map((r) => ({ ...r, max_kg: Number(r.max_kg), max_drops: Number(r.max_drops) })),
  orders: d.orders.map((o) => ({ ...o, lat: Number(o.lat), lng: Number(o.lng), kg: Number(o.kg), drops: Number(o.drops) })),
});

const load = async (db: Db, storeId: string, slotStart: string) => {
  const raw = await rpc<DbInput>(db, "two_day_plan_input", { p_store_id: storeId, p_slot_start: slotStart });
  const input = toInput(raw);
  const matrix = await travelMatrix([input.depot, ...input.orders], {
    osrmUrl: Deno.env.get("OSRM_URL"),
    avgSpeedKmh: Number(raw.rules.avg_speed_kmh),
    roadFactor: Number(raw.rules.road_factor),
  });
  // No silent straight-line plan: the admins are alerted and nothing is saved or released.
  if (matrix.source !== "osrm") {
    await rpc<null>(db, "two_day_road_map_down", { p_store_id: storeId, p_slot_start: raw.slot_start, p_why: matrix.why ?? "off" });
    throw new HttpError(503, "ROAD_MAP_OFF");
  }
  return { raw, input, matrix };
};

const toJson = (plan: Plan, travel: string, note: string | null) => ({
  travel,
  note,
  routes: plan.routes.map((r) => ({ rider_id: r.rider_id, distance_m: r.distance_m, stops: r.stops.map((s) => ({ order_id: s.order_id, eta: new Date(s.eta).toISOString() })) })),
});

const planSlot = async (db: Db, storeId: string, slotStart: string, actor: string | null) => {
  const { raw, input, matrix } = await load(db, storeId, slotStart);
  if (!input.riders.length && input.orders.length) throw new HttpError(400, "NO_RIDERS");
  const plan = makePlan(input, matrix);
  const note = plan.unplanned.length ? `${plan.unplanned.length} order(s) did not fit any rider: assign them by hand or roster another rider.` : null;
  const id = await rpc<string>(db, "two_day_plan_save", { p_store_id: storeId, p_slot_start: raw.slot_start, p_plan: toJson(plan, matrix.source, note), p_actor: actor });
  return { plan_id: id, travel: matrix.source, unplanned: plan.unplanned.length };
};

Deno.serve(timed("plan-two-day", async (req) => {
  const options = handleOptions(req);
  if (options) return options;
  try {
    if (req.method !== "POST") throw new HttpError(405, "METHOD_NOT_ALLOWED");
    const body = await req.json().catch(() => ({}));
    const auth = req.headers.get("Authorization") ?? "";
    const db = adminClient();

    if (body.due === true) {
      if (!isServiceCall(auth, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"))) throw new HttpError(401, "UNAUTHENTICATED");
      const due = await rpc<{ store_id: string; slot_start: string }[]>(db, "two_day_due_slots", {});
      const done = [];
      for (const s of due ?? []) {
        try {
          done.push({ ...s, ...(await planSlot(db, s.store_id, s.slot_start, null)) });
        } catch (e) {
          done.push({ ...s, error: e instanceof Error ? e.message : String(e) });
        }
      }
      return json({ planned: done });
    }

    // Staff or an admin of the godown: reading the slot's plan as them checks it (FORBIDDEN otherwise).
    const user = await requireUser(req);
    const storeId = String(body.store_id ?? "");
    const slotStart = String(body.slot_start ?? "");
    if (!storeId || !slotStart) throw new HttpError(400, "BAD_REQUEST");
    const asUser = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_ANON_KEY") ?? "", {
      global: { headers: { Authorization: auth } },
      auth: { persistSession: false },
    });
    const view = await rpc<{ plan: { status: string } | null; routes: { rider_id: string; stops: { order_id: string }[] }[] }>(
      asUser as unknown as Db, "admin_two_day_plan", { p_store_id: storeId, p_slot_start: slotStart });

    if (body.action === "move") {
      if (!view.plan) throw new HttpError(400, "PLAN_NOT_FOUND");
      const { raw, input, matrix } = await load(db, storeId, slotStart);
      const current = new Map(view.routes.map((r) => [r.rider_id, r.stops.map((s) => s.order_id)]));
      let plan: Plan;
      try {
        plan = moveOrder(input, matrix, current, String(body.order_id ?? ""), String(body.rider_id ?? ""));
      } catch (e) {
        if (e instanceof PlanError) throw new HttpError(400, e.message);
        throw e;
      }
      const id = await rpc<string>(db, "two_day_plan_save", {
        p_store_id: storeId, p_slot_start: raw.slot_start, p_plan: toJson(plan, matrix.source, null), p_actor: user.id, p_moving: view.plan?.status === "released",
      });
      return json({ plan_id: id, travel: matrix.source, unplanned: plan.unplanned.length });
    }

    return json(await planSlot(db, storeId, slotStart, user.id));
  } catch (e) {
    return errorResponse(e);
  }
}));
