import { AI_REPORT_REASONS, describeReportError, type AiReportFeature, type AiReportReason } from "@ration/api";
import { useState } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";

import { Button, Typography } from "@/components/ui";
import { aiReportsApi } from "@/lib/api";
import { makeStyles, useTheme } from "@/lib/theme";

/**
 * Report on an AI answer in the delivery app (fixes build; the customer app's ReportAi, 0112): what
 * is wrong, an optional note, sent to RationMart's team (Console > AI features > AI reports) with
 * what was said and what the AI read. Phone numbers and e-mail addresses are removed before saving.
 */
export function ReportAi({ feature, answer, asked, recommendationId }: {
  feature: AiReportFeature;
  answer: string;
  asked?: string | null;
  recommendationId?: string | null;
}) {
  const styles = useStyles();
  const { colors: c } = useTheme();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<AiReportReason | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (sent) return <Typography variant="caption" tone="muted" accessibilityLiveRegion="polite">Thanks. RationMart&apos;s team reads every report.</Typography>;
  if (!open) {
    return (
      <Pressable onPress={() => setOpen(true)} hitSlop={8} style={styles.link} accessibilityRole="button" accessibilityLabel="Report this AI answer">
        <Typography variant="caption" tone="muted" weight="semibold" style={{ textDecorationLine: "underline" }}>Report</Typography>
      </Pressable>
    );
  }
  const send = async () => {
    if (!reason) return setError("Choose what is wrong.");
    setBusy(true);
    setError(null);
    try {
      await aiReportsApi.report({ feature, answer: answer || "(empty answer)", reason, asked: asked ?? null, note, recommendationId: recommendationId ?? null, surface: "app" });
      setSent(true);
    } catch (e) {
      setError(describeReportError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={styles.box} accessibilityLabel="Report this AI answer">
      <Typography variant="label" weight="semibold">What is wrong with this AI answer?</Typography>
      <View style={styles.chips} accessibilityRole="radiogroup">
        {AI_REPORT_REASONS.map((r) => (
          <Pressable key={r.key} onPress={() => setReason(r.key)} style={[styles.chip, reason === r.key && styles.chipOn]}
            accessibilityRole="radio" accessibilityState={{ checked: reason === r.key }} accessibilityLabel={r.label}>
            <Typography variant="caption" weight={reason === r.key ? "semibold" : undefined} tone={reason === r.key ? "primary" : "default"}>{r.label}</Typography>
          </Pressable>
        ))}
      </View>
      <TextInput value={note} onChangeText={setNote} maxLength={500} placeholder="Tell us more (optional). No phone numbers or addresses."
        placeholderTextColor={c.muted} style={styles.input} accessibilityLabel="Tell us more (optional)" />
      {error ? <Typography variant="caption" tone="danger" accessibilityLiveRegion="polite">{error}</Typography> : null}
      <View style={styles.row}>
        <Button title="Send report" size="sm" loading={busy} onPress={() => void send()} />
        <Button title="Cancel" size="sm" variant="ghost" onPress={() => { setOpen(false); setError(null); }} />
      </View>
    </View>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    link: { alignSelf: "flex-start", minHeight: 32, justifyContent: "center" },
    box: { gap: t.space.sm, padding: t.space.md, borderRadius: t.radius.card, borderWidth: 1, borderColor: c.line, backgroundColor: c.card },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: t.space.xs },
    chip: { paddingHorizontal: t.space.sm, minHeight: t.touch, justifyContent: "center", borderRadius: t.radius.pill, borderWidth: 1, borderColor: c.line },
    chipOn: { borderColor: c.primaryInk, backgroundColor: c.mint },
    input: { minHeight: t.touch, borderWidth: 1, borderColor: c.line, borderRadius: t.radius.button, paddingHorizontal: t.space.sm, color: c.ink, fontSize: t.fs(14) },
    row: { flexDirection: "row", gap: t.space.sm },
  }),
);
