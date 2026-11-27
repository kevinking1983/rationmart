import type { AiReportFeature } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";

import { ProductRow } from "@/components/catalog/ProductRow";
import { Button, Typography } from "@/components/ui";
import { colors, radius, spacing } from "@/constants/theme";
import { catalogApi } from "@/lib/api/catalog";

import { ReportAi } from "./ReportAi";

/** The AI chip every AI suggestion carries. */
export function AiChip() {
  return <Typography variant="caption" weight="bold" style={styles.chip} accessibilityLabel="AI">AI</Typography>;
}

/**
 * Products the AI search or a product photo found: real products at the location, loaded fresh
 * (price and stock), in the AI's order. Adding one uses the normal Add button; that counts as
 * using the suggestion. "Not what I wanted" rejects it. Tapping a search word searches it normally (edit).
 */
export function AiResults({ storeId, note, ids, searches, onSearch, onAdded, onReject, report }: {
  storeId: string;
  /** Report on this answer (0112): which AI feature answered, what was asked, the suggestion. */
  report?: { feature: AiReportFeature; asked: string | null; recommendationId: string | null };
  note: string;
  ids: string[];
  searches?: string[];
  onSearch?: (term: string) => void;
  onAdded: () => void;
  onReject: () => void;
}) {
  const products = useQuery({
    queryKey: ["ai-results", storeId, ids.join(",")],
    queryFn: async () => {
      const list = await catalogApi.byIds(storeId, ids);
      const order = new Map(ids.map((id, i) => [id, i]));
      return list.filter((p) => p.orderable).sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
    },
    enabled: ids.length > 0,
  });
  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <AiChip />
        <Typography variant="caption" style={{ flex: 1 }} accessibilityLiveRegion="polite">{note}</Typography>
      </View>
      <Typography variant="caption" tone="muted">Suggested by AI from this store&apos;s products and prices. Add what you want; nothing is added for you.</Typography>
      {searches?.length ? (
        <View style={styles.chips}>
          {searches.map((s) => (
            <Pressable key={s} onPress={() => onSearch?.(s)} style={styles.term} accessibilityRole="button" accessibilityLabel={`Search for ${s}`} accessibilityHint="Edit: search for this word instead">
              <Typography variant="caption">{s}</Typography>
            </Pressable>
          ))}
        </View>
      ) : null}
      {products.isLoading ? <ActivityIndicator color={colors.primary} /> : null}
      {!products.isLoading && !(products.data ?? []).length ? <Typography variant="caption" tone="muted">Nothing like that at this store right now.</Typography> : null}
      {(products.data ?? []).map((p) => <ProductRow key={p.id} product={p} onAdd={onAdded} />)}
      <Button title="Not what I wanted" variant="ghost" size="sm" onPress={onReject} accessibilityHint="Reject the AI's suggestions" />
      {report ? (
        <ReportAi feature={report.feature} asked={report.asked} recommendationId={report.recommendationId}
          answer={() => [note, ...(searches?.length ? [`Searched for: ${searches.join(", ")}`] : []), ...(products.data ?? []).map((p) => `${p.name} · ${p.unit_label}`)].join("\n")} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  chip: { backgroundColor: colors.accent, color: colors.text, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4, overflow: "hidden" },
  card: { gap: spacing.sm, padding: spacing.md, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.accent, backgroundColor: colors.accentTint },
  head: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs },
  term: { paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, minHeight: 32, justifyContent: "center", borderRadius: radius.pill, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
});
