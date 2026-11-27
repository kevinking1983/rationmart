import { StyleSheet, View } from "react-native";

import { brandMark, companyFactsOf, companyLineOf, trademarkNoteOf } from "@ration/shared";

import { Typography } from "@/components/ui";
import { colors, radius, spacing } from "@/constants/theme";
import { useCompany } from "@/lib/company";

/** The brand line and the company details (Console > Company) on the delivery app's Account tab; what is not set yet is left out. */
export function CompanyDetails() {
  const company = useCompany();
  const tm = trademarkNoteOf(company);
  return (
    <View style={styles.card} accessibilityLabel={`About ${brandMark(company)}`}>
      <Typography variant="label" weight="semibold">{companyLineOf(company)}</Typography>
      {companyFactsOf(company).filter((f) => f.value).map((f) => (
        <Typography key={f.key} variant="caption" tone="muted" selectable>{f.label}: {f.value}</Typography>
      ))}
      {tm ? <Typography variant="caption" tone="muted">{tm}</Typography> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { marginTop: spacing.lg, backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.lg, gap: spacing.xs },
});
