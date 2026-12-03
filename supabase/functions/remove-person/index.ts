/**
 * POST /remove-person  Body: { user_id }
 * The company owner removes a person (admin_remove_person allows only the owner). Their role, shop
 * links and invite go first, and a fixed login code of theirs is queued for removal. Their login is
 * then deleted, unless orders, tickets or other records refer to them:
 * those are kept for the books, and the person stays an ordinary account without access.
 */
import { errorResponse, handleOptions, HttpError, json } from "../_shared/http.ts";
import { adminClient, requireUser } from "../_shared/supabase.ts";
import { timed } from "../_shared/timing.ts";

Deno.serve(timed("remove-person", async (req) => {
  const options = handleOptions(req);
  if (options) return options;
  try {
    if (req.method !== "POST") throw new HttpError(405, "METHOD_NOT_ALLOWED");
    const user = await requireUser(req);
    const { user_id } = await req.json();
    if (typeof user_id !== "string" || !user_id) throw new HttpError(400, "BAD_REQUEST");

    // Admin work with the service key: the login must have passed the second step.
    if (!user.twoStepOk) throw new HttpError(403, "TWO_STEP_REQUIRED");
    const db = adminClient();
    const { error } = await db.rpc("admin_remove_person", { p_actor: user.id, p_user_id: user_id });
    if (error) throw new Error(error.message);

    // Fails while anything refers to them; that is expected and leaves the account in place.
    const deleted = await db.auth.admin.deleteUser(user_id);
    if (deleted.error) console.log("remove-person: login kept:", deleted.error.message);

    return json({ deleted: !deleted.error });
  } catch (e) {
    return errorResponse(e);
  }
}));
