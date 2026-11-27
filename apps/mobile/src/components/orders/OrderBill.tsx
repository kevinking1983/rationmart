import { billView, describeBillError, type BillRow } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import { ActivityIndicator, StyleSheet, View } from "react-native";

import { Typography } from "@/components/ui";
import { colors, radius, spacing } from "@/constants/theme";
import { billApi } from "@/lib/api/bill";
import { useCompany } from "@/lib/api/company";

const toneOf = (row: BillRow) => (row.tone === "success" ? "success" : row.tone === "danger" ? "danger" : row.tone === "muted" ? "muted" : "default");

function Row({ row }: { row: BillRow }) {
  const strong = row.tone === "strong";
  return (
    <View style={styles.row}>
      <View style={{ flex: 1 }}>
        <Typography variant="label" tone={toneOf(row)} weight={strong ? "semibold" : undefined} style={row.struck ? styles.strike : undefined}>{row.label}</Typography>
        {row.sub ? <Typography variant="caption" tone="muted">{row.sub}</Typography> : null}
      </View>
      <Typography variant="label" tone={toneOf(row)} weight={strong ? "semibold" : undefined}>{row.value}</Typography>
    </View>
  );
}

function Section({ title, rows }: { title?: string; rows: BillRow[] }) {
  if (!rows.length) return null;
  return (
    <View style={styles.section}>
      {title ? <Typography variant="caption" tone="muted" weight="semibold">{title.toUpperCase()}</Typography> : null}
      {rows.map((r, i) => <Row key={i} row={r} />)}
    </View>
  );
}

/** The order's bill (0077): every number from the server, the same as the website and the Console. */
export function OrderBill({ orderId }: { orderId: string }) {
  const bill = useQuery({ queryKey: ["order", orderId, "bill"], queryFn: () => billApi.get(orderId) });
  // The brand's trademark sign on the bill (RationMart™ or ®, Console > Company).
  const company = useCompany();
  if (bill.isLoading) return <View style={styles.card}><ActivityIndicator color={colors.primary} accessibilityLabel="Loading the bill" /></View>;
  if (!bill.data) return <View style={styles.card}><Typography variant="label" tone="muted">{describeBillError(bill.error)}</Typography></View>;
  const v = billView(bill.data, { company });
  return (
    <View style={styles.card}>
      <View>
        <Typography variant="heading" accessibilityRole="header">Bill</Typography>
        {v.header.map((h) => <Typography key={h} variant="caption" tone="muted">{h}</Typography>)}
      </View>
      <Section rows={v.items} />
      <Section rows={[...v.charges, v.total]} />
      {v.savings ? <Typography variant="caption" tone="success">{v.savings}</Typography> : null}
      <Section title="Payment" rows={v.payments} />
      <Section title="Refunds and credits" rows={v.net ? [...v.after, v.net] : v.after} />
      <Section title="Of which GST" rows={v.gst} />
      <Typography variant="caption" tone="muted">{v.gstNote}</Typography>
      {v.notes.map((n) => <Typography key={n} variant="caption" tone="muted">{n}</Typography>)}
      <View style={styles.section}>
        {v.seller.map((s) => <Typography key={s} variant="caption" tone="muted">{s}</Typography>)}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.lg, gap: spacing.md },
  section: { gap: spacing.xs, borderTopWidth: 1, borderTopColor: colors.divider, paddingTop: spacing.sm },
  row: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: spacing.md },
  strike: { textDecorationLine: "line-through" },
});
