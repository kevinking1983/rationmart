import { TAB_ENTRY_LABEL, VEHICLE_LABEL, PAY_METHOD_LABEL, type RiderTabLine } from "@ration/api";
import { formatInr } from "@ration/shared";
import { useQuery } from "@tanstack/react-query";
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, View } from "react-native";

import { LoadError } from "@/components/LoadError";
import { Card, Screen, TopBar, TopBarFigure, Typography } from "@/components/ui";
import { tabApi } from "@/lib/api";
import { usePullRefresh } from "@/lib/pull";
import { queryKeys } from "@/lib/query";
import { makeStyles, useTheme } from "@/lib/theme";

const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
const day = (d: string) => new Date(`${d}T00:00:00+05:30`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
const money = (p: number) => (p < 0 ? `-${formatInr(-p)}` : formatInr(p));

function LineRow({ l, first }: { l: RiderTabLine; first: boolean }) {
  const s = useStyles();
  const min = l.pay > l.drop_pay + l.km_pay;
  const label = `${l.order_number}, ${l.status === "pending" ? "pending" : "earned"}, ${formatInr(l.amount)}: ${l.km} kilometres, ${formatInr(l.pay)} pay${l.tip ? ` and ${formatInr(l.tip)} tip` : ""}`;
  return (
    <View style={[s.row, !first && s.rule]} accessible accessibilityLabel={label}>
      <View style={s.rowBody}>
        <Typography variant="label" weight="heavy">{l.order_number}{l.status === "pending" ? "  · pending" : ""}</Typography>
        <Typography variant="caption" tone="muted">
          {when(l.earned_at ?? l.allotted_at)} · {l.km} km · {formatInr(l.drop_pay)} + {formatInr(l.km_pay)}{min ? ` → minimum ${formatInr(l.pay)}` : ""}{l.tip ? ` · tip ${formatInr(l.tip)}` : ""}
        </Typography>
      </View>
      <Typography variant="label" weight="heavy" tone={l.status === "pending" ? "muted" : "default"}>{formatInr(l.amount)}</Typography>
    </View>
  );
}

/** The rider's tab: what RATION owes them, deliveries (pending and earned) and what was paid. */
export default function TabScreen() {
  const s = useStyles();
  const { colors: c } = useTheme();
  const tab = useQuery({ queryKey: queryKeys.tab, queryFn: () => tabApi.mine() });
  const pull = usePullRefresh(tab.refetch);
  const t = tab.data;
  const lines = (t?.lines ?? []).filter((l) => l.status !== "void");
  const paid = (t?.entries ?? []).filter((e) => !e.cancelled_at);
  return (
    <Screen padded={false} edges={[]}>
      <TopBar
        eyebrow="Paid in person by RationMart"
        title="My tab"
        right={t?.has_tab ? <TopBarFigure value={money(t.summary.balance)} caption="owed to you" label={`RationMart owes you ${money(t.summary.balance)}`} /> : null}
      />
      {tab.isError && !t ? (
        <LoadError what="your tab" onRetry={pull.onRefresh} />
      ) : !t ? (
        <ActivityIndicator color={c.primaryInk} size="large" style={s.loading} accessibilityLabel="Loading" />
      ) : (
        <ScrollView contentContainerStyle={s.list} refreshControl={<RefreshControl refreshing={pull.pulling} onRefresh={pull.onRefresh} tintColor={c.primaryInk} />}>
          {!t.has_tab ? (
            <Card>
              <Typography tone="muted">You deliver for a shop: the shop pays you directly, so there is no RationMart tab.</Typography>
            </Card>
          ) : (
            <>
              <Card eyebrow="RationMart owes you" accessible accessibilityLabel={`RationMart owes you ${money(t.summary.balance)}. Pending: ${formatInr(t.summary.pending)}.`}>
                <Typography variant="display">{money(t.summary.balance)}</Typography>
                <Typography variant="caption" tone="muted">
                  Earned {formatInr(t.summary.earned)} ({t.summary.earned_count} deliveries, tips {formatInr(t.summary.tips)})
                  {t.summary.bonuses ? ` + bonus ${formatInr(t.summary.bonuses)}` : ""}{t.summary.deductions ? ` − ${formatInr(t.summary.deductions)}` : ""} − paid {formatInr(t.summary.paid)}
                </Typography>
                {t.summary.pending_count ? (
                  <Typography variant="caption" tone="gold" weight="semibold">Pending: {formatInr(t.summary.pending)} on {t.summary.pending_count} {t.summary.pending_count === 1 ? "delivery" : "deliveries"} still on the way</Typography>
                ) : null}
              </Card>
              <Card tone="cream">
                <Typography variant="label" weight="heavy">{VEHICLE_LABEL[t.vehicle]}: {formatInr(t.rates.per_drop)} per drop + {formatInr(t.rates.per_km)} per km, at least {formatInr(t.rates.minimum)}, plus tips.</Typography>
                <Typography variant="caption" tone="muted">
                  A delivery counts once delivered (or if the customer could not be reached). RationMart pays you in person. Cash collected at the door is handed in at the store.
                </Typography>
              </Card>

              <Card eyebrow="Deliveries (last 30 days)">
                {lines.length ? lines.map((l, i) => <LineRow key={l.id} l={l} first={i === 0} />) : <Typography tone="muted">No deliveries yet.</Typography>}
              </Card>

              <Card eyebrow="Payments">
                {paid.length ? paid.map((e, i) => (
                  <View key={e.id} style={[s.row, i > 0 && s.rule]} accessible accessibilityLabel={`${TAB_ENTRY_LABEL[e.kind]} ${formatInr(e.amount)} on ${day(e.paid_on)}`}>
                    <View style={s.rowBody}>
                      <Typography variant="label" weight="heavy">{TAB_ENTRY_LABEL[e.kind]}{e.method ? ` · ${PAY_METHOD_LABEL[e.method]}` : ""}</Typography>
                      <Typography variant="caption" tone="muted">{day(e.paid_on)}{e.note ? ` · ${e.note}` : ""}</Typography>
                    </View>
                    <Typography variant="label" weight="heavy" tone={e.kind === "bonus" ? "mint" : "default"}>{e.kind === "bonus" ? "+" : "−"}{formatInr(e.amount)}</Typography>
                  </View>
                )) : <Typography tone="muted">Nothing paid in the last 30 days.</Typography>}
              </Card>
            </>
          )}
        </ScrollView>
      )}
    </Screen>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    loading: { marginTop: t.space.xxl },
    list: { padding: t.space.md, paddingBottom: 100, gap: t.space.md },
    row: { flexDirection: "row", alignItems: "center", gap: t.space.md, paddingVertical: t.space.sm },
    rule: { borderTopWidth: 1, borderTopColor: c.lineSoft },
    rowBody: { flex: 1, gap: 2 },
  }),
);
