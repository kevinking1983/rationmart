import { useQuery } from "@tanstack/react-query";
import { ScrollView, StyleSheet, View } from "react-native";

import { EmptyHidden, Typography } from "@/components/ui";
import { catalogApi } from "@/lib/api/catalog";
import { useLocalNames } from "@/lib/api/usp";

import { ProductCard } from "./ProductCard";

/** "Similar items": the same shelf and size at this store. Hidden with fewer than two (never one lonely card). */
export function SimilarItems({ storeId, productId }: { storeId: string; productId: string }) {
  const similar = useQuery({ queryKey: ["similar", storeId, productId], queryFn: () => catalogApi.similar(storeId, productId), staleTime: 5 * 60_000 });
  const list = similar.data ?? [];
  const names = useLocalNames(list.map((p) => p.id));
  return (
    <EmptyHidden items={list} min={2}>
      <View style={styles.section}>
        <Typography variant="section" accessibilityRole="header">Similar items</Typography>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
          {list.map((p) => <ProductCard key={p.id} product={p} localName={names[p.id]} />)}
        </ScrollView>
      </View>
    </EmptyHidden>
  );
}

const styles = StyleSheet.create({
  section: { marginTop: 24, gap: 10 },
  row: { gap: 10, paddingRight: 16 },
});
