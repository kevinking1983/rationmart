import { cleanSourceLabel, sourceLinkUrl } from "@ration/api";
import QRCode from "qrcode";

import { env } from "@/lib/env";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * sources build (0190, review point 151): the QR code of a labelled link, for the poster or leaflet, drawn here with
 * the qrcode package the website already has (the Console has none). It points to this website's own /from/<label>.
 * Console > Reports > Where customers came from shows it and offers it to save.
 */
export async function GET(req: Request, { params }: { params: Promise<{ label: string }> }) {
  const label = cleanSourceLabel((await params).label);
  if (!label) return new Response("Not found", { status: 404 });
  const site = env.siteUrl || new URL(req.url).origin;
  const svg = await QRCode.toString(sourceLinkUrl(site, label), { type: "svg", margin: 2, width: 512, errorCorrectionLevel: "M" });
  return new Response(svg, {
    headers: { "Content-Type": "image/svg+xml", "Cache-Control": "public, max-age=3600", "Content-Disposition": `inline; filename="${label}.svg"` },
  });
}
