/**
 * Calls the database and the jobs make with the service key (Authorization: Bearer <key>), checked
 * the same way everywhere (build pay; b3 finding 11). A missing key on the server must never match a
 * missing header: with the variable unset, `Bearer ${env}` was "Bearer undefined", which anyone can
 * send, and production serves every function without the gateway's own check (--no-verify-jwt).
 */
export const isServiceCall = (authorization: string | null | undefined, serviceKey: string | null | undefined): boolean =>
  !!serviceKey && serviceKey !== "undefined" && (authorization ?? "") === `Bearer ${serviceKey}`;

/**
 * The AI functions' key (build pay, M2): sent as x-ration-ai-key with their database calls, so only
 * they can record AI work (ai_record_recommendation checks it against the service key the database
 * holds in its vault: core.ai_recorder_ok, 0160). The SHA-256 of the service key and ":ai-record",
 * in hex, so the service key itself never travels with the asking person's request.
 */
export const aiRecordKey = async (serviceKey: string | null | undefined): Promise<string> => {
  if (!serviceKey) return "";
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${serviceKey}:ai-record`));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
};
