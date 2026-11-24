import { assetLinks } from "@/lib/assetLinks";

/**
 * Android app links: proves to Android that the customer app (its package and signing fingerprint,
 * from the system's settings file: ANDROID_APP_ID and ANDROID_CERT_SHA256, passed by the runner)
 * may open this website's product and order links. No fingerprint set: an empty list, and links
 * simply open the website.
 */
export const dynamic = "force-dynamic";

export function GET() {
  return Response.json(assetLinks(process.env.RATION_ANDROID_APP_ID || "com.zrainbowpride.ration", process.env.RATION_ANDROID_CERT_SHA256), {
    headers: { "Cache-Control": "public, max-age=3600" },
  });
}
