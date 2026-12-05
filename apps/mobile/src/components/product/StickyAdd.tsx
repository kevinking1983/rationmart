import Ionicons from "@expo/vector-icons/Ionicons";
import { formatInr } from "@ration/shared";
import { router } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { discountPercent } from "@/components/catalog/ProductCard";
import type { Product } from "@/lib/api/catalog";
import { selectionFeedback } from "@/lib/haptics";
import { makeStyles, useTheme } from "@/lib/theme";
import { selectQuantity, useCart } from "@/stores/cart";
import { useCatalogSource } from "@/stores/location";
import { word } from "@ration/shared/src/words";

/** The bar's height above the safe area, so the page and the View cart pill can sit above it. */
export const STICKY_ADD_HEIGHT = 76;

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    bar: { position: "absolute", left: 0, right: 0, bottom: 0, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingTop: 10, backgroundColor: c.card, borderTopWidth: 1, borderTopColor: c.line },
    size: { fontSize: t.fs(11), color: c.muted, fontWeight: "600" },
    priceRow: { flexDirection: "row", alignItems: "baseline", gap: 6 },
    price: { fontSize: t.fs(20), fontWeight: "900", color: c.ink },
    mrp: { fontSize: t.fs(11), color: c.muted },
    strike: { textDecorationLine: "line-through" },
    tax: { fontSize: t.fs(10), color: c.muted },
    button: { minWidth: t.fs(150), minHeight: t.fs(50), borderRadius: 14, backgroundColor: c.primary, alignItems: "center", justifyContent: "center", paddingHorizontal: 18 },
    buttonText: { color: c.onPrimary, fontSize: t.fs(16), fontWeight: "800" },
    off: { backgroundColor: c.sunken },
    offText: { color: c.muted, fontSize: t.fs(14), fontWeight: "700" },
    stepper: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 0 },
    step: { width: t.fs(48), alignSelf: "stretch", alignItems: "center", justifyContent: "center" },
  }),
);

/**
 * The product page's sticky bar (mockup screen 4): the size chosen, its price with MRP "inclusive of
 * all taxes" (what the law asks the page to show), and Add to cart, which becomes − N + once added.
 */
export function StickyAdd({ size }: { size: Product }) {
  const s = useStyles();
  const { colors: c } = useTheme();
  const insets = useSafeAreaInsets();
  const storeId = useCatalogSource();
  const quantity = useCart(selectQuantity(size.id));
  const add = useCart((st) => st.add);
  const increment = useCart((st) => st.increment);
  const decrement = useCart((st) => st.decrement);
  const off = discountPercent(size) > 0;
  const soon = size.orderable === false;
  const out = !soon && size.available <= 0;
  const tap = (fn: () => void) => () => { selectionFeedback(); fn(); };
  return (
    <View style={[s.bar, { paddingBottom: Math.max(insets.bottom, 10) }]}>
      <View style={{ flex: 1 }} accessible accessibilityLabel={word("product.inclusiveOfAllTaxes3", { unit_label: size.unit_label, price: formatInr(size.price), value: off ? word("product.mrp", { mrp: formatInr(size.mrp) }) : "" })}>
        <Text style={s.size} numberOfLines={1}>{size.unit_label}</Text>
        <View style={s.priceRow}>
          <Text style={s.price}>{formatInr(size.price)}</Text>
          <Text style={s.mrp}>{word("common.mrp")}<Text style={off ? s.strike : undefined}>{formatInr(size.mrp)}</Text></Text>
        </View>
        <Text style={s.tax}>{word("product.inclusiveOfAllTaxes2")}</Text>
      </View>
      {soon || out ? (
        <View style={[s.button, s.off]} accessible accessibilityState={{ disabled: true }}>
          <Text style={s.offText}>{soon ? word("common.comingSoon") : word("common.outOfStock2")}</Text>
        </View>
      ) : quantity > 0 ? (
        <View style={[s.button, s.stepper]}>
          <Pressable onPress={tap(() => decrement(size.id))} style={s.step} hitSlop={6} accessibilityRole="button" accessibilityLabel={word("common.removeOne", { name: size.name })}>
            <Ionicons name="remove" size={20} color={c.onPrimary} />
          </Pressable>
          <Text style={s.buttonText} accessibilityLabel={word("common.inCart", { quantity })} accessibilityLiveRegion="polite">{quantity}</Text>
          <Pressable onPress={tap(() => increment(size.id))} disabled={quantity >= size.available} style={s.step} hitSlop={6} accessibilityRole="button"
            accessibilityLabel={word("common.addOneMore", { name: size.name })} accessibilityState={{ disabled: quantity >= size.available }}>
            <Ionicons name="add" size={20} color={quantity >= size.available ? c.onPrimaryMuted : c.onPrimary} />
          </Pressable>
        </View>
      ) : (
        <Pressable
          onPress={tap(() => (storeId ? add(size, storeId) : router.push("/location")))}
          style={({ pressed }) => [s.button, pressed && { opacity: 0.9 }]}
          accessibilityRole="button"
          accessibilityLabel={word("product.addToCart", { name: size.name, unit_label: size.unit_label })}
        >
          <Text style={s.buttonText}>{word("common.addToCart")}</Text>
        </Pressable>
      )}
    </View>
  );
}
