"use client";

import { createTrackingApi, describeForOthersError, formatSlot, sharedTrackRefetchMs, STATUS_LABEL, type SharedTrack } from "@ration/api";
import type { OrderStatus } from "@ration/shared";
import { useQuery } from "@tanstack/react-query";
import dynamic from "next/dynamic";
import Image from "next/image";
import Link from "next/link";

import { AppButtons } from "@/components/forOthers/OpenInApp";
import { supabase } from "@/lib/supabase";
import { word } from "@ration/shared/src/words";

// The map library only runs in the browser.
const SharedLiveMap = dynamic(() => import("@/components/tracking/LiveMap").then((m) => m.SharedLiveMap), { ssr: false });

const tracking = createTrackingApi(supabase);
const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

/**
 * A shared order on the website (livemap, decided 30 Nov 2026): anyone holding the link sees the
 * map and the status, no login, until it is delivered (then "Delivered"). The server page checked
 * the link first (share_track); here it is asked again every 10 seconds while the rider carries it,
 * every 30 seconds before pickup, and no more once it is delivered or cancelled.
 */
export function SharedTrackView({ token, initial }: { token: string; initial: SharedTrack }) {
  const q = useQuery({
    queryKey: ["shared-track", token],
    queryFn: () => tracking.sharedTrack(token),
    initialData: initial,
    retry: false,
    // Stops once delivered or once the link stopped working (rv-share review).
    refetchInterval: (query) => sharedTrackRefetchMs(query.state.data, query.state.error),
  });
  const d = q.data ?? initial;
  const status = d.status as OrderStatus;
  const ended = ["delivered", "cancelled", "refunded"].includes(status);
  const when = d.delivered_at
    ? `Delivered at ${clock(d.delivered_at)}`
    : !ended && d.slot_start && d.slot_end
      ? `Arriving ${formatSlot({ slot_start: d.slot_start, slot_end: d.slot_end })}`
      : !ended && d.promised_at
        ? `Arriving by ${clock(d.promised_at)}`
        : null;
  const path = `/track/${encodeURIComponent(token)}`;
  // Sharing turned off (or the link ended) while the page was open: say so, and the map goes.
  const closed = q.isError && /^SHARE_/.test(q.error instanceof Error ? q.error.message : "");
  return (
    <div className="mx-auto max-w-xl space-y-4 py-6">
      <div className="rounded-tile bg-primary-dark px-5 pb-5 pt-6 text-on-primary">
        <div className="flex items-center gap-3">
          <Image src="/logo.png" alt="" width={40} height={40} className="h-10 w-10" />
          <p className="text-small font-extrabold uppercase tracking-wide text-gold-on-green">{word("common.aDeliveryForYou2")}</p>
        </div>
        <h1 className="mt-3 text-title font-extrabold leading-tight" aria-live="polite">{STATUS_LABEL[status] ?? word("common.onItsWay")}</h1>
        {when ? <p className="mt-1 text-body text-on-primary-muted">{when}</p> : null}
      </div>
      {closed ? <p className="rounded-box bg-sunken p-3 text-body text-muted">{describeForOthersError(q.error)}</p> : null}
      {!ended && !closed ? <SharedLiveMap token={token} data={d} /> : null}
      {q.isError && !closed ? <p className="rounded-box bg-sunken p-3 text-caption text-muted">{word("tracking.couldNotRefreshJust")}</p> : null}
      <div className="space-y-3 text-center">
        <p className="text-body text-muted">{word("tracking.seeWhoIsBringing")}</p>
        <AppButtons path={path} />
      </div>
      <p className="text-center text-body text-muted">
        <Link href="/" className="font-bold text-primary-ink underline">{word("tracking.lookAroundRationmart")}</Link>{word("common.dailyNeedsInMinutes")}
      </p>
    </div>
  );
}
