"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { Button, Card, Spinner, fmtDate } from "@/components/ui";
import { describeWorkError } from "@/lib/api";
import { useAlertSound } from "@/lib/live";
import { useMyShops } from "@/lib/shop";
import { shops } from "@/lib/store-ops";

const STEPS = [
  "Turn the phone's volume up, and keep it off silent and Do Not Disturb while the shop is open.",
  "Battery: in Settings > Apps > your browser (or the installed RATION Business app) > Battery, choose Unrestricted (or turn battery optimisation off), so the page keeps checking for orders.",
  "Keep the Orders page open in front while the shop is open; a locked phone may delay the sound.",
  "Keep the phone charging, or check the battery before rush hours.",
];

/** Partner area > Alert check: play the new-order alert and set the phone up so orders are never missed. */
export default function AlertCheckPage() {
  const qc = useQueryClient();
  const { shop } = useMyShops();
  const extras = useQuery({ queryKey: ["shop-extras", shop?.id], queryFn: () => shops.extras(shop!.id), enabled: !!shop });
  const [playing, setPlaying] = useState(false);
  const [heard, setHeard] = useState(false);
  useAlertSound(playing);
  const done = useMutation({ mutationFn: () => shops.alertChecked(shop!.id), onSuccess: () => void qc.invalidateQueries({ queryKey: ["shop-extras", shop?.id] }) });
  if (!shop) return <Spinner />;
  return (
    <div className="max-w-2xl space-y-4">
      <div>
        <h1 className="text-2xl font-bold">Alert check</h1>
        <p className="text-sm text-muted">New orders ring until someone opens them. Check once on every phone or computer that takes orders.</p>
      </div>
      <Card title="1. Test the sound">
        <div className="flex flex-wrap items-center gap-3 text-sm">
          {playing
            ? <Button variant="danger" onClick={() => { setPlaying(false); setHeard(true); }}>Stop: I heard it</Button>
            : <Button onClick={() => setPlaying(true)}>Play the new-order alert</Button>}
          {heard ? <span className="text-success">Good: you will hear new orders.</span> : <span className="text-muted">Nothing? Raise the volume and press Play again.</span>}
        </div>
      </Card>
      <Card title="2. Phone and battery settings">
        <ol className="list-decimal space-y-1 pl-5 text-sm">{STEPS.map((s) => <li key={s}>{s}</li>)}</ol>
      </Card>
      <Card title="3. Done">
        <div className="space-y-2 text-sm">
          {extras.data?.alert_checked_at ? <p className="text-muted">Last checked {fmtDate(extras.data.alert_checked_at)}{extras.data.alert_checked_by_name ? ` by ${extras.data.alert_checked_by_name}` : ""}.</p> : <p className="text-danger">Not checked yet.</p>}
          <Button disabled={!heard} loading={done.isPending} onClick={() => done.mutate()}>Alert check done</Button>
          {!heard ? <p className="text-xs text-muted">Play the alert first.</p> : null}
          {done.error ? <p className="text-danger">{describeWorkError(done.error)}</p> : null}
        </div>
      </Card>
    </div>
  );
}
