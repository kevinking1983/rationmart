import { router } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";

import { Typography } from "@/components/ui";
import { colors, spacing } from "@/constants/theme";
import type { Product } from "@/lib/api/catalog";
import { formatInr } from "@ration/shared";

import { hasSizes } from "@ration/api";

import { AddButton } from "./AddButton";
import { ProductCard, discountPercent, isOutOfStock } from "./ProductCard";
import { ProductImage } from "./ProductImage";
import { SizesAddButton } from "./Sizes";
import { Stars } from "./Stars";

/** Horizontal list row used in search results and category listings. */
export function ProductRow({ product, localName, onAdd }: { product: Product; localName?: string; onAdd?: () => void }) {
  const off = discountPercent(product);
  const sized = hasSizes(product);
  return (
    <Pressable
      onPress={() => router.push({ pathname: "/product/[slug]", params: { slug: product.slug } })}
      style={({ pressed }) => [styles.row, pressed && { opacity: 0.85 }]}
      accessibilityRole="button"
      accessibilityLabel={`${product.name}${localName ? `, ${localName}` : ""}, ${product.unit_label}, ${formatInr(product.price)}${isOutOfStock(product) ? ", out of stock" : ""}`}
      accessibilityHint="Opens the product"
    >
      <ProductImage uri={product.images[0]} size={72} outOfStock={isOutOfStock(product)} />
      <View style={styles.body}>
        <Typography variant="label" numberOfLines={2}>{product.name}</Typography>
        {localName ? <Typography variant="caption" weight="semibold" numberOfLines={1} style={{ color: colors.primary }}>{localName}</Typography> : null}
        <Typography variant="caption" tone="muted">{product.unit_label}{sized ? ` · ${product.sizes!.length} sizes` : ""}</Typography>
        <Stars product={product} />
        <View style={styles.price}>
          <Typography variant="label" weight="bold">{sized ? `from ${formatInr(product.from_price ?? product.price)}` : formatInr(product.price)}</Typography>
          {off > 0 && !sized ? <Typography variant="caption" tone="muted" style={styles.mrp}>{formatInr(product.mrp)}</Typography> : null}
          {off > 0 && !sized ? <Typography variant="caption" weight="bold" tone="success">{off}% OFF</Typography> : null}
        </View>
      </View>
      {sized ? <SizesAddButton product={product} onAdd={onAdd} /> : <AddButton product={product} onAdd={onAdd} />}
    </Pressable>
  );
}

export { ProductCard };

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: spacing.md, paddingHorizontal: spacing.lg, backgroundColor: colors.surface },
  body: { flex: 1, gap: 2 },
  price: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginTop: 2 },
  mrp: { textDecorationLine: "line-through" },
});
