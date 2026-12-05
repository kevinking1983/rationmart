import { formatInr } from "@ration/shared";
import { router } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { ProductImage } from "@/components/catalog/ProductImage";
import { Button } from "@/components/ui";
import type { Product } from "@/lib/api/catalog";
import { tapFeedback } from "@/lib/haptics";
import { makeStyles } from "@/lib/theme";

import { addQuantities } from "./cart";
import { word } from "@ration/shared/src/words";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    box: { marginHorizontal: 16, borderRadius: t.radius.tile, backgroundColor: c.cream, padding: 14, gap: 12 },
    eyebrow: { color: c.goldInk, fontSize: t.fs(11), fontWeight: "800", letterSpacing: 0.6 },
    row: { flexDirection: "row", alignItems: "center", gap: 6 },
    tile: { flex: 1, alignItems: "center", gap: 4 },
    photo: { width: "100%", aspectRatio: 1, borderRadius: t.radius.card, backgroundColor: c.card, overflow: "hidden" },
    name: { fontSize: t.fs(11), lineHeight: t.fs(14), fontWeight: "600", color: c.ink, textAlign: "center" },
    plus: { color: c.goldInk, fontSize: t.fs(18), fontWeight: "800" },
    foot: { flexDirection: "row", alignItems: "center", gap: 10, flexWrap: "wrap" },
    why: { flex: 1, minWidth: 120, fontSize: t.fs(12), color: c.muted },
  }),
);

/**
 * "Goes well with" (mockup screen 4): this product and the two things bought with it most often at
 * this store (people_also_bought, a fixed rule over real orders), with one "Add all" at today's
 * prices. Hidden unless two partners are in stock.
 */
export function GoesWellWith({ size, partners, storeId }: { size: Product; partners: Product[]; storeId: string }) {
  const s = useStyles();
  const [added, setAdded] = useState(false);
  const two = partners.filter((p) => p.orderable !== false && p.available > 0).slice(0, 2);
  if (two.length < 2 || size.orderable === false || size.available <= 0) return null;
  const items = [size, ...two];
  const total = items.reduce((n, p) => n + p.price, 0);
  const addAll = () => {
    addQuantities(items.map((product) => ({ product, quantity: 1 })), storeId);
    tapFeedback();
    setAdded(true);
  };
  return (
    <View style={s.box}>
      <Text style={s.eyebrow}>{word("product.goesWellWith")}</Text>
      <View style={s.row}>
        {items.map((p, i) => (
          <View key={p.id} style={[s.row, { flex: 1 }]}>
            {i > 0 ? <Text style={s.plus} importantForAccessibility="no">+</Text> : null}
            <Pressable style={s.tile} disabled={i === 0} onPress={() => router.push({ pathname: "/product/[slug]", params: { slug: p.slug } })}
              accessibilityRole={i === 0 ? undefined : "button"} accessibilityLabel={i === 0 ? word("product.thisOne2", { unit_label: p.unit_label }) : `${p.name}, ${p.unit_label}, ${formatInr(p.price)}`}>
              <View style={s.photo}><ProductImage uri={p.images[0]} fill /></View>
              <Text style={s.name} numberOfLines={2}>{i === 0 ? word("product.thisOne") : p.name}</Text>
            </Pressable>
          </View>
        ))}
      </View>
      <View style={s.foot}>
        <Text style={s.why}>{word("product.oftenBoughtTogetherHere")}</Text>
        <Button title={added ? word("product.addedToCart") : word("product.addAll3", { total: formatInr(total) })} size="sm" disabled={added} onPress={addAll}
          accessibilityHint={word("product.addsOneOfEach")} />
      </View>
    </View>
  );
}
