import { StyleSheet, View } from "react-native";

import { Tag, Typography } from "@/components/ui";
import { makeStyles } from "@/lib/theme";
import { formatInr, type Bill } from "@ration/shared";

function Row({ label, value, struck, tone }: { label: string; value: string; struck?: string | null; tone?: "mint" | "default" }) {
  const styles = useStyles();
  return (
    <View style={styles.row}>
      <Typography variant="label">{label}</Typography>
      <View style={styles.value}>
        {struck ? <Typography variant="small" tone="muted" style={styles.strike}>{struck}</Typography> : null}
        <Typography variant="label" weight={tone === "mint" ? "heavy" : undefined} tone={tone ?? "default"}>{value}</Typography>
      </View>
    </View>
  );
}

/**
 * The bill (the Cart mockup): items with "You save" beside them and the MRP struck, the fees
 * (delivery struck and FREE when the cart unlocked it), the tip, To pay, and "Your savings on this
 * order" in a green bar when there are savings. Only what the bill itself shows is counted.
 */
export function BillSummary({ bill, waivedDelivery }: {
  bill: Bill;
  /** The store's delivery fee, when this cart gets delivery free (shown struck beside FREE). */
  waivedDelivery?: number;
}) {
  const styles = useStyles();
  const saved = bill.item_savings + bill.discount + (bill.delivery_fee === 0 && waivedDelivery ? waivedDelivery : 0);
  return (
    <View style={styles.card}>
      <Typography variant="heading" weight="heavy" accessibilityRole="header">Bill</Typography>
      <View style={styles.row}>
        <View style={styles.itemsLabel}>
          <Typography variant="label">Items</Typography>
          {bill.item_savings > 0 ? <Tag label={`You save ${formatInr(bill.item_savings)}`} tone="mint" /> : null}
        </View>
        <View style={styles.value}>
          {bill.mrp_total > bill.subtotal ? <Typography variant="small" tone="muted" style={styles.strike}>{formatInr(bill.mrp_total)}</Typography> : null}
          <Typography variant="label">{formatInr(bill.subtotal)}</Typography>
        </View>
      </View>
      {bill.discount > 0 ? <Row label={`Coupon ${bill.coupon_code ?? ""}`.trim()} value={`-${formatInr(bill.discount)}`} tone="mint" /> : null}
      <Row
        label="Delivery"
        value={bill.delivery_fee === 0 ? "FREE" : formatInr(bill.delivery_fee)}
        struck={bill.delivery_fee === 0 && waivedDelivery ? formatInr(waivedDelivery) : null}
        tone={bill.delivery_fee === 0 ? "mint" : "default"}
      />
      {/* pricing build (0141): the small cart fee and carry bags (by choice) replace the ₹5 handling fee. */}
      {bill.small_order_fee > 0 ? <Row label="Small cart fee" value={formatInr(bill.small_order_fee)} /> : null}
      {bill.bag_fee > 0 ? <Row label="Carry bags" value={formatInr(bill.bag_fee)} /> : null}
      {bill.handling_fee > 0 ? <Row label="Handling fee" value={formatInr(bill.handling_fee)} /> : null}
      {bill.tip > 0 ? <Row label="Delivery partner tip" value={formatInr(bill.tip)} /> : null}
      <View style={styles.divider} />
      <View style={styles.row}>
        <Typography variant="heading" weight="black">To pay</Typography>
        <Typography variant="heading" weight="black">{formatInr(bill.total)}</Typography>
      </View>
      {saved > 0 ? (
        <View style={styles.savings} accessible accessibilityLabel={`Your savings on this order: ${formatInr(saved)}`}>
          <Typography variant="label" weight="heavy" tone="onPrimary">Your savings on this order</Typography>
          <Typography variant="label" weight="heavy" tone="onPrimary">{formatInr(saved)}</Typography>
        </View>
      ) : null}
      <Typography variant="caption" tone="muted">Prices include all taxes.</Typography>
    </View>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    card: { backgroundColor: c.card, borderRadius: t.radius.tile, borderWidth: 1, borderColor: c.line, padding: 14, gap: 8 },
    row: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
    value: { flexDirection: "row", alignItems: "baseline", gap: 6 },
    itemsLabel: { flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 1 },
    divider: { height: 1, backgroundColor: c.lineSoft, marginVertical: 4 },
    strike: { textDecorationLine: "line-through" },
    savings: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", backgroundColor: c.primary, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, marginTop: 4 },
  }),
);
