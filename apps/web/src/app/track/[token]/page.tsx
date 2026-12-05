import { describeForOthersError, SHARE_TOKEN, type SharedTrack } from "@ration/api";
import type { Metadata } from "next";

import { OpenInApp } from "@/components/forOthers/OpenInApp";
import { SharedTrackView } from "@/components/tracking/SharedTrackView";
import { env } from "@/lib/env";
import { word } from "@ration/shared/src/words";

// forothers build (0120): a shared order. livemap (0140): the link also opens here without a login,
// with the map and the status until delivery (then "Delivered"); "Open in the app" stays.
type Props = { params: Promise<{ token: string }> };

export const metadata: Metadata = { title: word("track.followYourRationmartOrder"), description: word("track.someoneSharedARationmart"), robots: { index: false, follow: false } };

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
      eyebrow={word("common.aDeliveryForYou2")}
      title={found.error === "NETWORK" ? word("track.someoneSentYouA") : word("track.thisLinkIsnT")}
      body={found.error === "NETWORK" ? word("track.weCouldnTLoad") : describeForOthersError(found.error)}
    />
  );
}
