import type { Product } from "@ration/api";
import { ratingText } from "@ration/api";
import { StyleSheet, View } from "react-native";

import { Typography } from "@/components/ui";
import { colors } from "@/constants/theme";
import { useShownRating } from "@/lib/api/browse";

/** "★ 4.3 (12)": customers' stars, only once the product has enough ratings for its price. */
export function Stars({ product, size = "caption" }: { product: Pick<Product, "price" | "rating_avg" | "rating_count">; size?: "caption" | "label" }) {
  const r = useShownRating(product);
  if (!r) return null;
  return (
    <View style={styles.row} accessible accessibilityLabel={`Rated ${ratingText(r.avg)} out of 5 by ${r.count} customers`}>
      <Typography variant={size} style={{ color: colors.rating }}>★</Typography>
      <Typography variant={size} weight="semibold">{ratingText(r.avg)}</Typography>
      <Typography variant={size} tone="muted">({r.count})</Typography>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 3 },
});
