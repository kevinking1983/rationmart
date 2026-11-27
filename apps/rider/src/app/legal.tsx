import { useLocalSearchParams } from "expo-router";
import { ScrollView, StyleSheet, View } from "react-native";

import { Card, Screen, TopBar, Typography } from "@/components/ui";
import { useCompany } from "@/lib/company";
import { LEGAL_DRAFT_NOTE, legalPages } from "@/lib/legal";
import { goBack } from "@/lib/nav";
import { makeStyles } from "@/lib/theme";

/** The delivery partners' privacy notice and terms (drafts for review), with the grievance officer from the Company page. */
export default function LegalScreen() {
  const s = useStyles();
  const { page } = useLocalSearchParams<{ page?: string }>();
  const pages = legalPages(useCompany());
  const p = page === "terms" ? pages.terms : pages.privacy;
  return (
    <Screen padded={false} edges={["bottom"]}>
      <TopBar eyebrow={`Last updated ${p.updated}`} title={p.title} onBack={() => goBack()} />
      <ScrollView contentContainerStyle={s.body}>
        <Card tone="cream">
          <Typography variant="label" weight="bold" tone="gold">{LEGAL_DRAFT_NOTE}</Typography>
        </Card>
        <Card>
          {p.sections.map((sec, i) => (
            <View key={i} style={[s.section, i > 0 && s.gap]}>
              {sec.heading ? <Typography variant="heading" accessibilityRole="header">{sec.heading}</Typography> : null}
              {sec.body.map((b, j) => <Typography key={j}>{b}</Typography>)}
            </View>
          ))}
        </Card>
      </ScrollView>
    </Screen>
  );
}

const useStyles = makeStyles((_c, t) =>
  StyleSheet.create({
    body: { padding: t.space.md, gap: t.space.md, paddingBottom: t.space.xxl },
    section: { gap: t.space.sm },
    gap: { marginTop: t.space.lg },
  }),
);
