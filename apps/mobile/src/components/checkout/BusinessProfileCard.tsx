import { router } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";

import { BusinessDetailsForm } from "@/components/b2b/BusinessDetailsForm";
import { Button, Typography } from "@/components/ui";
import { makeStyles } from "@/lib/theme";
import { businessDetailsComplete, businessTypeLabel, receivingWords, stateName, useBusinessProfile } from "@/lib/api/b2b";
import { word } from "@ration/shared/src/words";

/**
 * B2B: the buyer's business, saved once and printed on every B2B order. B2B shows its shops only once
 * the business name, a GSTIN that passes its check character (0099) and the type of business (0151)
 * are saved. Saved: one line with Change (Account › Business details); not yet: the business form.
 */
export function BusinessProfileCard({ footer, intro }: { footer?: string; intro?: string }) {
  const styles = useStyles();
  const business = useBusinessProfile();
  const saved = business.data;

  if (business.isError) {
    return (
      <View style={styles.card}>
        <Typography variant="cardTitle" accessibilityRole="header">{word("common.yourBusiness")}</Typography>
        <Typography tone="muted">{word("common.couldNotLoadYour")}</Typography>
        <Button title={word("common.tryAgain")} variant="secondary" size="sm" onPress={() => void business.refetch()} />
      </View>
    );
  }
  if (!business.isSuccess) return null;
  if (!businessDetailsComplete(saved)) {
    return (
      <View style={{ gap: 8 }}>
        {intro ? <Typography tone="muted">{intro}</Typography> : null}
        <BusinessDetailsForm />
        {footer ? <Typography variant="caption" tone="muted">{footer}</Typography> : null}
      </View>
    );
  }
  const billed = saved!.billing_same === false
    ? [saved!.billing_line, saved!.billing_city, saved!.billing_pincode].filter(Boolean).join(", ")
    : "the delivery address";
  const hours = receivingWords(saved!.receiving_days, saved!.receiving_times);
  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Typography variant="cardTitle" accessibilityRole="header" style={{ flex: 1 }}>{word("common.yourBusiness")}</Typography>
        <Pressable onPress={() => router.push("/account/business")} hitSlop={8} accessibilityRole="button" accessibilityLabel={word("checkout.changeYourBusinessDetails")}>
          <Typography variant="label" weight="heavy" tone="primary">{word("common.change")}</Typography>
        </Pressable>
      </View>
      <Typography variant="label">{saved!.business_name}{word("checkout.gstin")}{saved!.gstin}</Typography>
      <Typography variant="caption" tone="muted">
        {word("checkout.billedTo")}{saved!.legal_name || saved!.business_name}, {billed}{saved!.billing_state ? `, ${stateName(saved!.billing_state)}` : ""} · {businessTypeLabel(saved!.business_type)}
      </Typography>
      {hours ? <Typography variant="caption" tone="muted">{word("checkout.receiving")}{hours}</Typography> : null}
      {footer ? <Typography variant="caption" tone="muted">{footer}</Typography> : null}
    </View>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    card: { backgroundColor: c.card, borderRadius: t.radius.tile, borderWidth: 1, borderColor: c.line, padding: 14, gap: 8 },
    head: { flexDirection: "row", alignItems: "center", gap: 8 },
  }),
);
