import Ionicons from "@expo/vector-icons/Ionicons";
import { router } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ProductImage } from "@/components/catalog/ProductImage";
import { spacing } from "@/constants/theme";
import { makeStyles, useTheme } from "@/lib/theme";
import { selectCount, selectSubtotal, useCart, useCartLines } from "@/stores/cart";
import { formatInr } from "@ration/shared";
import { freeDeliveryLeft, type HomeStorePackage } from "@ration/api";
// checkout build (point 26 C): the ways to pay fetched while the cart has items, so Checkout opens ready.
import { usePrefetchPayments } from "@/lib/checkoutReady";
import { word } from "@ration/shared/src/words";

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
export function CartBar({ bottom = 0, inTabs = false, fees, minimum = null }: {
  bottom?: number;
  inTabs?: boolean;
  // home build (0148): on Home, "₹120 more for free delivery" and a bar from the store's fee rule (the cart re-checks).
  fees?: HomeStorePackage["fees"];
  // b2bhome build (0154): on the Business Home, "₹350 more for the shop's ₹1,500 minimum" (the cart re-checks).
  minimum?: string | null;
}) {
  const s = useStyles();
  const { colors: c } = useTheme();
  const count = useCart(selectCount);
  const subtotal = useCart(selectSubtotal);
  const lines = useCartLines();
  const insets = useSafeAreaInsets();
  usePrefetchPayments(count);
  if (count === 0) return null;
  const items = `${count} ${count === 1 ? "item" : "items"}`;
  const left = freeDeliveryLeft(fees, subtotal);
  const last = lines[lines.length - 1];
  return (
    <View style={[s.slot, { bottom: bottom + (inTabs ? spacing.sm : Math.max(insets.bottom, spacing.sm)) }]} pointerEvents="box-none">
      <Pressable
        onPress={() => router.push("/cart")}
        style={({ pressed }) => [s.pill, pressed && { opacity: 0.9 }]}
        accessibilityRole="button"
        accessibilityLabel={word("cart.viewCart", { items, subtotal: formatInr(subtotal), value: left ? word("common.moreForFreeDelivery2", { left: formatInr(left) }) : "", value2: minimum ? `. ${minimum}` : "" })}
      >
        <View style={s.photo}>{last ? <ProductImage uri={last.image} size={38} style={{ borderRadius: 19 }} /> : null}</View>
        <View>
          <Text style={s.title}>{word("common.viewCart")}</Text>
          <Text style={s.sub}>{items} · {formatInr(subtotal)}</Text>
          {left && fees ? (
            <>
              <Text style={s.free}>{formatInr(left)}{word("common.moreForFreeDelivery")}</Text>
              <View style={s.track}><View style={[s.fill, { width: `${Math.min(100, Math.round((subtotal / fees.free_delivery_from) * 100))}%` }]} /></View>
            </>
          ) : null}
          {minimum ? <Text style={s.free} numberOfLines={1}>{minimum}</Text> : null}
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
    free: { color: c.goldOnGreen, fontSize: t.fs(11), fontWeight: "700", marginTop: 1 },
    track: { height: 3, borderRadius: 2, backgroundColor: "rgba(255,255,255,0.25)", marginTop: 3, overflow: "hidden" },
    fill: { height: 3, backgroundColor: c.gold },
  }),
);
