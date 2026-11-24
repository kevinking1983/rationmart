import Ionicons from "@expo/vector-icons/Ionicons";
import type { DoorState } from "@ration/api";
import { useMutation } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Alert, StyleSheet, TextInput, View } from "react-native";

import { Button, Typography } from "@/components/ui";
import { colors, radius, spacing } from "@/constants/theme";
import { describeDoorError, doorApi } from "@/lib/api";
import { sendPositionNow } from "@/lib/location";
import { isNetworkError } from "@/lib/network";
import { tapError } from "@/lib/taps";

const timeOf = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

/**
 * At the customer's door (owner's point 29). Arrived works within the radius of the customer's pin
 * (the server checks the location the app sends first). Every call is logged before the phone
 * dials. "Customer not answering" opens only after the wait and the calls since arriving: the
 * record proves the rider waited before a customer is charged. If the customer comes out at any
 * time, the rider delivers at once; the wait only holds back giving up. No returns at the door.
 */
export function DoorCard({ orderId, state, onCall, onChanged }: { orderId: string; state: DoorState | undefined; onCall: () => void; onChanged: () => void }) {
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  // Re-draw every 15 s so the wait counts down.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(t);
  }, []);
  const radiusM = state?.radius_m ?? 200;
  const fail = (e: unknown) => {
    setDone(null);
    setError(isNetworkError(e) ? tapError(e) : describeDoorError(e, radiusM));
  };

  const arrive = useMutation({
    mutationFn: async () => {
      await sendPositionNow();
      return doorApi.rider.arrived(orderId);
    },
    onSuccess: () => { setError(null); onChanged(); },
    onError: fail,
  });
  const giveUp = useMutation({
    mutationFn: async (kind: "not_answering" | "refused") => {
      await sendPositionNow();
      return kind === "refused" ? doorApi.rider.refused(orderId, note.trim()) : doorApi.rider.notAnswering(orderId, note.trim());
    },
    onSuccess: (r) => {
      setError(null);
      setDone(`Support has ticket ${r.ticket_number}${r.existing ? " (your note was added)" : ""}. Wait for their call: they tell you whether to bring the order back.`);
      onChanged();
    },
    onError: fail,
  });

  if (!state) return null;
  const arrived = !!state.arrived_at;
  const unlockAt = state.unlock_at ? new Date(state.unlock_at) : null;
  // The server says so once its own clock agrees; the phone's clock only moves the countdown.
  const waitOver = !!unlockAt && (state.can_give_up || now >= unlockAt.getTime());
  const callsLeft = Math.max(0, state.calls_needed - state.calls);
  const canGiveUp = arrived && waitOver && callsLeft === 0;

  return (
    <View style={styles.card}>
      <Typography variant="heading">At the door</Typography>
      {!arrived ? (
        <>
          <Typography variant="caption" tone="muted">At the customer&apos;s address? Tap Arrived: it works within {radiusM} m of their pin, and the customer is told you are here.</Typography>
          <Button title="Arrived" variant="primary" fullWidth loading={arrive.isPending} left={<Ionicons name="location" size={18} color={colors.textOnPrimary} />} onPress={() => { setError(null); arrive.mutate(); }} />
        </>
      ) : (
        <>
          <Typography variant="label">Arrived at {timeOf(state.arrived_at!)}{state.arrived_m !== null ? ` · ${state.arrived_m} m from the pin` : ""}</Typography>
          <Typography variant="caption" tone="muted">If the customer comes out, deliver straight away. No returns at the door: they take the order, or refuse it. Problems with items go to support afterwards.</Typography>
          <Button title={`Call customer (${state.calls} of ${state.calls_needed})`} variant="secondary" fullWidth left={<Ionicons name="call" size={16} color={colors.primary} />} onPress={onCall} />
          {state.gave_up_at ? (
            <Typography variant="label" tone="accent">
              {state.gave_up_kind === "refused" ? "Refused" : "Not answering"} recorded at {timeOf(state.gave_up_at)}. Wait for support&apos;s call.
            </Typography>
          ) : canGiveUp ? (
            <Typography variant="caption" tone="success">The wait is over. Still no answer? Tap Customer not answering.</Typography>
          ) : (
            <Typography variant="caption" tone="muted">
              Customer not answering opens {unlockAt && !waitOver ? `at ${timeOf(state.unlock_at!)}` : "now"}
              {callsLeft > 0 ? ` after ${callsLeft} more ${callsLeft === 1 ? "call" : "calls"}` : ""} ({state.wait_min} min and {state.calls_needed} calls from arriving).
            </Typography>
          )}
          <TextInput value={note} onChangeText={setNote} placeholder="Note for support (optional): gate locked, wrong floor…" placeholderTextColor={colors.textMuted} style={styles.input} maxLength={300} />
          <View style={styles.row}>
            <Button
              title="Customer not answering"
              size="sm"
              variant="secondary"
              disabled={!canGiveUp}
              loading={giveUp.isPending && giveUp.variables === "not_answering"}
              onPress={() =>
                Alert.alert("Customer not answering?", "Support gets a ticket with your arrival, your calls and this time. They call the customer and tell you what to do.", [
                  { text: "Keep trying", style: "cancel" },
                  { text: "Yes, not answering", onPress: () => giveUp.mutate("not_answering") },
                ])
              }
              style={{ flex: 1 }}
            />
            <Button
              title="Customer refused"
              size="sm"
              variant="ghost"
              loading={giveUp.isPending && giveUp.variables === "refused"}
              onPress={() =>
                Alert.alert("Customer refused the order?", "Only if the customer refuses the whole order at the door. Support gets a ticket and tells you what to do.", [
                  { text: "Cancel", style: "cancel" },
                  { text: "Yes, refused", style: "destructive", onPress: () => giveUp.mutate("refused") },
                ])
              }
              style={{ flex: 1 }}
            />
          </View>
        </>
      )}
      {error ? <Typography variant="caption" tone="danger" accessibilityLiveRegion="polite">{error}</Typography> : null}
      {done ? <Typography variant="caption" tone="success">{done}</Typography> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1.5, borderColor: colors.primary, padding: spacing.lg, gap: spacing.sm },
  row: { flexDirection: "row", gap: spacing.sm },
  input: { minHeight: 44, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: spacing.md, color: colors.text, backgroundColor: colors.surface },
});
