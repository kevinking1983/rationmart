import { router } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { AddButton } from "@/components/catalog/AddButton";
import { ProductImage } from "@/components/catalog/ProductImage";
import type { Product } from "@/lib/api/catalog";
import { makeStyles } from "@/lib/theme";
import { formatInr } from "@ration/shared";
import { word } from "@ration/shared/src/words";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    box: { backgroundColor: c.card, borderWidth: 1, borderColor: c.line, borderRadius: 12, padding: 6, gap: 3 },
    photo: { height: t.fs(64), borderRadius: 8, overflow: "hidden" },
    name: { color: c.ink, fontSize: t.fs(11), lineHeight: t.fs(14), fontWeight: "600", minHeight: t.fs(28) },
    priceRow: { flexDirection: "row", alignItems: "baseline", gap: 4, flexWrap: "wrap" },
    price: { color: c.ink, fontSize: t.fs(12), fontWeight: "800" },
    size: { color: c.muted, fontSize: t.fs(10), fontWeight: "600" },
  }),
);

/**
 * A small product box (the Cart mockup's replacement choices and "Don't forget"): photo, name,
 * price with the size, and ADD (a stepper once added). Tapping the photo or name opens the product.
 */
export function MiniProduct({ product, width }: { product: Product; width?: number }) {
  const s = useStyles();
  return (
    <View style={[s.box, width ? { width } : { flex: 1 }]}>
      <Pressable
        onPress={() => router.push({ pathname: "/product/[slug]", params: { slug: product.slug } })}
        accessibilityRole="button"
        accessibilityLabel={`${product.name}, ${product.unit_label}, ${formatInr(product.price)}`}
        accessibilityHint={word("common.opensTheProduct")}
        style={{ gap: 3 }}
      >
        <View style={s.photo}>
          <ProductImage uri={product.images[0]} fill />
        </View>
        <Text style={s.name} numberOfLines={2}>{product.name}</Text>
        <View style={s.priceRow}>
          <Text style={s.price}>{formatInr(product.price)}</Text>
          <Text style={s.size} numberOfLines={1}>{product.unit_label}</Text>
        </View>
      </Pressable>
      <AddButton product={product} compact />
    </View>
  );
}
