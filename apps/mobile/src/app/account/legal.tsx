import { router, Stack, useLocalSearchParams } from "expo-router";
import { ScrollView, StyleSheet, View } from "react-native";

import { launchingSoonLine } from "@ration/api";
import { companyLineOf, grievanceTextOf, isLegalPageKey, LEGAL_DRAFT_NOTE, legalPage, type LegalPageKey } from "@ration/shared";

import { Group, SettingRow } from "@/components/account/SettingsList";
import { Screen, Typography } from "@/components/ui";
import { radius, spacing } from "@/constants/theme";
import { useCompany } from "@/lib/api/company";
import { useWalletOn } from "@/lib/api/wallet";
import { useLocation } from "@/stores/location";
import { makeStyles, useTheme } from "@/lib/theme";
import { word } from "@ration/shared/src/words";

/**
 * Terms, privacy, refunds and shipping: the same drafts as the website (packages/shared/src/legal.ts),
 * with the company details from Console > Company.
 */
export default function LegalScreen() {
  const { page } = useLocalSearchParams<{ page?: string }>();
  // Account's one row "Terms, privacy and grievance officer" opens the list; a page key opens that page.
  return isLegalPageKey(page) ? <LegalPageView page={page} /> : <PolicyList />;
}

/** Every policy, the grievance officer and the company, in one place (m-account build). */
function PolicyList() {
  const company = useCompany();
  const grievance = grievanceTextOf(company);
  const open = (key: LegalPageKey) => router.push({ pathname: "/account/legal", params: { page: key } });
  return (
    <Screen padded={false} edges={["bottom"]}>
      <Stack.Screen options={{ title: word("account.termsAndPrivacy") }} />
      <ScrollView contentContainerStyle={{ paddingBottom: 32 }}>
        <Group label={word("common.policies")}>
          <SettingRow title={word("common.termsOfService")} onPress={() => open("terms")} />
          <SettingRow title={word("common.privacyPolicy2")} subtitle={word("account.whatWeKeepAnd")} onPress={() => open("privacy")} />
          <SettingRow title={word("account.refundsAndCancellations")} onPress={() => open("refunds")} />
          <SettingRow title={word("common.shippingAndDelivery")} onPress={() => open("shipping")} />
        </Group>
        <Group label={word("account.grievanceOfficer")}>
          <SettingRow
            title={word("account.raiseAComplaint")}
            subtitle={word("account.weAcknowledgeWithin48", { value: grievance ?? word("account.writeTo", { supportEmail: company.supportEmail }) })}
            onPress={() => router.push("/account/support")}
          />
        </Group>
        <Group label={word("common.company")}>
          <SettingRow title={word("common.about2", { brand: company.brand })} subtitle={companyLineOf(company)} onPress={() => router.push("/account/about")} />
        </Group>
      </ScrollView>
    </Screen>
  );
}

function LegalPageView({ page }: { page: LegalPageKey }) {
  const styles = useStyles();
  const { colors: c } = useTheme();
  // The wallet's sections only while Console > Settings > Wallet is On (0114).
  const walletOn = useWalletOn();
  const p = legalPage(page, useCompany(), { wallet: walletOn });
  // opensoon build (0116): "launching soon" with the planned areas while opening soon is on.
  const soon = useLocation((s) => s.openingSoon);
  return (
    <Screen scroll edges={["bottom"]}>
      <Stack.Screen options={{ title: p.title }} />
      <View style={styles.draft}>
        <Typography variant="label" weight="semibold" style={{ color: c.goldInk }}>{LEGAL_DRAFT_NOTE}</Typography>
      </View>
      {soon?.on ? <Typography variant="label" weight="semibold" style={{ marginBottom: spacing.md }}>{launchingSoonLine(soon)}</Typography> : null}
      <Typography variant="caption" tone="muted" style={{ marginBottom: spacing.md }}>{word("common.lastUpdated")}{p.updated}.</Typography>
      {p.sections.map((s, i) => (
        <View key={i} style={{ marginBottom: spacing.md, gap: spacing.sm }}>
          {s.heading ? <Typography variant="heading" accessibilityRole="header">{s.heading}</Typography> : null}
          {s.body.map((b, j) => <Typography key={j}>{b}</Typography>)}
        </View>
      ))}
    </Screen>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    draft: { backgroundColor: c.cream, borderRadius: radius.md, padding: spacing.md, marginBottom: spacing.md },
  }),
);
