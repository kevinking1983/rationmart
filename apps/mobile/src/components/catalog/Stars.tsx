import type { Product } from "@ration/api";
import { ratingText } from "@ration/api";
import { StyleSheet, View } from "react-native";

import { Typography } from "@/components/ui";
import { useTheme } from "@/lib/theme";
import { useShownRating } from "@/lib/api/browse";
import { word } from "@ration/shared/src/words";

/** "★ 4.3 (12)": customers' stars, only once the product has enough ratings for its price. */
export function Stars({ product, size = "small" }: { product: Pick<Product, "price" | "rating_avg" | "rating_count">; size?: "small" | "caption" | "label" }) {
  const { colors: c } = useTheme();
  const r = useShownRating(product);
  if (!r) return null;
  return (
    <View style={styles.row} accessible accessibilityLabel={word("catalog.ratedOutOf5", { avg: ratingText(r.avg), count: r.count })}>
      <Typography variant={size} style={{ color: c.gold }}>★</Typography>
      <Typography variant={size} weight="semibold">{ratingText(r.avg)}</Typography>
      <Typography variant={size} tone="muted">({r.count})</Typography>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 3 },
});
