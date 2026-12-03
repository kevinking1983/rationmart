/**
 * Server timing for every edge function (speed build, 0152; next-level review point 19). Each answer
 * carries a Server-Timing header (the browser's developer tools and the website's own timing can read
 * it), its duration is logged as one line ({"fn","ms","status"}), and it is recorded for Reports > Speed
 * (public.speed_log_server, the service key) after the answer has gone out, so the caller never waits
 * for it. A failure to record is ignored: timing never breaks an answer.
 */
import { adminClient } from "./supabase.ts";

export type Recorder = (fn: string, ms: number, status: number) => Promise<void> | void;

/** Records through the database with the service key (the real recorder). */
export const recordInDatabase: Recorder = async (fn, ms, status) => {
  if (!Deno.env.get("SUPABASE_URL") || !Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")) return;
  try {
    await adminClient().rpc("speed_log_server", { p_fn: fn, p_ms: Math.round(ms), p_status: status });
  } catch {
    // Timing is never worth a failed answer.
  }
};

/** "total;dur=12.3" */
export const serverTimingValue = (ms: number): string => `total;dur=${Math.max(0, ms).toFixed(1)}`;

/** The answer with its timing headers (a copy when the answer's headers cannot be changed). */
export const withServerTiming = (res: Response, ms: number): Response => {
  const add = (h: Headers) => {
    h.set("Server-Timing", serverTimingValue(ms));
    // So the website's own pages (another address) may read it, as they read the answer.
    h.set("Timing-Allow-Origin", "*");
    const expose = h.get("Access-Control-Expose-Headers");
    if (!expose || !/server-timing/i.test(expose)) h.set("Access-Control-Expose-Headers", expose ? `${expose}, Server-Timing` : "Server-Timing");
  };
  try {
    add(res.headers);
    return res;
  } catch {
    const headers = new Headers(res.headers);
    add(headers);
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
  }
};

/** Lets the record finish after the answer when the runtime offers it (Supabase's EdgeRuntime.waitUntil). */
const afterAnswer = (p: Promise<unknown>) => {
  const rt = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
  if (rt?.waitUntil) rt.waitUntil(p);
  else p.catch(() => undefined);
};

/**
 * Wraps a function's handler: Deno.serve(timed("place-order", async (req) => { ... })). Browsers' OPTIONS
 * checks are answered as before and not counted (they are not a customer waiting).
 */
export const timed = (
  fn: string,
  handler: (req: Request) => Response | Promise<Response>,
  opts: { record?: Recorder; log?: (line: string) => void; now?: () => number } = {},
) =>
async (req: Request): Promise<Response> => {
  const now = opts.now ?? (() => performance.now());
  const t0 = now();
  const res = await handler(req);
  const ms = now() - t0;
  if (req.method === "OPTIONS") return res;
  (opts.log ?? console.log)(JSON.stringify({ fn, ms: Math.round(ms), status: res.status }));
  afterAnswer(Promise.resolve((opts.record ?? recordInDatabase)(fn, ms, res.status)));
  return withServerTiming(res, ms);
};
