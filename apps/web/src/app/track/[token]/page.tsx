import { describeForOthersError, SHARE_TOKEN, type SharedTrack } from "@ration/api";
import type { Metadata } from "next";

import { OpenInApp } from "@/components/forOthers/OpenInApp";
import { SharedTrackView } from "@/components/tracking/SharedTrackView";
import { env } from "@/lib/env";

// forothers build (0120): a shared order. livemap (0140): the link also opens here without a login,
// with the map and the status until delivery (then "Delivered"); "Open in the app" stays.
type Props = { params: Promise<{ token: string }> };

export const metadata: Metadata = { title: "Follow your RationMart order", description: "Someone shared a RationMart delivery with you.", robots: { index: false, follow: false } };

/** The link checked on the server (share_track, with the website's public app key): the order's map, or why not. */
const sharedTrack = async (token: string): Promise<{ data: SharedTrack } | { error: string }> => {
  if (!SHARE_TOKEN.test(token)) return { error: "SHARE_NOT_FOUND" };
  try {
    const res = await fetch(`${env.supabaseUrl}/rest/v1/rpc/share_track`, {
      method: "POST",
      headers: { apikey: env.supabaseAnonKey, Authorization: `Bearer ${env.supabaseAnonKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_token: token }),
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    const body = (await res.json().catch(() => null)) as (SharedTrack & { message?: string }) | null;
    if (!res.ok) return { error: body?.message ?? "NETWORK" };
    return body ? { data: body } : { error: "NETWORK" };
  } catch {
    return { error: "NETWORK" };
  }
};

export default async function TrackPage({ params }: Props) {
  const { token } = await params;
  const found = await sharedTrack(token);
  if ("data" in found) return <SharedTrackView token={token} initial={found.data} />;
  const path = `/track/${encodeURIComponent(token)}`;
  return (
    <OpenInApp
      path={path}
      eyebrow="A delivery for you"
      title={found.error === "NETWORK" ? "Someone sent you a delivery" : "This link isn't working"}
      body={found.error === "NETWORK" ? "We couldn't load it just now. Refresh the page, or open it in the RationMart app." : describeForOthersError(found.error)}
    />
  );
}
