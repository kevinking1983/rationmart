/**
 * POST /cloudflare-purge  {}  with the service key: called by the database when a product's or a
 * category's description or photo changes (core.kick_catalog_purge, 0152) and every minute while
 * purges are due (run_catalog_purge). Tells Cloudflare to forget those catalogue pages (purge.ts) so the
 * next visitor gets the new description at once; retries every 5 seconds for up to about 50 seconds,
 * then the next minute's run carries on (after 5 minutes unpurged the Console shows an alert). A page
 * purged once is purged again about 70 seconds later, after asking the website for it once so its own
 * copy (kept up to 60 seconds, made again on the next visit) is made from the new description (warmPages).
 *
 * Needs CLOUDFLARE_API_TOKEN (a token with Zone > Cache Purge for the domain; production's settings,
 * the owner adds it later; never in the code) and the site's address (CLOUDFLARE_PURGE_SITE, else
 * SITE_URL); CLOUDFLARE_ZONE_ID is optional (looked up by the domain, which needs Zone > Read too).
 * Without a token the purges are marked "no token": every saved copy then simply expires after 5
 * minutes. Price, offers, stock, pack size, the veg mark and the delivery time are never in a saved
 * page, so nothing here is about them. It checks the caller itself: verify_jwt = false in config.toml.
 */
import { errorResponse, handleOptions, HttpError, json } from "../_shared/http.ts";
import { adminClient } from "../_shared/supabase.ts";
import { timed } from "../_shared/timing.ts";
import { type Due, findZone, purgeCalls, sendPurge, siteOrigin, WARM_WAIT_MS, warmPages } from "./purge.ts";
import { isServiceCall } from "../_shared/serviceKey.ts";

const RETRY_MS = 5000;
const RUN_FOR_MS = 50_000;

Deno.serve(timed("cloudflare-purge", async (req) => {
  const options = handleOptions(req);
  if (options) return options;
  try {
    if (req.method !== "POST") throw new HttpError(405, "METHOD_NOT_ALLOWED");
    if (!isServiceCall(req.headers.get("Authorization"), Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"))) throw new HttpError(401, "UNAUTHENTICATED");
    const db = adminClient();
    const token = (Deno.env.get("CLOUDFLARE_API_TOKEN") ?? "").trim();
    const origin = siteOrigin(Deno.env.get("CLOUDFLARE_PURGE_SITE") || Deno.env.get("SITE_URL"));
    let zone = (Deno.env.get("CLOUDFLARE_ZONE_ID") ?? "").trim() || null;
    const report = async (ids: number[], ok: boolean, error: string | null, hasToken: boolean) => {
      if (!ids.length) return;
      const { error: e } = await db.rpc("catalog_purge_report", { p_ids: ids, p_ok: ok, p_error: error, p_token: hasToken });
      if (e) throw new Error(e.message);
    };
    const until = Date.now() + RUN_FOR_MS;
    let purged = 0;
    let failed = 0;
    for (;;) {
      const { data, error } = await db.rpc("catalog_purge_take", { p_limit: 300 });
      if (error) throw new Error(error.message);
      const due = (data ?? []) as Due[];
      if (!due.length) break;
      if (!token || !origin) {
        await report(due.map((d) => d.id), false, null, false);
        continue;
      }
      if (!zone) zone = await findZone(fetch, token, origin);
      const ids = new Map<string, number[]>();
      for (const d of due) ids.set(d.path, [...(ids.get(d.path) ?? []), d.id]);
      let anyFailed = false;
      if (!zone) {
        await report(due.map((d) => d.id), false, "The site's zone was not found: set CLOUDFLARE_ZONE_ID, or give the token Zone > Read", true);
        anyFailed = true;
        failed += due.length;
      } else {
        // rv-home (0159): the second purge comes after the website has made the page again.
        const second = due.filter((d) => d.second).map((d) => d.path);
        if (second.length && (await warmPages(fetch, origin, second))) await new Promise((r) => setTimeout(r, WARM_WAIT_MS));
        for (const call of purgeCalls(due.map((d) => d.path), origin)) {
          const why = await sendPurge(fetch, token, zone, call.body);
          const callIds = call.paths.flatMap((p) => ids.get(p) ?? []);
          await report(callIds, why === "", why || null, true);
          if (why) {
            anyFailed = true;
            failed += callIds.length;
          } else purged += callIds.length;
        }
      }
      if (anyFailed) {
        if (Date.now() + RETRY_MS > until) break;
        await new Promise((r) => setTimeout(r, RETRY_MS));
      }
    }
    return json({ purged, failed, token: !!token });
  } catch (e) {
    return errorResponse(e);
  }
}));
