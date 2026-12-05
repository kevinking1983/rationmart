import Ionicons from "@expo/vector-icons/Ionicons";
import { unitPriceText, type ProductDetails } from "@ration/api";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { useCardDelivery } from "@/components/catalog/ProductCard";
import { Stars } from "@/components/catalog/Stars";
import { Tag, Typography } from "@/components/ui";
import type { Product } from "@/lib/api/catalog";
import { makeStyles, useTheme } from "@/lib/theme";
import { word } from "@ration/shared/src/words";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    glance: { gap: 8, paddingHorizontal: 16 },
    chip: { minWidth: t.fs(92), borderRadius: t.radius.card, borderWidth: 1, borderColor: c.line, backgroundColor: c.card, paddingHorizontal: 10, paddingVertical: 8 },
    chipLabel: { fontSize: t.fs(10), color: c.muted, fontWeight: "600" },
    chipValue: { fontSize: t.fs(14), color: c.ink, fontWeight: "800" },
    chipSub: { fontSize: t.fs(10), color: c.muted },
    all: { borderRadius: t.radius.card, backgroundColor: c.primary, paddingHorizontal: 14, justifyContent: "center", minHeight: t.touch },
    allText: { color: c.onPrimary, fontSize: t.fs(13), fontWeight: "800" },
    body: { paddingHorizontal: 16, gap: 6 },
    meta: { flexDirection: "row", alignItems: "center", gap: 10, flexWrap: "wrap" },
    tags: { flexDirection: "row", gap: 6, flexWrap: "wrap" },
  }),
);

/** "5 kg", "6 months" from "6 months from packing", for a glance chip's big line. */
const firstWords = (text: string) => {
  const m = /^(.*?)\s+(from .*)$/i.exec(text.trim());
  return m ? { value: m[1], sub: m[2] } : { value: text.trim(), sub: null };
};

/**
 * The top of the product page under the photos (mockup screen 4): at-a-glance chips with "All
 * details", delivery time, stock and stars, the name, and chips from the product's own data. Only
 * what the data has: no chip is made up (energy and protein come once the catalogue carries them).
 */
export function ProductHead({ product, size, details, category, onAllDetails }: {
  product: Product;
  /** The size chosen (the product itself when it has none). */
  size: Product;
  details: ProductDetails | null | undefined;
  category: string | null;
  onAllDetails: () => void;
}) {
  const s = useStyles();
  const { colors: c } = useTheme();
  const delivery = useCardDelivery(size);
  const per = unitPriceText(size.price, size.unit_label);
  const chips: { label: string; value: string; sub: string | null }[] = [];
  if (details?.net_quantity) chips.push({ label: word("product.netQuantity"), value: details.net_quantity, sub: null });
  else chips.push({ label: word("product.size"), value: size.unit_label, sub: null });
  if (per) {
    const [money, unit] = per.split(" per ");
    chips.push({ label: word("product.price"), value: money, sub: word("product.per", { unit }) });
  }
  if (details?.best_before) {
    const b = firstWords(details.best_before);
    chips.push({ label: word("product.bestBefore"), value: b.value, sub: b.sub });
  }
  const loose = product.group?.kind === "loose" || details?.kind === "loose";
  return (
    <View style={{ gap: 12 }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.glance}>
        {chips.map((ch) => (
          <View key={ch.label} style={s.chip} accessible accessibilityLabel={`${ch.label}: ${ch.value}${ch.sub ? ` ${ch.sub}` : ""}`}>
            <Text style={s.chipLabel}>{ch.label}</Text>
            <Text style={s.chipValue} numberOfLines={1}>{ch.value}</Text>
            {ch.sub ? <Text style={s.chipSub} numberOfLines={1}>{ch.sub}</Text> : null}
          </View>
        ))}
        <Pressable onPress={onAllDetails} style={({ pressed }) => [s.all, pressed && { opacity: 0.85 }]} accessibilityRole="button" accessibilityLabel={word("product.allDetails")} accessibilityHint={word("product.opensTheProductS")}>
          <Text style={s.allText}>{word("product.allDetails2")}</Text>
        </Pressable>
      </ScrollView>
      <View style={s.body}>
        <View style={s.meta}>
          {delivery ? (
            <View style={[s.meta, { gap: 4 }]}>
              <Ionicons name="time-outline" size={14} color={c.muted} />
              <Typography variant="caption" tone="muted">{delivery}</Typography>
            </View>
          ) : null}
          <Stars product={product} size="caption" />
        </View>
        <Typography variant="title" weight="heavy" accessibilityRole="header">{product.name}</Typography>
        {product.brand_name ? <Typography variant="caption" tone="muted">{product.brand_name}</Typography> : null}
        <View style={s.tags}>
          {product.is_veg != null ? <Tag label={product.is_veg ? word("common.veg2") : word("common.nonVeg2")} tone="muted" /> : null}
          {loose ? <Tag label={word("common.packedForYourOrder")} tone="mint" /> : null}
          {category ? <Tag label={category} tone="muted" /> : null}
        </View>
      </View>
    </View>
  );
}
