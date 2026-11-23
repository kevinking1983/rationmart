import type { HistoryTotal } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";

import { LoadError } from "@/components/LoadError";
import { Screen, Typography } from "@/components/ui";
import { colors, radius, spacing } from "@/constants/theme";
import { riderAppApi } from "@/lib/api";
import { usePullRefresh } from "@/lib/pull";
import { queryKeys } from "@/lib/query";
import { formatInr } from "@ration/shared";

/** YYYY-MM-DD in India time, n days before today. */
const istDay = (daysAgo = 0) => new Date(Date.now() - daysAgo * 86_400_000).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const fmtDay = (d: string) => new Date(`${d}T00:00:00+05:30`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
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
  const [range, setRange] = useState<(typeof RANGES)[number]["key"]>("7");
  const [by, setBy] = useState<"day" | "week">("day");
  const r = RANGES.find((x) => x.key === range) ?? RANGES[1];
  const from = istDay(r.days);
  const to = istDay(0);
  const history = useQuery({ queryKey: queryKeys.history(from, to), queryFn: () => riderAppApi.rider.history(from, to) });
  const pull = usePullRefresh(history.refetch);
  const h = history.data;
  const groups: (HistoryTotal & { label: string })[] = h
    ? by === "day"
      ? h.days.map((d) => ({ ...d, label: fmtDay(d.day) }))
      : h.weeks.map((w) => ({ ...w, label: `Week of ${fmtDay(w.week)}` }))
    : [];
  return (
    <Screen padded={false}>
      <Typography variant="title" style={styles.title} accessibilityRole="header">History</Typography>
      <View style={styles.chips}>
        {RANGES.map((x) => (
          <Chip key={x.key} label={x.label} on={range === x.key} onPress={() => setRange(x.key)} />
        ))}
      </View>
      {history.isLoading ? (
        <ActivityIndicator color={colors.primary} style={{ marginTop: spacing.xxl }} accessibilityLabel="Loading" />
      ) : history.isError && !h ? (
        <LoadError what="your deliveries" onRetry={pull.onRefresh} />
      ) : h ? (
        <ScrollView contentContainerStyle={styles.list} refreshControl={<RefreshControl refreshing={pull.pulling} onRefresh={pull.onRefresh} tintColor={colors.primary} />}>
          <View style={styles.card} accessible accessibilityLabel={`${h.totals.deliveries} deliveries, ${h.totals.km} kilometres, pay ${formatInr(h.totals.pay)}`}>
            <Typography variant="caption" tone="muted">{range === "today" ? "Today" : `${fmtDay(h.from)} to ${fmtDay(h.to)}`}</Typography>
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
          </View>
          {range !== "today" ? (
            <View style={[styles.chips, { paddingHorizontal: 0 }]}>
              <Chip label="Per day" on={by === "day"} onPress={() => setBy("day")} />
              <Chip label="Per week" on={by === "week"} onPress={() => setBy("week")} />
            </View>
          ) : null}
          {range !== "today" && groups.length ? (
            <View style={styles.card}>
              {groups.map((g) => (
                <View key={g.label} style={styles.line}>
                  <Typography variant="label" style={{ flex: 1 }}>{g.label}</Typography>
                  <Typography variant="caption" tone="muted">{g.deliveries} · {Number(g.km).toFixed(1)} km</Typography>
                  <Typography variant="label" weight="semibold" style={{ minWidth: 72, textAlign: "right" }}>{formatInr(g.pay)}</Typography>
                </View>
              ))}
            </View>
          ) : null}
          <Typography variant="heading" style={{ marginTop: spacing.md }} accessibilityRole="header">Deliveries</Typography>
          {h.rows.length ? (
            h.rows.map((row) => (
              <View key={row.order_id} style={styles.row} accessible accessibilityLabel={`Order ${row.order_number}, ${row.store}, ${row.outcome === "failed" ? "not delivered" : "delivered"} ${fmtDay(row.day)} ${fmtTime(row.at)}, ${row.km} kilometres, pay ${formatInr(row.pay)}`}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Typography variant="label" weight="semibold">#{row.order_number} · {row.store}</Typography>
                  <Typography variant="caption" tone={row.outcome === "failed" ? "danger" : "muted"}>
                    {row.outcome === "failed" ? "Not delivered at the door" : "Delivered"} {fmtDay(row.day)}, {fmtTime(row.at)} · {row.items} {row.items === 1 ? "item" : "items"} · {Number(row.km).toFixed(1)} km
                  </Typography>
                </View>
                <View style={{ alignItems: "flex-end" }}>
                  <Typography variant="label" weight="semibold">{formatInr(row.pay)}</Typography>
                  {row.tip > 0 ? <Typography variant="caption" tone="success">+ tip {formatInr(row.tip)}</Typography> : null}
                </View>
              </View>
            ))
          ) : (
            <Typography tone="muted" center style={{ marginTop: spacing.lg }}>No deliveries in this period.</Typography>
          )}
        </ScrollView>
      ) : null}
    </Screen>
  );
}

function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={[styles.chip, on && styles.chipOn]} accessibilityRole="button" accessibilityState={{ selected: on }}>
      <Typography variant="label" weight={on ? "semibold" : undefined} style={{ color: on ? colors.textOnPrimary : colors.text }}>{label}</Typography>
    </Pressable>
  );
}

function Total({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flex: 1, gap: 2 }}>
      <Typography variant="caption" tone="muted">{label}</Typography>
      <Typography variant="heading" numberOfLines={1} adjustsFontSizeToFit>{value}</Typography>
    </View>
  );
}

const styles = StyleSheet.create({
  title: { paddingHorizontal: spacing.lg, paddingTop: spacing.md },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  chip: { paddingHorizontal: spacing.md, paddingVertical: spacing.xs, minHeight: 36, justifyContent: "center", borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  chipOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  list: { padding: spacing.lg, paddingTop: 0, paddingBottom: 100, gap: spacing.sm },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.md, gap: spacing.sm },
  totals: { flexDirection: "row", gap: spacing.md },
  line: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.sm, backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.md },
});
