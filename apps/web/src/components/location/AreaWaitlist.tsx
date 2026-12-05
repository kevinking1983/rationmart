"use client";

import { describeBrowseError } from "@ration/api";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { OpenWaitlistForm } from "@/components/location/OpenWaitlist";
import { Button } from "@/components/ui";
import { browseApi } from "@/lib/browse";
import { useAuth } from "@/stores/auth";
import { word } from "@ration/shared/src/words";

/**
 * "We don't deliver here yet": the customer can ask for one message when we do. Saved with their
 * consent (the tick), kept up to 12 months, then deleted; "Remove me" deletes it at once. A visitor who
 * is not logged in gets the waitlist without a login instead (OpenWaitlistForm, waitlist build).
 */
export function AreaWaitlist({ at }: { at: { lat: number; lng: number; label?: string; pincode?: string } }) {
  const qc = useQueryClient();
  const userId = useAuth((s) => s.session?.user.id);
  const [consent, setConsent] = useState(false);
  const joined = useQuery({ queryKey: ["area-waitlist", userId, at.lat.toFixed(3), at.lng.toFixed(3)], queryFn: () => browseApi.areaWaitlist.joined(at.lat, at.lng), enabled: !!userId });
  const join = useMutation({
    mutationFn: () => browseApi.areaWaitlist.join({ lat: at.lat, lng: at.lng, area: at.label ?? null, pincode: at.pincode ?? null }, consent),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["area-waitlist", userId] }),
  });
  const leave = useMutation({
    mutationFn: browseApi.areaWaitlist.leave,
    onSuccess: () => { setConsent(false); void qc.invalidateQueries({ queryKey: ["area-waitlist", userId] }); },
  });
  // waitlist build: without a login, the waitlist without a login (name, phone and area; no SMS).
  if (!userId) return <OpenWaitlistForm at={at} />;
  if (joined.data) {
    return (
      <div className="mt-2 space-y-1 text-ink" aria-live="polite">
        <p>{word("location.youAreOnThe")}</p>
        <Button size="sm" variant="ghost" loading={leave.isPending} onClick={() => leave.mutate()}>{word("location.removeMe")}</Button>
      </div>
    );
  }
  return (
    <div className="mt-2 space-y-2 text-ink">
      <label className="flex items-start gap-2">
        <input type="checkbox" className="mt-1 h-4 w-4 accent-primary" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
        <span>{word("location.messageMeOnceWhen")}</span>
      </label>
      <Button size="sm" variant="secondary" disabled={!consent} loading={join.isPending} onClick={() => join.mutate()}>{word("location.tellMeWhenYou")}</Button>
      {join.isError ? <p className="text-danger-ink" role="alert">{describeBrowseError(join.error)}</p> : null}
    </div>
  );
}
