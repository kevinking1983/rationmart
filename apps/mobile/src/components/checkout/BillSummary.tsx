import { StyleSheet, View } from "react-native";

import { Tag, Typography } from "@/components/ui";
import { makeStyles } from "@/lib/theme";
import { formatInr, type Bill } from "@ration/shared";

function Row({ label, value, strike, tone }: { label: string; value: string; strike?: boolean; tone?: "muted" | "success" | "default" }) {
  const styles = useStyles();
  return (
    <View style={styles.row}>
      <Typography variant="label" tone={tone ?? "muted"}>{label}</Typography>
      <Typography variant="label" tone={tone ?? "default"} style={strike ? styles.strike : undefined}>{value}</Typography>
    </View>
  );
}

/**
 * The bill (the mockup's checkout): items with "You save" beside them, the fees (FREE delivery in
 * green), To pay, and "Your savings on this order" in a green bar when there are savings.
 */
export function BillSummary({ bill }: { bill: Bill }) {
  const styles = useStyles();
  // Only what the bill itself shows: the MRP savings and the coupon.
  const saved = bill.item_savings + bill.discount;
  return (
    <View style={styles.card}>
      <Typography variant="heading" weight="heavy" style={{ marginBottom: 4 }}>Bill details</Typography>
      <View style={styles.row}>
        <View style={styles.itemsLabel}>
          <Typography variant="label" tone="muted">Items total</Typography>
          {bill.item_savings > 0 ? <Tag label={`You save ${formatInr(bill.item_savings)}`} tone="mint" /> : null}
        </View>
        <Typography variant="label">{formatInr(bill.subtotal)}</Typography>
      </View>
            {bill.discount > 0 ? <Row label={`Coupon ${bill.coupon_code ?? ""}`.trim()} value={`-${formatInr(bill.discount)}`} tone="success" /> : null}
      <Row label="Delivery fee" value={bill.delivery_fee === 0 ? "FREE" : formatInr(bill.delivery_fee)} tone={bill.delivery_fee === 0 ? "success" : "default"} />
      {bill.small_order_fee > 0 ? <Row label="Small order fee" value={formatInr(bill.small_order_fee)} /> : null}
      <Row label="Handling fee" value={formatInr(bill.handling_fee)} />
      {bill.tip > 0 ? <Row label="Delivery partner tip" value={formatInr(bill.tip)} /> : null}
      <View style={styles.divider} />
      <View style={styles.row}>
        <Typography variant="heading" weight="heavy">To pay</Typography>
        <Typography variant="heading" weight="heavy">{formatInr(bill.total)}</Typography>
      </View>
      {saved > 0 ? (
        <View style={styles.savings} accessible accessibilityLabel={`Your savings on this order: ${formatInr(saved)}`}>
          <Typography variant="label" weight="heavy" tone="onPrimary">Your savings on this order</Typography>
          <Typography variant="label" weight="heavy" tone="onPrimary">{formatInr(saved)}</Typography>
        </View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    card: { backgroundColor: c.card, borderRadius: t.radius.tile, borderWidth: 1, borderColor: c.line, padding: 14, gap: 8 },
    row: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
    itemsLabel: { flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 1 },
    divider: { height: 1, backgroundColor: c.lineSoft, marginVertical: 4 },
    strike: { textDecorationLine: "line-through" },
    savings: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", backgroundColor: c.primary, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, marginTop: 4 },
  }),
);
