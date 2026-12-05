import { billView, describeBillError, type BillRow } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import { ActivityIndicator, StyleSheet, View } from "react-native";

import { Typography } from "@/components/ui";
import { billApi } from "@/lib/api/bill";
import { useCompany } from "@/lib/api/company";
import { makeStyles, useTheme } from "@/lib/theme";
import { word } from "@ration/shared/src/words";

const toneOf = (row: BillRow) => (row.tone === "success" ? "mint" : row.tone === "danger" ? "danger" : row.tone === "muted" ? "muted" : "default");

function Row({ row }: { row: BillRow }) {
  const styles = useStyles();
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
  const styles = useStyles();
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
  const styles = useStyles();
  const { colors: c } = useTheme();
  const bill = useQuery({ queryKey: ["order", orderId, "bill"], queryFn: () => billApi.get(orderId) });
  // The brand's trademark sign on the bill (RationMart™ or ®, Console > Company).
  const company = useCompany();
  if (bill.isLoading) return <View style={styles.card}><ActivityIndicator color={c.primaryInk} accessibilityLabel={word("orders.loadingTheBill")} /></View>;
  if (!bill.data) return <View style={styles.card}><Typography variant="label" tone="muted">{describeBillError(bill.error)}</Typography></View>;
  const v = billView(bill.data, { company });
  return (
    <View style={styles.card}>
      <View>
        <Typography variant="heading" weight="heavy" accessibilityRole="header">{word("common.bill")}</Typography>
        {v.header.map((h) => <Typography key={h} variant="caption" tone="muted">{h}</Typography>)}
      </View>
      <Section rows={v.items} />
      <Section rows={[...v.charges, v.total]} />
      {v.savings ? <View style={styles.savings}><Typography variant="label" weight="heavy" tone="onPrimary">{v.savings}</Typography></View> : null}
      <Section title={word("common.payment")} rows={v.payments} />
      <Section title={word("orders.refundsAndCredits")} rows={v.net ? [...v.after, v.net] : v.after} />
      <Section title={word("orders.ofWhichGst")} rows={v.gst} />
      <Typography variant="caption" tone="muted">{v.gstNote}</Typography>
      {v.notes.map((n) => <Typography key={n} variant="caption" tone="muted">{n}</Typography>)}
      <View style={styles.section}>
        {v.seller.map((s) => <Typography key={s} variant="caption" tone="muted">{s}</Typography>)}
      </View>
    </View>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    card: { backgroundColor: c.card, borderRadius: t.radius.tile, borderWidth: 1, borderColor: c.line, padding: 14, gap: 12 },
    section: { gap: 4, borderTopWidth: 1, borderTopColor: c.lineSoft, paddingTop: 8 },
    row: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: 12 },
    strike: { textDecorationLine: "line-through" },
    savings: { backgroundColor: c.primary, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10 },
  }),
);
