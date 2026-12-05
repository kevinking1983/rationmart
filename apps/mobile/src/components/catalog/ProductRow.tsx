import { hasSizes } from "@ration/api";
import { formatInr } from "@ration/shared";
import { router } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";

import type { Product } from "@/lib/api/catalog";
import { makeStyles } from "@/lib/theme";

import { AddButton } from "./AddButton";
import { ProductCard, discountPercent, isOutOfStock, useCardDelivery } from "./ProductCard";
import { ProductImage } from "./ProductImage";
import { SizesAddButton } from "./Sizes";
import { Stars } from "./Stars";
import { word } from "@ration/shared/src/words";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12, paddingHorizontal: 16, backgroundColor: c.card },
    body: { flex: 1, gap: 2 },
    name: { fontSize: t.fs(13), lineHeight: t.fs(18), fontWeight: "600", color: c.ink },
    local: { fontSize: t.fs(11), fontWeight: "700", color: c.primaryInk },
    size: { fontSize: t.fs(11), fontWeight: "600", color: c.muted },
    priceRow: { flexDirection: "row", alignItems: "baseline", gap: 6, flexWrap: "wrap", marginTop: 2 },
    price: { fontSize: t.fs(14), fontWeight: "800", color: c.ink },
    mrp: { fontSize: t.fs(11), color: c.muted, textDecorationLine: "line-through" },
    saving: { fontSize: t.fs(11), fontWeight: "700", color: c.mintInk },
    meta: { fontSize: t.fs(10), color: c.muted },
  }),
);

/** A product as a list row (search results, category listings): photo, name, size, price and saving, ADD on the right. */
export function ProductRow({ product, localName, onAdd }: { product: Product; localName?: string; onAdd?: () => void }) {
  const s = useStyles();
  const off = discountPercent(product);
  const sized = hasSizes(product);
  const out = isOutOfStock(product);
  const delivery = useCardDelivery(product);
  return (
    <Pressable
      onPress={() => router.push({ pathname: "/product/[slug]", params: { slug: product.slug } })}
      style={({ pressed }) => [s.row, pressed && { opacity: 0.85 }]}
      accessibilityRole="button"
      accessibilityLabel={`${product.name}${localName ? `, ${localName}` : ""}, ${product.unit_label}, ${formatInr(product.price)}${out ? word("common.outOfStock") : ""}`}
      accessibilityHint={word("common.opensTheProduct")}
    >
      <ProductImage uri={product.images[0]} size={72} outOfStock={out} />
      <View style={s.body}>
        <Text style={s.name} numberOfLines={2}>{product.name}</Text>
        {localName ? <Text style={s.local} numberOfLines={1}>{localName}</Text> : null}
        <Text style={s.size}>{product.unit_label}{sized ? word("catalog.sizes", { length: product.sizes!.length }) : ""}</Text>
        <Stars product={product} />
        <View style={s.priceRow}>
          <Text style={s.price}>{sized ? word("catalog.from2", { value: formatInr(product.from_price ?? product.price) }) : formatInr(product.price)}</Text>
          {off > 0 && !sized ? <Text style={s.mrp}>{formatInr(product.mrp)}</Text> : null}
          {off > 0 && !sized ? <Text style={s.saving}>{off}{word("catalog.offOnMrp")}</Text> : null}
        </View>
        {delivery ? <Text style={s.meta}>{delivery}</Text> : null}
      </View>
      {sized ? <SizesAddButton product={product} onAdd={onAdd} /> : <AddButton product={product} onAdd={onAdd} />}
    </Pressable>
  );
}

export { ProductCard };
