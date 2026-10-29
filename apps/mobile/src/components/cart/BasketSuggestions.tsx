import { useQuery } from "@tanstack/react-query";
import { StyleSheet, View } from "react-native";

import { AddButton } from "@/components/catalog/AddButton";
import { ProductImage } from "@/components/catalog/ProductImage";
import { Typography } from "@/components/ui";
import { colors, radius, spacing } from "@/constants/theme";
import { catalogApi } from "@/lib/api/catalog";
import { uspApi } from "@/lib/api/usp";
import { formatInr } from "@ration/shared";

/**
 * Complete your basket: the customer's usual items that are due and items often bought with what is
 * in the cart. Fixed rules, each shown with its reason; nothing is added unless the customer taps Add.
 */
export function BasketSuggestions({ storeId, cartIds }: { storeId: string; cartIds: string[] }) {
  const key = [...cartIds].sort().join(",");
  const list = useQuery({
    queryKey: ["basket-suggestions", storeId, key],
    queryFn: async () => {
      const suggestions = await uspApi.basket(storeId, cartIds, 6);
      const products = await catalogApi.byIds(storeId, suggestions.map((s) => s.product_id));
      return suggestions.map((s) => ({ ...s, product: products.find((p) => p.id === s.product_id) })).filter((s) => s.product && s.product.available > 0);
    },
    staleTime: 60_000,
  });
  if (!list.data?.length) return null;
  return (
    <View style={styles.card} accessibilityLabel="Complete your basket">
      <Typography variant="heading">Complete your basket</Typography>
      {list.data.map((s) => (
        <View key={s.product_id} style={styles.row}>
          <ProductImage uri={s.product!.images[0]} size={44} />
          <View style={{ flex: 1 }}>
            <Typography variant="label" numberOfLines={1}>{s.product!.name} <Typography variant="caption" tone="muted">· {s.product!.unit_label}</Typography></Typography>
            <Typography variant="caption" tone="muted" numberOfLines={2}>{s.reason}</Typography>
          </View>
          <Typography variant="label" weight="semibold">{formatInr(s.product!.price)}</Typography>
          <AddButton product={s.product!} compact />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.md, gap: spacing.sm, marginTop: spacing.md },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 48 },
});
