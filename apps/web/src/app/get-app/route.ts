import { randomUUID } from "node:crypto";

import { appDownloadTarget, isLinkPreview, readAppDownloadLink } from "@/lib/getApp";
import { env } from "@/lib/env";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const rpc = (fn: string, body: unknown) =>
  fetch(`${env.supabaseUrl}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { apikey: env.supabaseAnonKey, Authorization: `Bearer ${env.supabaseAnonKey}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
    signal: AbortSignal.timeout(4000),
  });

/**
 * rationmart.in/get-app (0101): the short address in the "Get the app" popup's QR code. Counts the
 * scan for Reports > Usage (a usage event, as a tap is; no personal details) and passes the phone
 * straight on to the download link. While "App download on the website" is off, or on an iPhone
 * (the iPhone app is coming soon), it opens the website instead.
 */
export async function GET(req: Request) {
  let link: string | null = null;
  try {
    const res = await rpc("app_download_link", {});
    link = res.ok ? readAppDownloadLink(await res.json()) : null;
  } catch {
    link = null;
  }
  const userAgent = req.headers.get("user-agent") ?? "";
  const target = appDownloadTarget(link, userAgent);
  // Chat apps fetch a link to preview it: that is not a scan.
  if (link && !isLinkPreview(userAgent)) {
    try {
      await rpc("log_events", { p_session: `qr-${randomUUID()}`, p_app: "web", p_events: [{ event: "app_download", payload: { from: "qr", device: target.device } }] });
    } catch {
      // Never hold the phone up for the count.
    }
  }
  return new Response(null, { status: 302, headers: { Location: target.location, "Cache-Control": "no-store" } });
}
