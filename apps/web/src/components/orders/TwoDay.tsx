"use client";

import { createTwoDayOrderApi, describeOrderError, describeTwoDayOrderError, slotLabel, twoDaySlotText, twoDayWhen, twoDayWindowText, type TwoDayOrderState, type TwoDaySlotOption } from "@ration/api";
import { formatInr } from "@ration/shared";
import { word } from "@ration/shared/src/words";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { Button, Card } from "@/components/ui";
import { queryKeys } from "@/lib/api";
import { supabase } from "@/lib/supabase";

const api = createTwoDayOrderApi(supabase);
export const twoDayOrderKey = (id: string) => ["two-day-order", id];

/**
 * twoday build (0194, points 217 and 218): a 2-day order's delivery time and choices, read from the server each time.
 * Refreshed by the order's live updates and every minute while it waits.
 */
export function useTwoDayOrder(orderId: string, enabled: boolean) {
  return useQuery({ queryKey: twoDayOrderKey(orderId), queryFn: () => api.state(orderId), enabled, refetchInterval: 60_000 });
}

/** The window from the released plan (until pickup), for the status card. */
export function TwoDayWindowLine({ state }: { state: TwoDayOrderState }) {
  if (!state.window || state.live) return null;
  return (
    <>
      <span className="block">{word("twoDay.arriving", { window: twoDayWindowText(state.window) })}</span>
      <span className="block text-caption">{state.window.changed ? word("twoDay.timeMoved") : word("twoDay.fromThePlan")}</span>
    </>
  );
}

function SlotList({ options, picked, onPick }: { options: TwoDaySlotOption[]; picked: string | null; onPick: (s: string) => void }) {
  if (!options.length) return <p className="mt-2 text-caption text-muted">{word("twoDay.noOtherSlot")}</p>;
  return (
    <div className="mt-3 grid gap-2" role="radiogroup">
      {options.map((o) => (
        <button key={o.slot_start} type="button" role="radio" aria-checked={picked === o.slot_start} onClick={() => onPick(o.slot_start)}
          className={`flex items-center justify-between rounded-xl border-[1.5px] px-3 py-2 text-left text-body ${picked === o.slot_start ? "border-primary-ink bg-mint" : "border-line bg-card"}`}>
          <span className="font-semibold">{twoDaySlotText(o)}</span>
          <span className="text-caption text-muted">{slotLabel({ remaining: 1, level: o.level })}</span>
        </button>
      ))}
    </div>
  );
}

/** "Change delivery slot" (once, until the cut-off) and "Deliver in another slot" (after nobody was home). Off: nothing. */
export function TwoDayChoices({ orderId, state }: { orderId: string; state: TwoDayOrderState }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const done = (next: TwoDayOrderState) => {
    qc.setQueryData(twoDayOrderKey(orderId), next);
    setOpen(false);
    setPicked(null);
    setError(null);
    void qc.invalidateQueries({ queryKey: queryKeys.order(orderId) });
  };
  const fail = (e: unknown) => setError(describeTwoDayOrderError(e) ?? describeOrderError(e));
  const change = useMutation({ mutationFn: (slot: string) => api.changeSlot(orderId, slot), onSuccess: done, onError: fail });
  const redeliver = useMutation({ mutationFn: (slot: string) => api.redeliver(orderId, slot), onSuccess: done, onError: fail });
  const r = state.redelivery;
  const textOf = (slot: string, list: TwoDaySlotOption[]) => {
    const o = list.find((x) => x.slot_start === slot);
    return o ? twoDaySlotText(o) : "";
  };
  const errorLine = error ? <p className="mt-2 text-body text-danger-ink" role="alert">{word("twoDay.couldNotChange")}: {error}</p> : null;

  if (r?.open) {
    const fee = formatInr(r.fee);
    return (
      <Card tone="cream">
        <h2 className="text-card-title font-extrabold">{word("twoDay.weCouldNotReach")}</h2>
        <p className="mt-1 text-body text-muted">{word("twoDay.chooseAnother", { until: twoDayWhen(r.expires_at), fee })}</p>
        <p className="mt-1 text-caption text-muted">{word("twoDay.otherwiseCharge")}</p>
        <SlotList options={r.options} picked={picked} onPick={setPicked} />
        {picked ? (
          <Button className="mt-3" variant="accent" full loading={redeliver.isPending}
            onClick={() => confirm(word("twoDay.deliverConfirm", { slot: textOf(picked, r.options), fee })) && redeliver.mutate(picked)}>
            {word("twoDay.deliverHere", { fee })}
          </Button>
        ) : null}
        {errorLine}
      </Card>
    );
  }
  if (r?.state === "chosen" && r.to_start && state.status !== "delivered") {
    return (
      <Card>
        <p className="text-body">{word("twoDay.comingAgain", { slot: twoDaySlotText({ slot_start: r.to_start, slot_end: r.to_end }), fee: formatInr(r.fee) })}</p>
      </Card>
    );
  }
  if (!state.switch_on) return null;
  const c = state.slot_change;
  if (c.done && !state.live) {
    return (
      <Card>
        <p className="text-caption text-muted">{word("twoDay.slotChanged", { from: twoDaySlotText({ slot_start: c.done.from_start, slot_end: c.done.from_end }) })}</p>
      </Card>
    );
  }
  if (!c.can) return null;
  return (
    <Card>
      {open ? (
        <>
          <h2 className="text-card-title font-extrabold">{word("twoDay.changeSlot")}</h2>
          <p className="mt-1 text-caption text-muted">{word("twoDay.changeOnce", { until: twoDayWhen(c.until) })}</p>
          <SlotList options={c.options} picked={picked} onPick={setPicked} />
          <div className="mt-3 flex flex-wrap gap-2">
            {picked ? (
              <Button loading={change.isPending} onClick={() => confirm(word("twoDay.moveConfirm", { slot: textOf(picked, c.options) })) && change.mutate(picked)}>{word("twoDay.moveHere")}</Button>
            ) : null}
            <Button variant="ghost" onClick={() => { setOpen(false); setPicked(null); setError(null); }}>{word("common.cancel")}</Button>
          </div>
          {errorLine}
        </>
      ) : (
        <>
          <Button variant="secondary" full onClick={() => setOpen(true)}>{word("twoDay.changeSlot")}</Button>
          <p className="mt-2 text-caption text-muted">{word("twoDay.changeOnce", { until: twoDayWhen(c.until) })}</p>
        </>
      )}
    </Card>
  );
}
