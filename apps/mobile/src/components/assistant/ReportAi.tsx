import { AI_REPORT_REASONS, describeReportError, type AiReportFeature, type AiReportReason } from "@ration/api";
import { useState } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";

import { Button, Typography } from "@/components/ui";
import { colors, radius, spacing } from "@/constants/theme";
import { aiReportsApi } from "@/lib/api/account";

/**
 * Report on an AI answer (Google Play's AI-generated content rule, 0112): what is wrong, an optional
 * note, sent to RationMart's team (Console > AI features > AI reports) with what was asked and the
 * answer. Phone numbers and e-mail addresses are removed before it is saved.
 */
export function ReportAi({ feature, answer, asked, recommendationId }: {
  feature: AiReportFeature;
  /** The answer as shown; a function when it is only known at the time of the report. */
  answer: string | (() => string);
  asked?: string | null;
  recommendationId?: string | null;
}) {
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
      const text = typeof answer === "function" ? answer() : answer;
      await aiReportsApi.report({ feature, answer: text || "(empty answer)", reason, asked: asked ?? null, note, recommendationId: recommendationId ?? null, surface: "app" });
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
            <Typography variant="caption" weight={reason === r.key ? "semibold" : undefined} style={reason === r.key ? { color: colors.primary } : undefined}>{r.label}</Typography>
          </Pressable>
        ))}
      </View>
      <TextInput value={note} onChangeText={setNote} maxLength={500} placeholder="Tell us more (optional). No phone numbers or addresses."
        placeholderTextColor={colors.textMuted} style={styles.input} accessibilityLabel="Tell us more (optional)" />
      {error ? <Typography variant="caption" tone="danger" accessibilityLiveRegion="polite">{error}</Typography> : null}
      <View style={styles.row}>
        <Button title="Send report" size="sm" loading={busy} onPress={() => void send()} />
        <Button title="Cancel" size="sm" variant="ghost" onPress={() => { setOpen(false); setError(null); }} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  link: { alignSelf: "flex-start", minHeight: 32, justifyContent: "center" },
  box: { gap: spacing.sm, padding: spacing.md, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs },
  chip: { paddingHorizontal: spacing.sm, minHeight: 36, justifyContent: "center", borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border },
  chipOn: { borderColor: colors.primary, backgroundColor: colors.primaryTint },
  input: { minHeight: 44, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: spacing.sm, color: colors.text },
  row: { flexDirection: "row", gap: spacing.sm },
});
