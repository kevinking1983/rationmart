import Ionicons from "@expo/vector-icons/Ionicons";
import { router } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Typography } from "@/components/ui";
import { colors, radius, spacing } from "@/constants/theme";
import { selectCount, selectSubtotal, useCart } from "@/stores/cart";
import { formatInr } from "@ration/shared";

/**
 * Space to leave under scrolling content so its last row is not hidden behind the CartBar (and,
 * outside the tabs, the phone's navigation bar). Tab screens already sit above the tab bar.
 */
export function useCartBarSpace({ inTabs = false }: { inTabs?: boolean } = {}) {
  const count = useCart(selectCount);
  const insets = useSafeAreaInsets();
  return (inTabs ? 0 : insets.bottom) + (count > 0 ? 96 : spacing.lg);
}

/** Sticky "View cart" bar shown whenever the cart has items (above the tab bar on tab screens). */
export function CartBar({ bottom = 0, inTabs = false }: { bottom?: number; inTabs?: boolean }) {
  const count = useCart(selectCount);
  const subtotal = useCart(selectSubtotal);
  const insets = useSafeAreaInsets();
  if (count === 0) return null;
  const items = `${count} ${count === 1 ? "item" : "items"}`;
  return (
    <Pressable
      onPress={() => router.push("/cart")}
      style={({ pressed }) => [styles.bar, { bottom: bottom + (inTabs ? spacing.sm : Math.max(insets.bottom, spacing.sm)) }, pressed && { opacity: 0.9 }]}
      accessibilityRole="button"
      accessibilityLabel={`View cart, ${items}, ${formatInr(subtotal)}`}
    >
      <View>
        <Typography variant="label" tone="onPrimary">{items}</Typography>
        <Typography variant="heading" tone="onPrimary">{formatInr(subtotal)}</Typography>
      </View>
      <View style={styles.cta}>
        <Typography variant="label" weight="bold" tone="onPrimary">View cart</Typography>
        <Ionicons name="chevron-forward" size={18} color={colors.textOnPrimary} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: "absolute",
    left: spacing.lg,
    right: spacing.lg,
    backgroundColor: colors.primary,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    shadowColor: colors.primaryDark,
    shadowOpacity: 0.2,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  cta: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
});
