import { Stack } from "expo-router";
import { StyleSheet, View } from "react-native";

import { brandMark, companyFactsOf, companyLineOf, trademarkNoteOf } from "@ration/shared";

import { Screen, Typography } from "@/components/ui";
import { radius, spacing } from "@/constants/theme";
import { useCompany } from "@/lib/api/company";
import { makeStyles } from "@/lib/theme";

/** About RationMart: the brand line and the company details (Console > Company), open to visitors too. */
export default function AboutScreen() {
  const styles = useStyles();
  const company = useCompany();
  const tm = trademarkNoteOf(company);
  return (
    <Screen scroll edges={["bottom"]}>
      <Stack.Screen options={{ title: `About ${company.brand}` }} />
      <Typography variant="title">{brandMark(company)}</Typography>
      <Typography style={{ marginTop: spacing.sm }}>
        Fresh produce, dairy, snacks and household essentials from neighbourhood stores: in about 10 minutes, or in 2 days for a larger range on the day you choose.
      </Typography>
      <View style={styles.card}>
        <Typography variant="label" weight="semibold">{companyLineOf(company)}</Typography>
        {companyFactsOf(company).map((f) => (
          <View key={f.key} style={styles.fact}>
            <Typography variant="caption" tone="muted">{f.label}</Typography>
            <Typography variant="label" selectable>{f.value ?? "To be added"}</Typography>
          </View>
        ))}
        {tm ? <Typography variant="caption" tone="muted">{tm}</Typography> : null}
      </View>
    </Screen>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    card: { marginTop: spacing.lg, gap: spacing.sm, padding: spacing.md, backgroundColor: c.card, borderRadius: radius.lg, borderWidth: 1, borderColor: c.line },
    fact: { gap: 2 },
  }),
);
