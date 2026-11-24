import { RIDER_PROBLEMS, type RiderProblem } from "@ration/api";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";

import { Button, Typography } from "@/components/ui";
import { colors, radius, spacing } from "@/constants/theme";
import { riderAppApi } from "@/lib/api";
import { sendPositionNow } from "@/lib/location";
import { tapError } from "@/lib/taps";

/**
 * "Report a problem" after pickup: a plain button (it works with the rider assistant off) that
 * opens the urgent support ticket with the rider's words. Support calls back and says what to do
 * with the order; nothing changes on the order here. At the door, "Customer not answering" and
 * "Customer refused" stay on the door card (they need the wait and the calls).
 */
export function ProblemCard({ orderId, onSent }: { orderId: string; onSent: () => void }) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<RiderProblem | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const send = useMutation({
    mutationFn: async () => {
      if (!kind) throw new Error("Choose what happened.");
      await sendPositionNow();
      return riderAppApi.rider.reportProblem(orderId, kind, note.trim());
    },
    onMutate: () => { setError(null); setSent(null); },
    onSuccess: (r) => {
      setSent(`Sent: support has ticket ${r.ticket_number}${r.existing ? " (added to the open one)" : ""}. Wait for their call: they tell you what to do with the order.`);
      setOpen(false);
      setKind(null);
      setNote("");
      onSent();
    },
    onError: (e) => setError(e instanceof Error && e.message === "Choose what happened." ? e.message : tapError(e)),
  });
  return (
    <View style={styles.card}>
      {!open ? (
        <Button title="Report a problem" variant="secondary" fullWidth onPress={() => { setSent(null); setOpen(true); }} />
      ) : (
        <>
          <Typography variant="heading">What happened?</Typography>
          {RIDER_PROBLEMS.map((p) => (
            <Pressable key={p.kind} onPress={() => setKind(p.kind)} style={[styles.choice, kind === p.kind && styles.choiceOn]}
                       accessibilityRole="radio" accessibilityState={{ checked: kind === p.kind }}>
              <Typography variant="label" weight={kind === p.kind ? "semibold" : undefined}>{p.label}</Typography>
            </Pressable>
          ))}
          <TextInput value={note} onChangeText={setNote} placeholder={kind === "other" ? "Write what happened (needed)" : "A note for support (optional)"}
                     placeholderTextColor={colors.textMuted} style={styles.input} maxLength={500} multiline />
          <View style={styles.row}>
            <Button title="Send to support" variant="primary" loading={send.isPending} disabled={!kind || (kind === "other" && !note.trim())} onPress={() => send.mutate()} style={{ flex: 1 }} />
            <Button title="Cancel" variant="ghost" disabled={send.isPending} onPress={() => { setOpen(false); setError(null); }} />
          </View>
        </>
      )}
      {error ? <Typography variant="caption" tone="danger" accessibilityLiveRegion="polite">{error}</Typography> : null}
      {sent ? <Typography variant="caption" tone="success" accessibilityLiveRegion="polite">{sent}</Typography> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.lg, gap: spacing.sm },
  choice: { minHeight: 44, justifyContent: "center", paddingHorizontal: spacing.md, borderRadius: radius.md, borderWidth: 1.5, borderColor: colors.border },
  choiceOn: { borderColor: colors.primary, backgroundColor: colors.primaryTint },
  input: { minHeight: 64, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, padding: spacing.md, color: colors.text, backgroundColor: colors.surface, textAlignVertical: "top" },
  row: { flexDirection: "row", gap: spacing.sm, alignItems: "center" },
});
