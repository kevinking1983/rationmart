import Ionicons from "@expo/vector-icons/Ionicons";
import { router } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ProductImage } from "@/components/catalog/ProductImage";
import { spacing } from "@/constants/theme";
import { makeStyles, useTheme } from "@/lib/theme";
import { selectCount, selectSubtotal, useCart, useCartLines } from "@/stores/cart";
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

/**
 * The floating "View cart" pill (the mockup): above the thumb, centred, the latest item's photo,
 * "View cart" and "3 items · ₹458". Shown whenever the cart has items (above the tab bar on tab screens).
 */
export function CartBar({ bottom = 0, inTabs = false }: { bottom?: number; inTabs?: boolean }) {
  const s = useStyles();
  const { colors: c } = useTheme();
  const count = useCart(selectCount);
  const subtotal = useCart(selectSubtotal);
  const lines = useCartLines();
  const insets = useSafeAreaInsets();
  if (count === 0) return null;
  const items = `${count} ${count === 1 ? "item" : "items"}`;
  const last = lines[lines.length - 1];
  return (
    <View style={[s.slot, { bottom: bottom + (inTabs ? spacing.sm : Math.max(insets.bottom, spacing.sm)) }]} pointerEvents="box-none">
      <Pressable
        onPress={() => router.push("/cart")}
        style={({ pressed }) => [s.pill, pressed && { opacity: 0.9 }]}
        accessibilityRole="button"
        accessibilityLabel={`View cart, ${items}, ${formatInr(subtotal)}`}
      >
        <View style={s.photo}>{last ? <ProductImage uri={last.image} size={38} style={{ borderRadius: 19 }} /> : null}</View>
        <View>
          <Text style={s.title}>View cart</Text>
          <Text style={s.sub}>{items} · {formatInr(subtotal)}</Text>
        </View>
        <Ionicons name="chevron-forward" size={16} color={c.onPrimary} />
      </Pressable>
    </View>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    slot: { position: "absolute", left: 0, right: 0, alignItems: "center" },
    pill: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      backgroundColor: c.primary,
      borderRadius: t.radius.pill,
      paddingLeft: 8,
      paddingRight: 18,
      paddingVertical: 8,
      minHeight: t.touch + 8,
      shadowColor: c.shadow,
      shadowOpacity: 0.3,
      shadowRadius: 12,
      shadowOffset: { width: 0, height: 6 },
      elevation: 6,
    },
    photo: { width: 38, height: 38, borderRadius: 19, backgroundColor: c.card, overflow: "hidden" },
    title: { color: c.onPrimary, fontSize: t.fs(15), fontWeight: "800" },
    sub: { color: c.onPrimary, opacity: 0.85, fontSize: t.fs(11) },
  }),
);
