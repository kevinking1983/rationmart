import type { AiReportFeature } from "@ration/api";
import { StyleSheet, Text, View } from "react-native";

import { ReportAi } from "@/components/assistant/ReportAi";
import { makeStyles } from "@/lib/theme";
import { word } from "@ration/shared/src/words";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    row: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
    badge: { backgroundColor: c.primary, borderRadius: 5, paddingHorizontal: 5, paddingVertical: 1 },
    text: { color: c.onPrimary, fontSize: t.fs(9), lineHeight: t.fs(13), fontWeight: "900", letterSpacing: 0.7 },
  }),
);

/**
 * The "AI" mark every AI suggestion carries (company rule; the owner's rule 4), with Report beside
 * it when `report` is given (0112: what the AI answered and what was asked go to Console > AI reports).
 * The customer or staff still decide: put Accept / Edit / Reject (or Add / Skip) next to the suggestion.
 */
export function AiBadge({ report }: {
  report?: { feature: AiReportFeature; answer: string | (() => string); asked?: string | null; recommendationId?: string | null };
}) {
  const s = useStyles();
  const badge = (
    <View style={s.badge} accessible accessibilityLabel={word("ui.suggestedByAi2")}>
      <Text style={s.text}>{word("common.ai")}</Text>
    </View>
  );
  if (!report) return badge;
  return (
    <View style={s.row}>
      {badge}
      <ReportAi feature={report.feature} answer={report.answer} asked={report.asked} recommendationId={report.recommendationId} />
    </View>
  );
}
