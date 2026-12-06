import type { AddSource, AiReportFeature } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";

import { ProductCard } from "@/components/catalog/ProductCard";
import { AiBadge, Button, Rail, Typography } from "@/components/ui";
import { AddSourceProvider } from "@/lib/addSource";
import { catalogApi } from "@/lib/api/catalog";
import { makeStyles, useTheme } from "@/lib/theme";
import { word } from "@ration/shared/src/words";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    card: { gap: 10, paddingVertical: 14, borderRadius: t.radius.tile, borderWidth: 1, borderColor: c.line, backgroundColor: c.card },
    pad: { paddingHorizontal: 14, gap: 8 },
    head: { flexDirection: "row", alignItems: "center", gap: 8 },
    eyebrow: { flex: 1, color: c.mintInk, fontSize: t.fs(11), fontWeight: "800", letterSpacing: 0.6 },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
    term: { paddingHorizontal: 10, minHeight: t.fs(30), justifyContent: "center", borderRadius: 999, backgroundColor: c.sunken },
    termText: { fontSize: t.fs(12), fontWeight: "600", color: c.ink },
    actions: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14 },
  }),
);

/** The AI chip every AI suggestion carries (kept for screens that still import it). */
export function AiChip() {
  return <AiBadge />;
}

/**
 * Products an AI search or a product photo found (mockup screens 2 and 3): real products at the
 * location, loaded fresh (price and stock), in the AI's order, marked AI with Report. Adding one with
 * its own ADD counts as using the suggestion; "Not what I wanted" rejects it; tapping a search word
 * searches it normally (an edit). Nothing is added for the customer.
 */
export function AiResults({ storeId, note, ids, searches, onSearch, onAdded, onReject, report, title = word("common.aiSearch"), source }: {
  storeId: string;
  /** Report on this answer (0112): which AI feature answered, what was asked, the suggestion. */
  report?: { feature: AiReportFeature; asked: string | null; recommendationId: string | null };
  note: string;
  ids: string[];
  searches?: string[];
  onSearch?: (term: string) => void;
  onAdded: () => void;
  onReject: () => void;
  /** The eyebrow ("AI SEARCH", "FIND BY PHOTO"). */
  title?: string;
  /** search build (0191): where an add here came from, by the product's position (1 = first); none: the screen's own. */
  source?: (position: number) => AddSource | null;
}) {
  const s = useStyles();
  const { colors: c } = useTheme();
  const products = useQuery({
    queryKey: ["ai-results", storeId, ids.join(",")],
    queryFn: async () => {
      const list = await catalogApi.byIds(storeId, ids);
      const order = new Map(ids.map((id, i) => [id, i]));
      return list.filter((p) => p.orderable).sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
    },
    enabled: ids.length > 0,
  });
  const list = products.data ?? [];
  const answer = () => [note, ...(searches?.length ? [`Searched for: ${searches.join(", ")}`] : []), ...list.map((p) => `${p.name} · ${p.unit_label}`)].join("\n");
  return (
    <View style={s.card}>
      <View style={s.pad}>
        <View style={s.head}>
          <Text style={s.eyebrow}>{title}</Text>
          <AiBadge report={report ? { feature: report.feature, asked: report.asked, recommendationId: report.recommendationId, answer } : undefined} />
        </View>
        <Typography variant="label" weight="semibold" accessibilityLiveRegion="polite">{note}</Typography>
        <Typography variant="caption" tone="muted">{word("common.suggestedByAiFrom")}</Typography>
        {searches?.length ? (
          <View style={s.chips}>
            {searches.map((term) => (
              <Pressable key={term} onPress={() => onSearch?.(term)} style={s.term} accessibilityRole="button" accessibilityLabel={word("assistant.searchFor", { term })} accessibilityHint={word("common.editSearchForThis")}>
                <Text style={s.termText}>{term}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
      </View>
      {products.isLoading ? <ActivityIndicator color={c.primaryInk} /> : null}
      {!products.isLoading && !list.length ? <Typography variant="caption" tone="muted" style={{ paddingHorizontal: 14 }}>{word("common.nothingLikeThatAt")}</Typography> : null}
      <Rail items={list} min={1} keyOf={(p) => p.id} renderItem={(p) => (source ? <AddSourceProvider source={source(list.indexOf(p) + 1)}><ProductCard product={p} onAdd={onAdded} /></AddSourceProvider> : <ProductCard product={p} onAdd={onAdded} />)} />
      <View style={s.actions}>
        <Button title={word("common.notWhatIWanted")} variant="ghost" size="sm" onPress={onReject} accessibilityHint={word("assistant.rejectTheAiS")} />
      </View>
    </View>
  );
}
