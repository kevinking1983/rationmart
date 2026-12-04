/**
 * assign-riders' answer, kept apart from Deno.serve so it can be tested (assign.test.ts): only the
 * database (the service key) may start it; one run of public.run_rider_assign takes every waiting order.
 */
import { errorResponse, handleOptions, HttpError, json } from "../_shared/http.ts";

/** What one run did (public.run_rider_assign, 0156). */
export interface AssignRun {
  assigned: number;
  waiting: number;
  alerted: number;
}

export interface AssignDeps {
  /** The service key the caller must send (SUPABASE_SERVICE_ROLE_KEY). */
  serviceKey: string | undefined;
  /** Runs public.run_rider_assign once. */
  run: () => Promise<AssignRun>;
}

export const handleAssign = async (req: Request, deps: AssignDeps): Promise<Response> => {
  const options = handleOptions(req);
  if (options) return options;
  try {
    if (req.method !== "POST") throw new HttpError(405, "METHOD_NOT_ALLOWED");
    // A missing key on the server must never match a missing header.
    if (!deps.serviceKey || (req.headers.get("Authorization") ?? "") !== `Bearer ${deps.serviceKey}`) throw new HttpError(401, "UNAUTHENTICATED");
    return json(await deps.run());
  } catch (e) {
    return errorResponse(e);
  }
};
