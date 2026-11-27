import Ionicons from "@expo/vector-icons/Ionicons";
import { router } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";

import type { Product } from "@/lib/api/catalog";
import { selectionFeedback } from "@/lib/haptics";
import { makeStyles, useTheme } from "@/lib/theme";
import { selectQuantity, useCart } from "@/stores/cart";
import { useCatalogSource } from "@/stores/location";

interface Props {
  product: Product;
  /** The product card's smaller ADD (under the thumb, right of the size). */
  compact?: boolean;
  /** Called when the customer adds it (e.g. to record that they used an AI search result). */
  onAdd?: () => void;
}

/** The look ADD, the stepper and the sizes' ADD share (catalog/Sizes.tsx too). */
export const useAddStyles = makeStyles((c, t) =>
  StyleSheet.create({
    base: { minWidth: t.fs(64), borderRadius: 9, alignItems: "center", justifyContent: "center", paddingHorizontal: 10 },
    regular: { minHeight: t.fs(38), minWidth: t.fs(76) },
    compact: { minHeight: t.fs(30) },
    add: { backgroundColor: c.card, borderWidth: 1.5, borderColor: c.primaryInk },
    addText: { color: c.primaryInk, fontSize: t.fs(12), lineHeight: t.fs(15), fontWeight: "800" },
    sub: { color: c.primaryInk, fontSize: t.fs(8), lineHeight: t.fs(10), fontWeight: "600" },
    filled: { backgroundColor: c.primary, borderWidth: 1.5, borderColor: c.primary },
    filledText: { color: c.onPrimary, fontSize: t.fs(12), fontWeight: "800" },
    stepper: { backgroundColor: c.primary, flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 0 },
    step: { width: t.fs(26), alignSelf: "stretch", alignItems: "center", justifyContent: "center" },
    disabled: { backgroundColor: c.sunken, borderWidth: 1, borderColor: c.line },
    disabledText: { color: c.muted, fontSize: t.fs(11), fontWeight: "600", textAlign: "center" },
    soon: { backgroundColor: c.cream, borderWidth: 1, borderColor: c.gold },
    soonText: { color: c.goldInk, fontSize: t.fs(11), fontWeight: "700", textAlign: "center" },
  }),
);

/** "ADD" that turns into a − qty + stepper once the product is in the cart. */
export function AddButton({ product, compact, onAdd }: Props) {
  const s = useAddStyles();
  const { colors: c } = useTheme();
  const quantity = useCart(selectQuantity(product.id));
  const add = useCart((st) => st.add);
  const increment = useCart((st) => st.increment);
  const decrement = useCart((st) => st.decrement);
  // The store, or before a location is set the default list (0098): adding works without a location.
  const storeId = useCatalogSource();

  const tap = (fn: () => void) => () => {
    selectionFeedback();
    fn();
  };
  const size = compact ? s.compact : s.regular;
  // The card's ADD is small to look at; its touch area is not.
  const slop = compact ? 8 : 6;

  if (product.orderable === false) {
    return (
      <View style={[s.base, size, s.soon]} accessible accessibilityLabel={`${product.name}, coming soon`} accessibilityState={{ disabled: true }}>
        <Text style={s.soonText}>Coming soon</Text>
      </View>
    );
  }

  if (product.available <= 0) {
    return (
      <View style={[s.base, size, s.disabled]} accessible accessibilityLabel={`${product.name}, out of stock`} accessibilityState={{ disabled: true }}>
        <Text style={s.disabledText}>Out of stock</Text>
      </View>
    );
  }

  if (quantity === 0) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Add ${product.name} to cart`}
        // Nothing to add to (B2B without a shop, or a location we do not serve): ask for the location.
        onPress={tap(() => {
          if (!storeId) return router.push("/location");
          add(product, storeId);
          onAdd?.();
        })}
        hitSlop={slop}
        style={({ pressed }) => [s.base, size, s.add, { opacity: pressed ? 0.85 : 1 }]}
      >
        <Text style={s.addText}>ADD</Text>
      </Pressable>
    );
  }

  const atMax = quantity >= product.available;
  return (
    <View style={[s.base, size, s.stepper]}>
      <Pressable onPress={tap(() => decrement(product.id))} hitSlop={slop} style={s.step} accessibilityRole="button" accessibilityLabel={`Remove one ${product.name}`}>
        <Ionicons name="remove" size={15} color={c.onPrimary} />
      </Pressable>
      <Text style={s.filledText} accessibilityLabel={`${quantity} in cart`} accessibilityLiveRegion="polite">{quantity}</Text>
      <Pressable
        onPress={tap(() => increment(product.id))}
        hitSlop={slop}
        style={s.step}
        disabled={atMax}
        accessibilityRole="button"
        accessibilityLabel={`Add one more ${product.name}`}
        accessibilityState={{ disabled: atMax }}
      >
        <Ionicons name="add" size={15} color={atMax ? c.onPrimaryMuted : c.onPrimary} />
      </Pressable>
    </View>
  );
}
