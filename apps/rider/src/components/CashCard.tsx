import { describeCashError, type RiderCashStatus } from "@ration/api";
import { formatInr } from "@ration/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Alert, StyleSheet, Switch, View } from "react-native";

import { Button, Card, TextField, Typography } from "@/components/ui";
import { cashApi } from "@/lib/api";
import { queryKeys } from "@/lib/query";
import { makeStyles, useTheme } from "@/lib/theme";

const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

/** Paise from the rupees typed ("1500", "1,500.50"), or null when it is not an amount. */
export const typedPaise = (text: string): number | null => {
  const t = text.replace(/[,₹\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  return Math.round(Number(t) * 100);
};

/** The cash status, shared by the Deliveries and Available tabs (one key). */
export const useRiderCash = () => useQuery({ queryKey: queryKeys.cash, queryFn: cashApi.rider.status, refetchInterval: 60_000 });

/**
 * cash build (0171, review point 128): paused by an admin (cash above the limit) says so plainly, with the
 * reason; and each handover the store recorded waits for the rider's "Yes" or the amount they really handed
 * over. A different answer goes to an admin as "Doesn't match": nothing changes by itself. Hidden when there
 * is nothing to say. Fixed rules, nothing AI.
 */
export function CashCard() {
  const q = useRiderCash();
  const d = q.data;
  if (!d || (!d.paused && !d.to_confirm.length)) return null;
  return (
    <>
      {d.paused ? <PausedNotice paused={d.paused} held={d.held} limit={d.limit} /> : null}
      {d.to_confirm.length ? (
        <Card eyebrow="Confirm your cash handovers">
          <Typography variant="caption" tone="muted">The store recorded these. Check the amount and the store, within {d.confirm_hours} hours.</Typography>
          {d.to_confirm.map((h, i) => <HandoverRow key={h.id} h={h} first={i === 0} />)}
        </Card>
      ) : null}
    </>
  );
}

/** Also on the Available tab: why no orders are offered. */
export function PausedNotice({ paused, held, limit }: { paused: NonNullable<RiderCashStatus["paused"]>; held: number; limit: number }) {
  return (
    <Card tone="danger" accessibilityLiveRegion="polite">
      <Typography variant="heading" tone="danger">You are paused from new orders</Typography>
      <Typography variant="body">An admin paused you on {when(paused.at)}: {paused.reason}</Typography>
      <Typography variant="caption" tone="muted">
        You hold {formatInr(held)} in cash (the limit is {formatInr(limit)}). Orders you already have carry on. Hand the cash over at the store and talk to the admin to start again.
      </Typography>
    </Card>
  );
}

function HandoverRow({ h, first }: { h: RiderCashStatus["to_confirm"][number]; first: boolean }) {
  const s = useStyles();
  const { colors: c } = useTheme();
  const qc = useQueryClient();
  const [other, setOther] = useState(false);
  const [amount, setAmount] = useState("");
  const [sameStore, setSameStore] = useState(true);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const answer = useMutation({
    mutationFn: (v: { amount: number; storeOk: boolean; note: string | null }) => cashApi.rider.confirm(h.id, v.amount, v.storeOk, v.note),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: queryKeys.cash });
      if (!r.matches) Alert.alert("Sent to the admin", "It shows as \"Doesn't match\" for an admin, who will talk to you and the store.");
    },
    onError: (e) => setError(describeCashError(e) ?? "Could not send. Check your internet connection and try again."),
  });
  const sendOther = () => {
    const p = typedPaise(amount);
    if (p === null) return setError("Enter the amount you handed over in rupees.");
    setError(null);
    answer.mutate({ amount: p, storeOk: sameStore, note: note.trim() || null });
  };
  return (
    <View style={[s.row, !first && s.line]}>
      <Typography variant="label" weight="heavy">{formatInr(h.amount)} at {h.store}</Typography>
      <Typography variant="caption" tone="muted">{when(h.at)} · received by {h.received_by}</Typography>
      {!other ? (
        <View style={s.buttons}>
          <Button title="Yes, that's right" size="sm" loading={answer.isPending} onPress={() => answer.mutate({ amount: h.amount, storeOk: true, note: null })} />
          <Button title="Not right" size="sm" variant="outline" disabled={answer.isPending} onPress={() => { setOther(true); setAmount((h.amount / 100).toFixed(0)); }} />
        </View>
      ) : (
        <View style={s.form}>
          <TextField label="Amount you handed over (₹)" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" />
          <View style={s.switchRow}>
            <Typography variant="body" style={s.flex}>At {h.store}</Typography>
            <Switch value={sameStore} onValueChange={setSameStore} trackColor={{ true: c.primaryInk, false: c.muted }} accessibilityLabel={`Handed over at ${h.store}`} />
          </View>
          <TextField label="Note (optional)" value={note} onChangeText={setNote} maxLength={300} />
          <View style={s.buttons}>
            <Button title="Send to the admin" size="sm" loading={answer.isPending} onPress={sendOther} />
            <Button title="Back" size="sm" variant="ghost" disabled={answer.isPending} onPress={() => { setOther(false); setError(null); }} />
          </View>
        </View>
      )}
      {error ? <Typography variant="caption" tone="danger">{error}</Typography> : null}
    </View>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    row: { paddingVertical: t.space.sm, gap: 2 },
    line: { borderTopWidth: 1, borderTopColor: c.lineSoft },
    buttons: { flexDirection: "row", flexWrap: "wrap", gap: t.space.sm, marginTop: t.space.xs },
    form: { gap: t.space.sm, marginTop: t.space.xs },
    switchRow: { flexDirection: "row", alignItems: "center", gap: t.space.sm },
    flex: { flex: 1 },
  }),
);
