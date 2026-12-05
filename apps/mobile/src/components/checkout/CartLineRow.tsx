import Ionicons from "@expo/vector-icons/Ionicons";
import { Pressable, StyleSheet, View } from "react-native";

import { Replacements } from "@/components/cart/Replacements";
import { ProductImage } from "@/components/catalog/ProductImage";
import { Typography } from "@/components/ui";
import { selectionFeedback } from "@/lib/haptics";
import { makeStyles, useTheme } from "@/lib/theme";
import { useCart, type CartLine } from "@/stores/cart";
import { cartLineCutText, cartLineIssueText, storeIdOf } from "@ration/api";
import { formatInr } from "@ration/shared";
import { word } from "@ration/shared/src/words";

/**
 * A line of the cart (the Cart mockup): photo, name, size; on the right the green stepper with the
 * price and the MRP struck under it. A sold-out line is faded with Remove, and the replacement
 * choices (other sizes, similar items) as small boxes under it.
 */
export function CartLineRow({ line }: { line: CartLine }) {
  const s = useStyles();
  const { colors: c } = useTheme();
  const increment = useCart((st) => st.increment);
  const decrement = useCart((st) => st.decrement);
  const remove = useCart((st) => st.remove);
  const atMax = line.quantity >= line.available;
  // Out of stock at the store, or not sold there: kept, marked, until removed (0098).
  const atStore = useCart((st) => !!storeIdOf(st.storeId));
  const soldOut = line.available <= 0;
  const tap = (fn: () => void) => () => {
    selectionFeedback();
    fn();
  };
  if (soldOut) {
    return (
      <View>
        <View style={s.row}>
          <View style={s.faded}><ProductImage uri={line.image} size={56} /></View>
          <View style={s.body}>
            <Typography variant="label" weight="semibold" tone="muted" numberOfLines={2}>{line.name} {line.unit_label}</Typography>
            <Typography variant="small" tone="danger" weight="heavy">{cartLineIssueText(line, atStore)}</Typography>
          </View>
          <Pressable onPress={() => remove(line.productId)} hitSlop={10} style={s.remove} accessibilityRole="button" accessibilityLabel={word("checkout.removeFromCart", { name: line.name })}>
            <Typography variant="caption" weight="bold" tone="muted">{word("common.remove")}</Typography>
          </Pressable>
        </View>
        {atStore ? <Replacements line={line} /> : null}
      </View>
    );
  }
  return (
    <View style={s.row}>
      <ProductImage uri={line.image} size={56} />
      <View style={s.body}>
        <Typography variant="label" weight="semibold" numberOfLines={2}>{line.name}</Typography>
        <Typography variant="caption" tone="muted">{line.unit_label}</Typography>
        {/* customer build (R44): the store's stock cut this line down; say so. */}
        {cartLineCutText(line) ? <Typography variant="small" tone="danger" accessibilityLiveRegion="polite">{cartLineCutText(line)}</Typography> : null}
      </View>
      <View style={s.right}>
        <View style={s.stepper}>
          <Pressable
            onPress={tap(() => decrement(line.productId))}
            hitSlop={8}
            style={s.step}
            accessibilityRole="button"
            accessibilityLabel={line.quantity === 1 ? word("checkout.removeFromCart", { name: line.name }) : word("common.removeOne", { name: line.name })}
          >
            <Ionicons name={line.quantity === 1 ? "trash-outline" : "remove"} size={16} color={c.onPrimary} />
          </Pressable>
          <Typography variant="label" weight="heavy" tone="onPrimary" accessibilityLabel={word("common.inCart", { quantity: line.quantity })} accessibilityLiveRegion="polite">{line.quantity}</Typography>
          <Pressable
            onPress={tap(() => increment(line.productId))}
            hitSlop={8}
            style={s.step}
            disabled={atMax}
            accessibilityRole="button"
            accessibilityLabel={word("common.addOneMore", { name: line.name })}
            accessibilityState={{ disabled: atMax }}
          >
            <Ionicons name="add" size={16} color={atMax ? c.onPrimaryMuted : c.onPrimary} />
          </Pressable>
        </View>
        <View style={s.price}>
          {line.mrp > line.price ? <Typography variant="small" tone="muted" style={s.mrp}>{formatInr(line.mrp * line.quantity)}</Typography> : null}
          <Typography variant="label" weight="heavy">{formatInr(line.price * line.quantity)}</Typography>
        </View>
      </View>
    </View>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    row: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 10 },
    body: { flex: 1, gap: 2 },
    faded: { opacity: 0.45 },
    right: { alignItems: "flex-end", gap: 4 },
    price: { flexDirection: "row", alignItems: "baseline", gap: 6 },
    mrp: { textDecorationLine: "line-through", fontWeight: "500" },
    remove: { minHeight: t.touch, justifyContent: "center", paddingHorizontal: 4 },
    stepper: { minHeight: t.fs(30), minWidth: t.fs(84), backgroundColor: c.primary, borderRadius: 9, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 2 },
    step: { width: t.fs(28), alignSelf: "stretch", alignItems: "center", justifyContent: "center" },
  }),
);
