import Ionicons from "@expo/vector-icons/Ionicons";
import { router } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";

import { Typography } from "@/components/ui";
import { colors, radius } from "@/constants/theme";
import type { Product } from "@/lib/api/catalog";
import { selectQuantity, useCart } from "@/stores/cart";
import { useCatalogSource } from "@/stores/location";
import { selectionFeedback } from "@/lib/haptics";

interface Props {
  product: Product;
  compact?: boolean;
  /** Called when the customer adds it (e.g. to record that they used an AI search result). */
  onAdd?: () => void;
}

/** "ADD" that turns into a − qty + stepper once the product is in the cart. */
export function AddButton({ product, compact, onAdd }: Props) {
  const quantity = useCart(selectQuantity(product.id));
  const add = useCart((s) => s.add);
  const increment = useCart((s) => s.increment);
  const decrement = useCart((s) => s.decrement);
  // The store, or before a location is set the default list (0098): adding works without a location.
  const storeId = useCatalogSource();

  const tap = (fn: () => void) => () => {
    selectionFeedback();
    fn();
  };

  const height = compact ? 34 : 38;

  if (product.orderable === false) {
    return (
      <View style={[styles.base, styles.soon, { minHeight: height }]} accessible accessibilityLabel={`${product.name}, coming soon`} accessibilityState={{ disabled: true }}>
        <Typography variant="caption" weight="semibold" style={{ color: colors.goldText }}>Coming soon</Typography>
      </View>
    );
  }

  if (product.available <= 0) {
    return (
      <View style={[styles.base, styles.disabled, { minHeight: height }]} accessible accessibilityLabel={`${product.name}, out of stock`} accessibilityState={{ disabled: true }}>
        <Typography variant="caption" weight="medium">Out of stock</Typography>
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
        hitSlop={6}
        style={({ pressed }) => [styles.base, styles.add, { minHeight: height, opacity: pressed ? 0.85 : 1 }]}
      >
        <Typography variant="label" weight="bold" style={{ color: colors.primary }}>ADD</Typography>
      </Pressable>
    );
  }

  const atMax = quantity >= product.available;
  return (
    <View style={[styles.base, styles.stepper, { minHeight: height }]}>
      <Pressable onPress={tap(() => decrement(product.id))} hitSlop={8} style={styles.step} accessibilityRole="button" accessibilityLabel={`Remove one ${product.name}`}>
        <Ionicons name="remove" size={16} color={colors.textOnPrimary} />
      </Pressable>
      <Typography variant="label" weight="bold" tone="onPrimary" accessibilityLabel={`${quantity} in cart`} accessibilityLiveRegion="polite">{quantity}</Typography>
      <Pressable
        onPress={tap(() => increment(product.id))}
        hitSlop={8}
        style={styles.step}
        disabled={atMax}
        accessibilityRole="button"
        accessibilityLabel={`Add one more ${product.name}`}
        accessibilityState={{ disabled: atMax }}
      >
        <Ionicons name="add" size={16} color={atMax ? colors.primaryLight : colors.textOnPrimary} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  base: { minWidth: 74, borderRadius: radius.sm, alignItems: "center", justifyContent: "center" },
  add: { backgroundColor: colors.surface, borderWidth: 1.5, borderColor: colors.primary },
  stepper: { backgroundColor: colors.primary, flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 2 },
  step: { width: 30, alignSelf: "stretch", alignItems: "center", justifyContent: "center" },
  disabled: { backgroundColor: colors.surfaceMuted, borderWidth: 1, borderColor: colors.border },
  soon: { backgroundColor: colors.accentTint, borderWidth: 1, borderColor: colors.accent },
});
