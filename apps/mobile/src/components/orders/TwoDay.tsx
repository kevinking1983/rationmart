import { createTwoDayOrderApi, describeTwoDayOrderError, slotLabel, twoDaySlotText, twoDayWhen, twoDayWindowText, type TwoDayOrderState, type TwoDaySlotOption } from "@ration/api";
import { formatInr } from "@ration/shared";
import { word } from "@ration/shared/src/words";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Alert, StyleSheet, View } from "react-native";

import { OptionCard } from "@/components/checkout/OptionCard";
import { Button, Typography } from "@/components/ui";
import { coerceOrderError } from "@/lib/api/orders";
import { queryKeys } from "@/lib/query";
import { supabase } from "@/lib/supabase";
import { makeStyles } from "@/lib/theme";

const api = createTwoDayOrderApi(supabase);
const key = (id: string) => ["two-day-order", id];

/**
 * twoday build (0194, points 217 and 218): a 2-day order's delivery time and choices, read from the server each time
 * (nothing kept on the phone). Refreshed with the order (its live status) and every minute while it waits.
 */
export function useTwoDayOrder(orderId: string, enabled: boolean) {
  return useQuery({ queryKey: key(orderId), queryFn: () => api.state(orderId), enabled, refetchInterval: 60_000 });
}

/** The window from the released plan (until pickup), in the status card; nothing without one (the slot shows). */
export function TwoDayWindowLine({ state }: { state: TwoDayOrderState }) {
  if (!state.window || state.live) return null;
  return (
    <>
      <Typography tone="muted">{word("twoDay.arriving", { window: twoDayWindowText(state.window) })}</Typography>
      <Typography variant="caption" tone="muted">{state.window.changed ? word("twoDay.timeMoved") : word("twoDay.fromThePlan")}</Typography>
    </>
  );
}

function SlotList({ options, picked, onPick }: { options: TwoDaySlotOption[]; picked: string | null; onPick: (s: string) => void }) {
  if (!options.length) return <Typography variant="caption" tone="muted">{word("twoDay.noOtherSlot")}</Typography>;
  return (
    <View style={{ gap: 8 }}>
      {options.map((o) => (
        <OptionCard key={o.slot_start} icon="calendar-outline" title={twoDaySlotText(o)} subtitle={slotLabel({ remaining: 1, level: o.level })}
          selected={picked === o.slot_start} onPress={() => onPick(o.slot_start)} />
      ))}
    </View>
  );
}

/** "Change delivery slot" (once, until the cut-off) and "Deliver in another slot" (after nobody was home). Off: nothing. */
export function TwoDayChoices({ orderId, state }: { orderId: string; state: TwoDayOrderState }) {
  const s = useStyles();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const done = (next: TwoDayOrderState) => {
    qc.setQueryData(key(orderId), next);
    setOpen(false);
    setPicked(null);
    void qc.invalidateQueries({ queryKey: queryKeys.order(orderId) });
  };
  const fail = (e: unknown) => Alert.alert(word("twoDay.couldNotChange"), describeTwoDayOrderError(e) ?? coerceOrderError(e));
  const change = useMutation({ mutationFn: (slot: string) => api.changeSlot(orderId, slot), onSuccess: done, onError: fail });
  const redeliver = useMutation({ mutationFn: (slot: string) => api.redeliver(orderId, slot), onSuccess: done, onError: fail });
  const r = state.redelivery;
  const textOf = (slot: string | null, list: TwoDaySlotOption[]) => {
    const o = list.find((x) => x.slot_start === slot);
    return o ? twoDaySlotText(o) : "";
  };

  if (r?.open) {
    const fee = formatInr(r.fee);
    return (
      <View style={[s.card, s.highlight]}>
        <Typography variant="heading" weight="heavy">{word("twoDay.weCouldNotReach")}</Typography>
        <Typography variant="label" tone="muted">{word("twoDay.chooseAnother", { until: twoDayWhen(r.expires_at), fee })}</Typography>
        <Typography variant="caption" tone="muted">{word("twoDay.otherwiseCharge")}</Typography>
        <SlotList options={r.options} picked={picked} onPick={setPicked} />
        {picked ? (
          <Button title={word("twoDay.deliverHere", { fee })} fullWidth loading={redeliver.isPending}
            onPress={() => Alert.alert(word("twoDay.deliverHere", { fee }), word("twoDay.deliverConfirm", { slot: textOf(picked, r.options), fee }), [
              { text: word("common.cancel"), style: "cancel" },
              { text: word("common.accept"), onPress: () => redeliver.mutate(picked) },
            ])} />
        ) : null}
      </View>
    );
  }
  if (r?.state === "chosen" && r.to_start && state.status !== "delivered") {
    return (
      <View style={s.card}>
        <Typography variant="label">{word("twoDay.comingAgain", { slot: twoDaySlotText({ slot_start: r.to_start, slot_end: r.to_end }), fee: formatInr(r.fee) })}</Typography>
      </View>
    );
  }
  if (!state.switch_on) return null;
  const c = state.slot_change;
  if (c.done && !state.live) {
    return (
      <View style={s.card}>
        <Typography variant="caption" tone="muted">{word("twoDay.slotChanged", { from: twoDaySlotText({ slot_start: c.done.from_start, slot_end: c.done.from_end }) })}</Typography>
      </View>
    );
  }
  if (!c.can) return null;
  return (
    <View style={s.card}>
      {open ? (
        <>
          <Typography variant="heading" weight="heavy">{word("twoDay.changeSlot")}</Typography>
          <Typography variant="caption" tone="muted">{word("twoDay.changeOnce", { until: twoDayWhen(c.until) })}</Typography>
          <SlotList options={c.options} picked={picked} onPick={setPicked} />
          <View style={s.actions}>
            {picked ? (
              <Button title={word("twoDay.moveHere")} loading={change.isPending} style={{ flex: 1 }}
                onPress={() => Alert.alert(word("twoDay.changeSlot"), word("twoDay.moveConfirm", { slot: textOf(picked, c.options) }), [
                  { text: word("common.cancel"), style: "cancel" },
                  { text: word("twoDay.moveHere"), onPress: () => change.mutate(picked) },
                ])} />
            ) : null}
            <Button title={word("common.cancel")} variant="ghost" onPress={() => { setOpen(false); setPicked(null); }} />
          </View>
        </>
      ) : (
        <>
          <Button title={word("twoDay.changeSlot")} variant="secondary" fullWidth onPress={() => setOpen(true)} />
          <Typography variant="caption" tone="muted">{word("twoDay.changeOnce", { until: twoDayWhen(c.until) })}</Typography>
        </>
      )}
    </View>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    card: { backgroundColor: c.card, borderRadius: t.radius.tile, borderWidth: 1, borderColor: c.line, padding: 14, gap: 8 },
    highlight: { borderColor: c.gold, borderWidth: 1.5 },
    actions: { flexDirection: "row", gap: 8, alignItems: "center" },
  }),
);
