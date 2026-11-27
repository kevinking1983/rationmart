import { TAB_ENTRY_LABEL, VEHICLE_LABEL, PAY_METHOD_LABEL, type RiderTabLine } from "@ration/api";
import { formatInr } from "@ration/shared";
import { useQuery } from "@tanstack/react-query";
import { StyleSheet, View } from "react-native";

import { LoadError } from "@/components/LoadError";
import { Button, Screen, Typography } from "@/components/ui";
import { colors, radius, spacing } from "@/constants/theme";
import { tabApi } from "@/lib/api";
import { queryKeys } from "@/lib/query";

const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
const day = (d: string) => new Date(`${d}T00:00:00+05:30`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
const money = (p: number) => (p < 0 ? `-${formatInr(-p)}` : formatInr(p));

function LineRow({ l }: { l: RiderTabLine }) {
  const min = l.pay > l.drop_pay + l.km_pay;
  const label = `${l.order_number}, ${l.status === "pending" ? "pending" : "earned"}, ${formatInr(l.amount)}: ${l.km} kilometres, ${formatInr(l.pay)} pay${l.tip ? ` and ${formatInr(l.tip)} tip` : ""}`;
  return (
    <View style={styles.row} accessible accessibilityLabel={label}>
      <View style={{ flex: 1, gap: 2 }}>
        <Typography weight="semibold">{l.order_number}{l.status === "pending" ? "  · pending" : ""}</Typography>
        <Typography variant="caption" tone="muted">
          {when(l.earned_at ?? l.allotted_at)} · {l.km} km · {formatInr(l.drop_pay)} + {formatInr(l.km_pay)}{min ? ` → minimum ${formatInr(l.pay)}` : ""}{l.tip ? ` · tip ${formatInr(l.tip)}` : ""}
        </Typography>
      </View>
      <Typography weight="semibold" tone={l.status === "pending" ? "muted" : "default"}>{formatInr(l.amount)}</Typography>
    </View>
  );
}

/** The rider's tab: what RATION owes them, deliveries (pending and earned) and what was paid. */
export default function TabScreen() {
  const tab = useQuery({ queryKey: queryKeys.tab, queryFn: () => tabApi.mine() });
  const t = tab.data;
  const lines = (t?.lines ?? []).filter((l) => l.status !== "void");
  return (
    <Screen scroll>
      <Typography variant="title" accessibilityRole="header">My tab</Typography>
      {tab.isError ? <LoadError what="your tab" onRetry={() => void tab.refetch()} /> : !t ? (
        <Typography tone="muted">Loading…</Typography>
      ) : !t.has_tab ? (
        <Typography tone="muted" style={{ marginTop: spacing.md }}>You deliver for a shop: the shop pays you directly, so there is no RationMart tab.</Typography>
      ) : (
        <>
          <View style={styles.card} accessible accessibilityLabel={`RationMart owes you ${money(t.summary.balance)}. Pending: ${formatInr(t.summary.pending)}.`}>
            <Typography variant="caption" tone="muted">RATIONMART OWES YOU</Typography>
            <Typography variant="display">{money(t.summary.balance)}</Typography>
            <Typography variant="caption" tone="muted">
              Earned {formatInr(t.summary.earned)} ({t.summary.earned_count} deliveries, tips {formatInr(t.summary.tips)})
              {t.summary.bonuses ? ` + bonus ${formatInr(t.summary.bonuses)}` : ""}{t.summary.deductions ? ` − ${formatInr(t.summary.deductions)}` : ""} − paid {formatInr(t.summary.paid)}
            </Typography>
            {t.summary.pending_count ? (
              <Typography variant="caption" tone="muted">Pending: {formatInr(t.summary.pending)} on {t.summary.pending_count} {t.summary.pending_count === 1 ? "delivery" : "deliveries"} still on the way</Typography>
            ) : null}
          </View>
          <Typography variant="caption" tone="muted" style={{ marginTop: spacing.sm }}>
            {VEHICLE_LABEL[t.vehicle]}: {formatInr(t.rates.per_drop)} per drop + {formatInr(t.rates.per_km)} per km, at least {formatInr(t.rates.minimum)}, plus tips.
            A delivery counts once delivered (or if the customer could not be reached). RationMart pays you in person. Cash collected at the door is handed in at the store.
          </Typography>

          <Typography variant="heading" style={{ marginTop: spacing.lg }}>Deliveries (last 30 days)</Typography>
          {lines.length ? lines.map((l) => <LineRow key={l.id} l={l} />) : <Typography tone="muted">No deliveries yet.</Typography>}

          <Typography variant="heading" style={{ marginTop: spacing.lg }}>Payments</Typography>
          {t.entries.filter((e) => !e.cancelled_at).length ? t.entries.filter((e) => !e.cancelled_at).map((e) => (
            <View key={e.id} style={styles.row} accessible accessibilityLabel={`${TAB_ENTRY_LABEL[e.kind]} ${formatInr(e.amount)} on ${day(e.paid_on)}`}>
              <View style={{ flex: 1, gap: 2 }}>
                <Typography weight="semibold">{TAB_ENTRY_LABEL[e.kind]}{e.method ? ` · ${PAY_METHOD_LABEL[e.method]}` : ""}</Typography>
                <Typography variant="caption" tone="muted">{day(e.paid_on)}{e.note ? ` · ${e.note}` : ""}</Typography>
              </View>
              <Typography weight="semibold" tone={e.kind === "bonus" ? "success" : "default"}>{e.kind === "bonus" ? "+" : "−"}{formatInr(e.amount)}</Typography>
            </View>
          )) : <Typography tone="muted">Nothing paid in the last 30 days.</Typography>}
          <Button title="Refresh" variant="ghost" fullWidth loading={tab.isRefetching} style={{ marginTop: spacing.lg }} onPress={() => void tab.refetch()} />
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: { marginTop: spacing.lg, backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.lg, gap: spacing.xs },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
});
