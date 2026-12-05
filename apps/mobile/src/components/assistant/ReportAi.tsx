import { AI_REPORT_REASONS, describeReportError, type AiReportFeature, type AiReportReason } from "@ration/api";
import { useState } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";

// Straight from the files, not "@/components/ui": the AI badge there shows this component.
import { Button } from "@/components/ui/Button";
import { Typography } from "@/components/ui/Typography";
import { makeStyles, useTheme } from "@/lib/theme";
import { aiReportsApi } from "@/lib/api/account";
import { word } from "@ration/shared/src/words";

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
  const styles = useStyles();
  const { colors: c, dark } = useTheme();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<AiReportReason | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (sent) return <Typography variant="caption" tone="muted" accessibilityLiveRegion="polite">{word("common.thanksRationmartSTeam")}</Typography>;
  if (!open) {
    return (
      <Pressable onPress={() => setOpen(true)} hitSlop={8} style={styles.link} accessibilityRole="button" accessibilityLabel={word("common.reportThisAiAnswer")}>
        <Typography variant="caption" tone="muted" weight="semibold" style={{ textDecorationLine: "underline" }}>{word("common.report")}</Typography>
      </Pressable>
    );
  }
  const send = async () => {
    if (!reason) return setError(word("common.chooseWhatIsWrong"));
    setBusy(true);
    setError(null);
    try {
      const text = typeof answer === "function" ? answer() : answer;
      await aiReportsApi.report({ feature, answer: text || word("common.emptyAnswer"), reason, asked: asked ?? null, note, recommendationId: recommendationId ?? null, surface: "app" });
      setSent(true);
    } catch (e) {
      setError(describeReportError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={styles.box} accessibilityLabel={word("common.reportThisAiAnswer")}>
      <Typography variant="label" weight="semibold">{word("common.whatIsWrongWith")}</Typography>
      <View style={styles.chips} accessibilityRole="radiogroup">
        {AI_REPORT_REASONS.map((r) => (
          <Pressable key={r.key} onPress={() => setReason(r.key)} style={[styles.chip, reason === r.key && styles.chipOn]}
            accessibilityRole="radio" accessibilityState={{ checked: reason === r.key }} accessibilityLabel={r.label}>
            <Typography variant="caption" weight={reason === r.key ? "semibold" : undefined} tone={reason === r.key ? "primary" : "default"}>{r.label}</Typography>
          </Pressable>
        ))}
      </View>
      <TextInput value={note} onChangeText={setNote} maxLength={500} placeholder={word("assistant.tellUsMoreOptionalNo")}
        placeholderTextColor={c.muted} keyboardAppearance={dark ? "dark" : "light"} style={styles.input} accessibilityLabel={word("assistant.tellUsMoreOptional")} />
      {error ? <Typography variant="caption" tone="danger" accessibilityLiveRegion="polite">{error}</Typography> : null}
      <View style={styles.row}>
        <Button title={word("common.sendReport")} size="sm" loading={busy} onPress={() => void send()} />
        <Button title={word("common.cancel")} size="sm" variant="ghost" onPress={() => { setOpen(false); setError(null); }} />
      </View>
    </View>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    link: { alignSelf: "flex-start", minHeight: 32, justifyContent: "center" },
    box: { gap: 8, padding: 12, borderRadius: t.radius.card, borderWidth: 1, borderColor: c.line, backgroundColor: c.card },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: 4 },
    chip: { paddingHorizontal: 8, minHeight: 36, justifyContent: "center", borderRadius: t.radius.pill, borderWidth: 1, borderColor: c.line },
    chipOn: { borderColor: c.primaryInk, backgroundColor: c.mint },
    input: { minHeight: 44, borderWidth: 1, borderColor: c.line, borderRadius: t.radius.button, paddingHorizontal: 8, color: c.ink, fontSize: t.fs(14) },
    row: { flexDirection: "row", gap: 8 },
  }),
);
