import { Stack, useLocalSearchParams } from "expo-router";
import { StyleSheet, View } from "react-native";

import { launchingSoonLine } from "@ration/api";
import { isLegalPageKey, LEGAL_DRAFT_NOTE, legalPage } from "@ration/shared";

import { Screen, Typography } from "@/components/ui";
import { colors, radius, spacing } from "@/constants/theme";
import { useCompany } from "@/lib/api/company";
import { useWalletOn } from "@/lib/api/wallet";
import { useLocation } from "@/stores/location";

/**
 * Terms, privacy, refunds and shipping: the same drafts as the website (packages/shared/src/legal.ts),
 * with the company details from Console > Company.
 */
export default function LegalScreen() {
  const { page } = useLocalSearchParams<{ page?: string }>();
  // The wallet's sections only while Console > Settings > Wallet is On (0114).
  const walletOn = useWalletOn();
  const p = legalPage(isLegalPageKey(page) ? page : "terms", useCompany(), { wallet: walletOn });
  // opensoon build (0116): "launching soon" with the planned areas while opening soon is on.
  const soon = useLocation((s) => s.openingSoon);
  return (
    <Screen scroll edges={["bottom"]}>
      <Stack.Screen options={{ title: p.title }} />
      <View style={styles.draft}>
        <Typography variant="label" weight="semibold" style={{ color: colors.goldText }}>{LEGAL_DRAFT_NOTE}</Typography>
      </View>
      {soon?.on ? <Typography variant="label" weight="semibold" style={{ marginBottom: spacing.md }}>{launchingSoonLine(soon)}</Typography> : null}
      <Typography variant="caption" tone="muted" style={{ marginBottom: spacing.md }}>Last updated {p.updated}.</Typography>
      {p.sections.map((s, i) => (
        <View key={i} style={{ marginBottom: spacing.md, gap: spacing.sm }}>
          {s.heading ? <Typography variant="heading" accessibilityRole="header">{s.heading}</Typography> : null}
          {s.body.map((b, j) => <Typography key={j}>{b}</Typography>)}
        </View>
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  draft: { backgroundColor: colors.accentTint, borderRadius: radius.md, padding: spacing.md, marginBottom: spacing.md },
});
