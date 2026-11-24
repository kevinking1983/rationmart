import { useQuery } from "@tanstack/react-query";
import { ScrollView, StyleSheet, View } from "react-native";

import { Typography } from "@/components/ui";
import { spacing } from "@/constants/theme";
import { catalogApi } from "@/lib/api/catalog";
import { useLocalNames } from "@/lib/api/usp";

import { ProductCard } from "./ProductCard";

/** "Similar items": the same shelf and size at this store (AI suggestions come later). Hidden when there are none. */
export function SimilarItems({ storeId, productId }: { storeId: string; productId: string }) {
  const similar = useQuery({ queryKey: ["similar", storeId, productId], queryFn: () => catalogApi.similar(storeId, productId), staleTime: 5 * 60_000 });
  const list = similar.data ?? [];
  const names = useLocalNames(list.map((p) => p.id));
  if (!list.length) return null;
  return (
    <View style={styles.section}>
      <Typography variant="heading" accessibilityRole="header">Similar items</Typography>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
        {list.map((p) => <ProductCard key={p.id} product={p} localName={names[p.id]} />)}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { marginTop: spacing.xl, gap: spacing.sm },
  row: { gap: spacing.sm, paddingRight: spacing.lg },
});
