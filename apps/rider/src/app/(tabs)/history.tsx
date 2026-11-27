import type { HistoryTotal } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";

import { LoadError } from "@/components/LoadError";
import { Card, Screen, TopBar, TopBarFigure, Typography } from "@/components/ui";
import { riderAppApi } from "@/lib/api";
import { usePullRefresh } from "@/lib/pull";
import { queryKeys } from "@/lib/query";
import { makeStyles, useTheme } from "@/lib/theme";
import { formatIndiaDay, formatInr, indiaDay, indiaDaysAgo } from "@ration/shared";

/** YYYY-MM-DD in India time, n days before today. */
const fmtDay = (d: string) => formatIndiaDay(d, { weekday: "short", day: "numeric", month: "short" });
const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

const RANGES = [
  { key: "today", label: "Today", days: 0 },
  { key: "7", label: "7 days", days: 6 },
  { key: "30", label: "30 days", days: 29 },
  { key: "90", label: "90 days", days: 89 },
] as const;

/**
 * Every delivery in a period with totals per day or per week (deliveries, distance, pay from the
 * tab). Store and order number only: no customer's address, name or phone after delivery.
 */
export default function HistoryScreen() {
  const styles = useStyles();
  const { colors: c } = useTheme();
  const [range, setRange] = useState<(typeof RANGES)[number]["key"]>("7");
  const [by, setBy] = useState<"day" | "week">("day");
  const r = RANGES.find((x) => x.key === range) ?? RANGES[1];
  const from = indiaDaysAgo(r.days);
  const to = indiaDay();
  const history = useQuery({ queryKey: queryKeys.history(from, to), queryFn: () => riderAppApi.rider.history(from, to) });
  const pull = usePullRefresh(history.refetch);
  const h = history.data;
  const groups: (HistoryTotal & { label: string })[] = h
    ? by === "day"
      ? h.days.map((d) => ({ ...d, label: fmtDay(d.day) }))
      : h.weeks.map((w) => ({ ...w, label: `Week of ${fmtDay(w.week)}` }))
    : [];
  return (
    <Screen padded={false} edges={[]}>
      <TopBar
        eyebrow="Your deliveries and pay"
        title="History"
        right={h ? <TopBarFigure value={formatInr(h.totals.pay)} caption={`${h.totals.deliveries} ${h.totals.deliveries === 1 ? "delivery" : "deliveries"}`} label={`Pay ${formatInr(h.totals.pay)} for ${h.totals.deliveries} deliveries`} /> : null}
      />
      <View style={styles.chips} accessibilityRole="radiogroup">
        {RANGES.map((x) => (
          <Chip key={x.key} label={x.label} on={range === x.key} onPress={() => setRange(x.key)} />
        ))}
      </View>
      {history.isLoading ? (
        <ActivityIndicator color={c.primaryInk} size="large" style={styles.loading} accessibilityLabel="Loading" />
      ) : history.isError && !h ? (
        <LoadError what="your deliveries" onRetry={pull.onRefresh} />
      ) : h ? (
        <ScrollView contentContainerStyle={styles.list} refreshControl={<RefreshControl refreshing={pull.pulling} onRefresh={pull.onRefresh} tintColor={c.primaryInk} />}>
          <Card eyebrow={range === "today" ? "Today" : `${fmtDay(h.from)} to ${fmtDay(h.to)}`} accessible accessibilityLabel={`${h.totals.deliveries} deliveries, ${h.totals.km} kilometres, pay ${formatInr(h.totals.pay)}`}>
            <View style={styles.totals}>
              <Total label="Deliveries" value={String(h.totals.deliveries)} />
              <Total label="Distance" value={`${Number(h.totals.km).toFixed(1)} km`} />
              <Total label="Pay" value={formatInr(h.totals.pay)} />
            </View>
            {h.totals.tips > 0 || h.totals.failed > 0 ? (
              <Typography variant="caption" tone="muted">
                {h.totals.tips > 0 ? `Plus tips ${formatInr(h.totals.tips)}` : ""}{h.totals.tips > 0 && h.totals.failed > 0 ? " · " : ""}
                {h.totals.failed > 0 ? `${h.totals.failed} not delivered at the door (paid as a trip)` : ""}
              </Typography>
            ) : null}
          </Card>
          {range !== "today" && groups.length ? (
            <Card>
              <View style={styles.cardHead}>
                <Typography variant="eyebrow" style={styles.flex}>TOTALS</Typography>
                <View style={styles.inline}>
                  <Chip label="Per day" on={by === "day"} onPress={() => setBy("day")} />
                  <Chip label="Per week" on={by === "week"} onPress={() => setBy("week")} />
                </View>
              </View>
              {groups.map((g) => (
                <View key={g.label} style={[styles.line, styles.rule]}>
                  <Typography variant="label" weight="bold" style={styles.flex}>{g.label}</Typography>
                  <Typography variant="caption" tone="muted">{g.deliveries} · {Number(g.km).toFixed(1)} km</Typography>
                  <Typography variant="label" weight="heavy" style={styles.amount}>{formatInr(g.pay)}</Typography>
                </View>
              ))}
            </Card>
          ) : null}
          <Typography variant="heading" style={styles.section} accessibilityRole="header">Deliveries</Typography>
          {h.rows.length ? (
            h.rows.map((row) => (
              <Card key={row.order_id} style={styles.row} accessible accessibilityLabel={`Order ${row.order_number}, ${row.store}, ${row.outcome === "failed" ? "not delivered" : "delivered"} ${fmtDay(row.day)} ${fmtTime(row.at)}, ${row.km} kilometres, pay ${formatInr(row.pay)}`}>
                <View style={styles.rowBody}>
                  <Typography variant="label" weight="heavy">#{row.order_number} · {row.store}</Typography>
                  <Typography variant="caption" tone={row.outcome === "failed" ? "danger" : "muted"}>
                    {row.outcome === "failed" ? "Not delivered at the door" : "Delivered"} {fmtDay(row.day)}, {fmtTime(row.at)} · {row.items} {row.items === 1 ? "item" : "items"} · {Number(row.km).toFixed(1)} km
                  </Typography>
                </View>
                <View style={styles.end}>
                  <Typography variant="label" weight="heavy">{formatInr(row.pay)}</Typography>
                  {row.tip > 0 ? <Typography variant="caption" tone="mint" weight="semibold">+ tip {formatInr(row.tip)}</Typography> : null}
                </View>
              </Card>
            ))
          ) : (
            <Card style={styles.empty}>
              <Typography tone="muted" center>No deliveries in this period.</Typography>
            </Card>
          )}
        </ScrollView>
      ) : null}
    </Screen>
  );
}

function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  const styles = useStyles();
  return (
    <Pressable onPress={onPress} style={[styles.chip, on && styles.chipOn]} accessibilityRole="radio" accessibilityState={{ checked: on }}>
      <Typography variant="label" weight={on ? "heavy" : "semibold"} tone={on ? "onPrimary" : "default"}>{label}</Typography>
    </Pressable>
  );
}

function Total({ label, value }: { label: string; value: string }) {
  const styles = useStyles();
  return (
    <View style={styles.total}>
      <Typography variant="caption" tone="muted">{label}</Typography>
      <Typography variant="heading" weight="black" numberOfLines={1} adjustsFontSizeToFit>{value}</Typography>
    </View>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    chips: { flexDirection: "row", flexWrap: "wrap", gap: t.space.sm, paddingHorizontal: t.space.md, paddingTop: t.space.md },
    inline: { flexDirection: "row", gap: t.space.xs },
    chip: { paddingHorizontal: 14, minHeight: t.touch, justifyContent: "center", borderRadius: t.radius.pill, borderWidth: 1, borderColor: c.line, backgroundColor: c.card },
    chipOn: { backgroundColor: c.primary, borderColor: c.primary },
    loading: { marginTop: t.space.xxl },
    list: { padding: t.space.md, paddingBottom: 100, gap: t.space.sm },
    totals: { flexDirection: "row", gap: t.space.md, marginTop: t.space.xs },
    total: { flex: 1, gap: 2 },
    cardHead: { flexDirection: "row", alignItems: "center", gap: t.space.sm, marginBottom: t.space.xs },
    line: { flexDirection: "row", alignItems: "center", gap: t.space.sm, minHeight: 40 },
    rule: { borderTopWidth: 1, borderTopColor: c.lineSoft },
    amount: { minWidth: 72, textAlign: "right" },
    section: { marginTop: t.space.sm },
    row: { flexDirection: "row", alignItems: "center", gap: t.space.sm },
    rowBody: { flex: 1, gap: 2 },
    end: { alignItems: "flex-end" },
    empty: { padding: t.space.xl },
    flex: { flex: 1 },
  }),
);
