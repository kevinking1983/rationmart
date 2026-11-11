import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";

import { HttpError } from "./http.ts";

const url = () => Deno.env.get("SUPABASE_URL") ?? "";
const anonKey = () => Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const serviceKey = () => Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

/** Client acting as the server: bypasses RLS. Only used after the caller is authenticated. */
export const adminClient = (): SupabaseClient => createClient(url(), serviceKey(), { auth: { persistSession: false } });

/** The claims of a login token Auth has just accepted (requireUser checks it first). */
const tokenClaims = (token: string): Record<string, unknown> => {
  try {
    const part = token.split(".")[1] ?? "";
    return JSON.parse(atob(part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "="))) as Record<string, unknown>;
  } catch {
    return {};
  }
};

/**
 * Resolves the calling user from the Authorization header, or throws 401. twoStepOk: the session
 * passed the second step (aal2), or the person has no authenticator (as public.two_step_ok, 0067).
 * Functions that do admin work with the service key must refuse admins without it.
 */
export const requireUser = async (req: Request): Promise<{ id: string; phone: string | null; twoStepOk: boolean }> => {
  const auth = req.headers.get("Authorization") ?? "";
  const token = auth.replace(/^Bearer\s+/i, "");
  if (!token) throw new HttpError(401, "UNAUTHENTICATED");
  const client = createClient(url(), anonKey(), { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false } });
  const { data, error } = await client.auth.getUser(token);
  if (error || !data.user) throw new HttpError(401, "UNAUTHENTICATED");
  const hasAuthenticator = (data.user.factors ?? []).some((f) => f.status === "verified");
  return { id: data.user.id, phone: data.user.phone ?? null, twoStepOk: tokenClaims(token).aal === "aal2" || !hasAuthenticator };
};
