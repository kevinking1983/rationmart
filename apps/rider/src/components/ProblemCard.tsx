import Ionicons from "@expo/vector-icons/Ionicons";
import { RIDER_PROBLEMS, type RiderProblem } from "@ration/api";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";

import { Button, Card, Typography } from "@/components/ui";
import { riderAppApi } from "@/lib/api";
import { sendPositionNow } from "@/lib/location";
import { tapError } from "@/lib/taps";
import { makeStyles, useTheme } from "@/lib/theme";

/**
 * "Report a problem" after pickup: a plain button (it works with the rider assistant off) that
 * opens the urgent support ticket with the rider's words. Support calls back and says what to do
 * with the order; nothing changes on the order here. At the door, "Customer not answering" and
 * "Customer refused" stay on the door card (they need the wait and the calls).
 */
export function ProblemCard({ orderId, onSent }: { orderId: string; onSent: () => void }) {
  const styles = useStyles();
  const { colors: c } = useTheme();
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
    <Card style={styles.card}>
      {!open ? (
        <Button title="Report a problem" variant="outline" fullWidth left={<Ionicons name="alert-circle-outline" size={18} color={c.ink} />} onPress={() => { setSent(null); setOpen(true); }} />
      ) : (
        <>
          <Typography variant="heading">What happened?</Typography>
          {RIDER_PROBLEMS.map((p) => (
            <Pressable key={p.kind} onPress={() => setKind(p.kind)} style={[styles.choice, kind === p.kind && styles.choiceOn]}
                       accessibilityRole="radio" accessibilityState={{ checked: kind === p.kind }}>
              <Typography variant="label" weight={kind === p.kind ? "bold" : undefined} tone={kind === p.kind ? "primary" : "default"}>{p.label}</Typography>
            </Pressable>
          ))}
          <TextInput value={note} onChangeText={setNote} placeholder={kind === "other" ? "Write what happened (needed)" : "A note for support (optional)"}
                     placeholderTextColor={c.muted} style={styles.input} maxLength={500} multiline />
          <View style={styles.row}>
            <Button title="Send to support" variant="primary" loading={send.isPending} disabled={!kind || (kind === "other" && !note.trim())} onPress={() => send.mutate()} style={{ flex: 1 }} />
            <Button title="Cancel" variant="ghost" disabled={send.isPending} onPress={() => { setOpen(false); setError(null); }} />
          </View>
        </>
      )}
      {error ? <Typography variant="caption" tone="danger" accessibilityLiveRegion="polite">{error}</Typography> : null}
      {sent ? <Typography variant="caption" tone="success" accessibilityLiveRegion="polite">{sent}</Typography> : null}
    </Card>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    card: { gap: t.space.sm },
    choice: { minHeight: t.touch + 4, justifyContent: "center", paddingHorizontal: t.space.md, borderRadius: t.radius.card - 2, borderWidth: 1.5, borderColor: c.line, backgroundColor: c.card },
    choiceOn: { borderColor: c.primaryInk, backgroundColor: c.mint },
    input: { minHeight: 64, borderWidth: 1, borderColor: c.line, borderRadius: t.radius.card - 2, padding: t.space.md, color: c.ink, backgroundColor: c.card, textAlignVertical: "top", fontSize: 15 },
    row: { flexDirection: "row", gap: t.space.sm, alignItems: "center" },
  }),
);
