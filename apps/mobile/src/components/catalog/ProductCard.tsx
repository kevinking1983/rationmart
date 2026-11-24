import { router } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";

import { Typography } from "@/components/ui";
import { colors, radius, spacing } from "@/constants/theme";
import type { Product } from "@/lib/api/catalog";
import { formatInr } from "@ration/shared";

import { hasSizes } from "@ration/api";

import { AddButton } from "./AddButton";
import { ProductImage } from "./ProductImage";
import { SizesAddButton } from "./Sizes";
import { Stars } from "./Stars";

interface Props {
  product: Product;
  width?: number;
}

/** In the store's inventory but nothing to sell right now (coming-soon products are shown as such instead). */
export const isOutOfStock = (p: Pick<Product, "available" | "orderable">) => p.orderable !== false && p.available <= 0;

export const discountPercent = (p: Pick<Product, "mrp" | "price">) => (p.mrp > p.price ? Math.round(((p.mrp - p.price) / p.mrp) * 100) : 0);

export function ProductCard({ product, width = 150, localName }: Props & { localName?: string }) {
  const off = discountPercent(product);
  const out = isOutOfStock(product);
  // One card for a product with sizes: the default size, "from" the lowest price, Add opens the picker.
  const sized = hasSizes(product);
  return (
    <Pressable
      onPress={() => router.push({ pathname: "/product/[slug]", params: { slug: product.slug } })}
      style={({ pressed }) => [styles.card, { width }, pressed && { opacity: 0.85 }]}
      accessibilityRole="button"
      accessibilityLabel={`${product.name}${localName ? `, ${localName}` : ""}, ${product.unit_label}, ${sized ? `${product.sizes!.length} sizes from ` : ""}${formatInr(sized ? (product.from_price ?? product.price) : product.price)}${out ? ", out of stock" : ""}`}
      accessibilityHint="Opens the product"
    >
      <View>
        <ProductImage uri={product.images[0]} size={width - spacing.md * 2} style={styles.image} outOfStock={out} />
        {off > 0 && !out ? (
          <View style={styles.badge}>
            <Typography variant="caption" weight="bold" style={{ color: colors.textOnAccent }}>{off}% OFF</Typography>
          </View>
        ) : null}
      </View>
      <Typography variant="label" numberOfLines={2} tone={out ? "muted" : "default"} style={styles.name}>{product.name}</Typography>
      {localName ? <Typography variant="caption" weight="semibold" numberOfLines={1} style={{ color: colors.primary }}>{localName}</Typography> : null}
      <Typography variant="caption" tone="muted">{product.unit_label}{sized ? ` · ${product.sizes!.length} sizes` : ""}</Typography>
      <Stars product={product} />
      <View style={styles.footer}>
        <View>
          <Typography variant="label" weight="bold">{sized ? `from ${formatInr(product.from_price ?? product.price)}` : formatInr(product.price)}</Typography>
          {off > 0 && !sized ? <Typography variant="caption" tone="muted" style={styles.mrp}>{formatInr(product.mrp)}</Typography> : null}
        </View>
        {sized ? <SizesAddButton product={product} compact /> : <AddButton product={product} compact />}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: 2,
  },
  image: { alignSelf: "center", marginBottom: spacing.sm },
  badge: {
    position: "absolute",
    top: 0,
    left: 0,
    backgroundColor: colors.accent,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radius.xs,
  },
  name: { minHeight: 36 },
  footer: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", marginTop: spacing.xs },
  mrp: { textDecorationLine: "line-through" },
});
