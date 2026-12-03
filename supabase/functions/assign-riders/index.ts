/**
 * POST /assign-riders  {}  with the service key: started by the database just after an order needs a
 * rider (packing or ready with nobody, or its rider taken away) or a rider is freed (checkout build,
 * 0156; next-level review point 26 A). pg_net sends the call only after the commit, so the store's
 * "Start packing" (and the customer's order before it) is answered first and the rider is picked here,
 * by public.run_rider_assign: auto_assign_rider exactly as before (the heavy-order rule, trips, the
 * nearest free rider, the accept timer). The same run goes every minute (ration-rider-assign) for the
 * retry and the Console's no-rider alert. A fixed rule the team sets, not AI.
 * It checks the caller itself: verify_jwt = false in supabase/config.toml.
 */
import { adminClient } from "../_shared/supabase.ts";
import { timed } from "../_shared/timing.ts";
import { type AssignRun, handleAssign } from "./run.ts";

Deno.serve(timed("assign-riders", (req) =>
  handleAssign(req, {
    serviceKey: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),
    run: async () => {
      const { data, error } = await adminClient().rpc("run_rider_assign");
      if (error) throw new Error(error.message);
      return data as AssignRun;
    },
  })));
