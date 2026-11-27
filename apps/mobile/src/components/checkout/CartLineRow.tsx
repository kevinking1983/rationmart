import Ionicons from "@expo/vector-icons/Ionicons";
import { Pressable, StyleSheet, View } from "react-native";

import { ProductImage } from "@/components/catalog/ProductImage";
import { Typography } from "@/components/ui";
import { makeStyles, useTheme } from "@/lib/theme";
import { useCart, type CartLine } from "@/stores/cart";
import { cartLineIssueText, storeIdOf } from "@ration/api";
import { formatInr } from "@ration/shared";

/** A line of the cart (the mockup's checkout): photo, name, size; the green stepper with the price and the MRP struck under it. */
export function CartLineRow({ line }: { line: CartLine }) {
  const styles = useStyles();
  const { colors: c } = useTheme();
  const increment = useCart((s) => s.increment);
  const decrement = useCart((s) => s.decrement);
  const remove = useCart((s) => s.remove);
  const atMax = line.quantity >= line.available;
  // Out of stock at the store, or not sold there: kept, marked, until removed (0098).
  const atStore = useCart((s) => !!storeIdOf(s.storeId));
  const soldOut = line.available <= 0;
  return (
    <View style={styles.row}>
      <ProductImage uri={line.image} size={56} />
      <View style={styles.body}>
        <Typography variant="label" weight="semibold" numberOfLines={2}>{line.name}</Typography>
        <Typography variant="small" tone="muted">{line.unit_label}</Typography>
      </View>
      {soldOut ? (
        <View style={styles.soldOut}>
          <Typography variant="caption" tone="danger" weight="semibold" style={styles.issue}>{cartLineIssueText(line, atStore)}</Typography>
          <Pressable onPress={() => remove(line.productId)} hitSlop={10} accessibilityRole="button" accessibilityLabel={`Remove ${line.name} from cart`}>
            <Typography variant="label" weight="bold" tone="primary">Remove</Typography>
          </Pressable>
        </View>
      ) : (
        <View style={styles.right}>
        <View style={styles.stepper}>
          <Pressable
            onPress={() => decrement(line.productId)}
            hitSlop={8}
            style={styles.step}
            accessibilityRole="button"
            accessibilityLabel={line.quantity === 1 ? `Remove ${line.name} from cart` : `Remove one ${line.name}`}
          >
            <Ionicons name={line.quantity === 1 ? "trash-outline" : "remove"} size={16} color={c.onPrimary} />
          </Pressable>
          <Typography variant="label" weight="bold" tone="onPrimary" accessibilityLabel={`${line.quantity} in cart`} accessibilityLiveRegion="polite">{line.quantity}</Typography>
          <Pressable
            onPress={() => increment(line.productId)}
            hitSlop={8}
            style={styles.step}
            disabled={atMax}
            accessibilityRole="button"
            accessibilityLabel={`Add one more ${line.name}`}
            accessibilityState={{ disabled: atMax }}
          >
            <Ionicons name="add" size={16} color={atMax ? c.onPrimaryMuted : c.onPrimary} />
          </Pressable>
        </View>
        <View style={styles.price}>
          {line.mrp > line.price ? <Typography variant="small" tone="muted" style={styles.mrp}>{formatInr(line.mrp * line.quantity)}</Typography> : null}
          <Typography variant="label" weight="heavy">{formatInr(line.price * line.quantity)}</Typography>
        </View>
        </View>
      )}
    </View>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12 },
    body: { flex: 1, gap: 2 },
    right: { alignItems: "flex-end", gap: 6 },
    price: { flexDirection: "row", alignItems: "baseline", gap: 6 },
    mrp: { textDecorationLine: "line-through" },
    soldOut: { alignItems: "flex-end", gap: 4, maxWidth: 120 },
    issue: { textAlign: "right" },
    stepper: { minHeight: t.fs(32), minWidth: t.fs(84), backgroundColor: c.primary, borderRadius: 9, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 2 },
    step: { width: t.fs(28), alignSelf: "stretch", alignItems: "center", justifyContent: "center" },
  }),
);
