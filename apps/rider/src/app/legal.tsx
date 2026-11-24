import Ionicons from "@expo/vector-icons/Ionicons";
import { useLocalSearchParams } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";

import { Screen, Typography } from "@/components/ui";
import { colors, radius, spacing } from "@/constants/theme";
import { useCompany } from "@/lib/company";
import { LEGAL_DRAFT_NOTE, legalPages } from "@/lib/legal";
import { goBack } from "@/lib/nav";

/** The delivery partners' privacy notice and terms (drafts for review), with the grievance officer from the Company page. */
export default function LegalScreen() {
  const { page } = useLocalSearchParams<{ page?: string }>();
  const pages = legalPages(useCompany());
  const p = page === "terms" ? pages.terms : pages.privacy;
  return (
    <Screen padded={false} edges={["top", "bottom"]}>
      <View style={styles.header}>
        <Pressable onPress={() => goBack()} hitSlop={10} style={styles.back} accessibilityRole="button" accessibilityLabel="Back">
          <Ionicons name="arrow-back" size={24} color={colors.text} />
        </Pressable>
        <Typography variant="heading" accessibilityRole="header" style={{ flex: 1 }} numberOfLines={2}>{p.title}</Typography>
      </View>
      <Screen scroll edges={[]}>
        <View style={styles.draft}>
          <Typography variant="label" weight="semibold" style={{ color: colors.goldText }}>{LEGAL_DRAFT_NOTE}</Typography>
        </View>
        <Typography variant="caption" tone="muted" style={{ marginBottom: spacing.md }}>Last updated {p.updated}.</Typography>
        {p.sections.map((s, i) => (
          <View key={i} style={{ marginBottom: spacing.md, gap: spacing.sm }}>
            {s.heading ? <Typography variant="heading" accessibilityRole="header">{s.heading}</Typography> : null}
            {s.body.map((b, j) => <Typography key={j}>{b}</Typography>)}
          </View>
        ))}
      </Screen>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  back: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  draft: { backgroundColor: colors.accentTint, borderRadius: radius.md, padding: spacing.md, marginBottom: spacing.md },
});
