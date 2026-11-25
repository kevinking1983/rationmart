import Ionicons from "@expo/vector-icons/Ionicons";
import { Pressable, StyleSheet, View } from "react-native";

import { ProductImage } from "@/components/catalog/ProductImage";
import { Typography } from "@/components/ui";
import { colors, radius, spacing } from "@/constants/theme";
import { useCart, type CartLine } from "@/stores/cart";
import { cartLineIssueText, storeIdOf } from "@ration/api";
import { formatInr } from "@ration/shared";

export function CartLineRow({ line }: { line: CartLine }) {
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
        <Typography variant="label" numberOfLines={2}>{line.name}</Typography>
        <Typography variant="caption" tone="muted">{line.unit_label}</Typography>
        <View style={styles.price}>
          <Typography variant="label" weight="bold">{formatInr(line.price * line.quantity)}</Typography>
          {line.mrp > line.price ? <Typography variant="caption" tone="muted" style={styles.mrp}>{formatInr(line.mrp * line.quantity)}</Typography> : null}
        </View>
      </View>
      {soldOut ? (
        <View style={styles.soldOut}>
          <Typography variant="caption" tone="danger" weight="semibold" style={styles.issue}>{cartLineIssueText(line, atStore)}</Typography>
          <Pressable onPress={() => remove(line.productId)} hitSlop={10} accessibilityRole="button" accessibilityLabel={`Remove ${line.name} from cart`}>
            <Typography variant="label" weight="semibold" style={{ color: colors.primary }}>Remove</Typography>
          </Pressable>
        </View>
      ) : (
        <View style={styles.stepper}>
          <Pressable
            onPress={() => decrement(line.productId)}
            hitSlop={8}
            style={styles.step}
            accessibilityRole="button"
            accessibilityLabel={line.quantity === 1 ? `Remove ${line.name} from cart` : `Remove one ${line.name}`}
          >
            <Ionicons name={line.quantity === 1 ? "trash-outline" : "remove"} size={16} color={colors.textOnPrimary} />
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
            <Ionicons name="add" size={16} color={atMax ? colors.primaryLight : colors.textOnPrimary} />
          </Pressable>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: spacing.md },
  body: { flex: 1, gap: 2 },
  price: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  mrp: { textDecorationLine: "line-through" },
  soldOut: { alignItems: "flex-end", gap: spacing.xs, maxWidth: 120 },
  issue: { textAlign: "right" },
  stepper: { minHeight: 36, minWidth: 88, backgroundColor: colors.primary, borderRadius: radius.sm, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 2 },
  step: { width: 30, alignSelf: "stretch", alignItems: "center", justifyContent: "center" },
});
