// Ride simulation worker for the test environment. Started by `npm run test-env -- start`; never
// part of a live setup (the Business Console only offers simulations while this worker reports in).
//
// Picks up simulations queued in the Business Console, plans each one (plan.mjs, with a road route),
// and plays its steps through public.sim_run_step as their time comes. A restart resumes where it
// stopped. Needs SIM_SUPABASE_URL and SIM_SERVICE_ROLE_KEY (or SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY).

import { createClient } from "@supabase/supabase-js";

import { buildPlan } from "./plan.mjs";
import { fetchRoute } from "./route.mjs";

const url = process.env.SIM_SUPABASE_URL || process.env.SUPABASE_URL;
const key = process.env.SIM_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("Set SIM_SUPABASE_URL and SIM_SERVICE_ROLE_KEY.");
  process.exit(1);
}
const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const log = (...a) => console.log(new Date().toLocaleTimeString("en-IN"), ...a);

/** Simulations being played: id -> { steps, next } */
const playing = new Map();

const heartbeat = async () => {
  const { error } = await db.rpc("sim_worker_heartbeat");
  if (error) log("heartbeat failed:", error.message);
};

const one = async (q) => {
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return data;
};

/** Everything the planner needs, read with the service role. */
const prepare = async (sim) => {
  const c = sim.config;
  const store = await one(db.from("stores").select("id, kind, lat, lng, promised_minutes, order_mode, confirm_minutes, slot_lead_days, delivery_mode").eq("id", c.store_id).single());
  const address = await one(db.from("addresses").select("lat, lng").eq("id", c.address_id).single());
  const windows = store.kind === "godown" ? await one(db.from("delivery_slot_windows").select("start_time, end_time").eq("store_id", store.id).eq("is_active", true)) : [];
  // Who acts for the store or shop: one of its people, else the admin who started the simulation.
  const members = await one(db.from("store_members").select("user_id, role").eq("store_id", store.id).in("role", ["owner", "staff"]));
  const memberId = (members.find((m) => m.role === "staff") ?? members.find((m) => m.role === "owner"))?.user_id;
  const riderId = c.delivery?.rider_id;
  const riderLocation = riderId ? (await one(db.from("rider_locations").select("lat, lng").eq("rider_id", riderId).maybeSingle())) ?? null : null;
  const route = await fetchRoute({ lat: store.lat, lng: store.lng }, address, { vary: c.hiccups !== false });
  if (!route) log(`no road route for ${sim.id.slice(0, 8)}; using a curve`);
  return buildPlan({
    config: c,
    store,
    address,
    windows,
    route,
    riderLocation,
    people: { staff: store.kind === "retailer" ? undefined : memberId, shop: store.kind === "retailer" ? memberId : undefined },
  });
};

const startQueued = async () => {
  const queued = await one(db.from("admin_simulations").select("id, config").eq("status", "queued").order("created_at").limit(5));
  for (const sim of queued) {
    try {
      const plan = await prepare(sim);
      const { error } = await db.rpc("sim_set_plan", { p_id: sim.id, p_plan: plan });
      if (error) throw new Error(error.message);
      playing.set(sim.id, { steps: plan.steps, next: 0 });
      log(`started ${sim.id.slice(0, 8)}: ${plan.summary.kind}, ${plan.steps.length} steps, ${plan.summary.play_seconds}s on screen, ${plan.summary.recorded_minutes} min recorded`);
    } catch (e) {
      log(`could not plan ${sim.id.slice(0, 8)}:`, e.message);
      await db.rpc("sim_fail", { p_id: sim.id, p_error: `Could not plan: ${e.message}` });
    }
  }
};

/** Picks up running simulations after a restart, and drops ones that were stopped. */
const syncRunning = async () => {
  const running = await one(db.from("admin_simulations").select("id, step, plan").eq("status", "running"));
  const ids = new Set(running.map((s) => s.id));
  for (const id of playing.keys()) if (!ids.has(id)) playing.delete(id);
  for (const s of running) {
    if (!playing.has(s.id) && s.plan?.steps) playing.set(s.id, { steps: s.plan.steps, next: s.step + 1 });
  }
};

const playDue = async () => {
  const now = Date.now();
  for (const [id, sim] of playing) {
    while (sim.next < sim.steps.length && Date.parse(sim.steps[sim.next].play_at) <= now) {
      const step = sim.steps[sim.next];
      // Catching up after a pause: only the latest due position matters.
      const following = sim.steps[sim.next + 1];
      if (step.action === "position" && following?.action === "position" && Date.parse(following.play_at) <= now) {
        sim.next++;
        continue;
      }
      const { data, error } = await db.rpc("sim_run_step", { p_id: id, p_step: step });
      if (error) {
        log(`step ${step.index} (${step.action}) failed for ${id.slice(0, 8)}:`, error.message);
        await db.rpc("sim_fail", { p_id: id, p_error: `Step ${step.index} (${step.action}): ${error.message}` });
        playing.delete(id);
        break;
      }
      if (data?.skipped && data.status && data.status !== "running") {
        playing.delete(id); // stopped from the console
        break;
      }
      sim.next++;
      if (step.action === "finish") {
        log(`finished ${id.slice(0, 8)}`);
        playing.delete(id);
        break;
      }
    }
  }
};

let busy = false;
let lastBeat = 0;
let lastSync = 0;
const tick = async () => {
  if (busy) return;
  busy = true;
  try {
    const now = Date.now();
    if (now - lastBeat > 30_000) {
      lastBeat = now;
      await heartbeat();
    }
    if (now - lastSync > 3_000) {
      lastSync = now;
      await startQueued();
      await syncRunning();
    }
    await playDue();
  } catch (e) {
    log("tick failed:", e.message);
  } finally {
    busy = false;
  }
};

log("ride simulator ready");
await heartbeat();
setInterval(tick, 400);
