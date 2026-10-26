/**
 * POST /remove-person  Body: { user_id }
 * Admins remove a person from the Business Console. Their role, shop links and invite go first
 * (admin_remove_person), and in the test environment they are queued for removal from
 * testers.csv. Their login is then deleted, unless orders, tickets or other records refer to them:
 * those are kept for the books, and the person stays an ordinary account without access.
 */
import { errorResponse, handleOptions, HttpError, json } from "../_shared/http.ts";
import { adminClient, requireUser } from "../_shared/supabase.ts";

Deno.serve(async (req) => {
  const options = handleOptions(req);
  if (options) return options;
  try {
    if (req.method !== "POST") throw new HttpError(405, "METHOD_NOT_ALLOWED");
    const user = await requireUser(req);
    const { user_id } = await req.json();
    if (typeof user_id !== "string" || !user_id) throw new HttpError(400, "BAD_REQUEST");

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
});
