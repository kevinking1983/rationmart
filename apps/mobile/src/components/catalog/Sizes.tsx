import { looseDetailsLine, productDetailRows } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";

import { Button, Typography } from "@/components/ui";
import { colors, radius, spacing } from "@/constants/theme";
import { catalogApi, type Product } from "@/lib/api/catalog";
import { selectionFeedback } from "@/lib/haptics";
import { useCart } from "@/stores/cart";
import { formatInr } from "@ration/shared";

import { AddButton } from "./AddButton";

const outOfStock = (p: Pick<Product, "available" | "orderable">) => p.orderable !== false && p.available <= 0;

/**
 * The sizes of one product, each with its price (and MRP for packed items), "Few left", and its
 * own ADD; a size that is out of stock is greyed. In the size picker and on the product page.
 */
export function SizeRows({ product, onAdd }: { product: Product; onAdd?: () => void }) {
  const loose = product.group?.kind === "loose";
  return (
    <View>
      {(product.sizes ?? [product]).map((s) => {
        const out = outOfStock(s);
        return (
          <View key={s.id} style={styles.sizeRow} accessible={false}>
            <View style={{ flex: 1, gap: 2 }}>
              <Typography variant="label" weight="bold" tone={out ? "muted" : "default"}>{s.unit_label}</Typography>
              <View style={styles.priceLine}>
                <Typography variant="label" tone={out ? "muted" : "default"}>{formatInr(s.price)}</Typography>
                {!loose && s.mrp > s.price ? <Typography variant="caption" tone="muted">MRP <Typography variant="caption" tone="muted" style={styles.strike}>{formatInr(s.mrp)}</Typography></Typography> : null}
                {s.few_left ? <View style={styles.few}><Typography variant="caption" weight="semibold" style={{ color: colors.goldText }}>Few left</Typography></View> : null}
              </View>
            </View>
            <AddButton product={s} compact onAdd={onAdd} />
          </View>
        );
      })}
    </View>
  );
}

/** "Add" on a product with sizes: opens the size picker. */
export function SizesAddButton({ product, compact, onAdd }: { product: Product; compact?: boolean; onAdd?: () => void }) {
  const [open, setOpen] = useState(false);
  const sizes = product.sizes ?? [product];
  const inCart = useCart((s) => sizes.reduce((n, p) => n + (s.lines[p.id]?.quantity ?? 0), 0));
  const allOut = sizes.every((s) => s.orderable === false || s.available <= 0);
  const height = compact ? 34 : 38;
  return (
    <>
      {allOut && !inCart ? (
        <View style={[styles.button, styles.disabled, { minHeight: height }]} accessible accessibilityLabel={`${product.name}, out of stock`} accessibilityState={{ disabled: true }}>
          <Typography variant="caption" weight="medium">Out of stock</Typography>
        </View>
      ) : (
        <Pressable
          onPress={() => { selectionFeedback(); setOpen(true); }}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={`Choose a size of ${product.name}${inCart ? `, ${inCart} in cart` : ""}`}
          style={({ pressed }) => [styles.button, inCart ? styles.filled : styles.add, { minHeight: height, opacity: pressed ? 0.85 : 1 }]}
        >
          <Typography variant="label" weight="bold" style={{ color: inCart ? colors.textOnPrimary : colors.primary }}>{inCart ? `${inCart} in cart` : "ADD"}</Typography>
        </Pressable>
      )}
      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setOpen(false)} accessibilityLabel="Close the sizes">
          <Pressable style={styles.sheet} onPress={() => undefined} accessibilityViewIsModal>
            <Typography variant="heading" accessibilityRole="header">{product.name}</Typography>
            <Typography variant="caption" tone="muted">{product.group?.kind === "loose" ? "Packed fresh for your order from our loose stock. Choose a size." : "Choose a size."}</Typography>
            <ScrollView style={{ maxHeight: 420 }}>
              <SizeRows product={product} onAdd={onAdd} />
            </ScrollView>
            <Button title="Done" onPress={() => setOpen(false)} />
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

/**
 * "Product details" (point 79): for a branded or supplier-packed item, what its pack says; for a
 * loose item, how it is packed, with the store's FSSAI number.
 */
export function ProductDetailsBlock({ storeId, productId }: { storeId: string; productId: string }) {
  const details = useQuery({ queryKey: ["product-details", storeId, productId], queryFn: () => catalogApi.details(storeId, productId), staleTime: 10 * 60_000 });
  const d = details.data;
  if (!d || !d.kind) return null;
  if (d.kind === "loose") {
    return (
      <View style={styles.section}>
        <Typography variant="heading">Product details</Typography>
        <Typography tone="muted">{looseDetailsLine(d)}</Typography>
        {d.basin_best_before ? <Typography tone="muted">Best before {new Date(d.basin_best_before).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" })}</Typography> : null}
      </View>
    );
  }
  const rows = productDetailRows(d);
  if (rows.length <= 1) return null;
  return (
    <View style={styles.section}>
      <Typography variant="heading">Product details</Typography>
      {rows.map(([k, v]) => (
        <View key={k} style={styles.detail}>
          <Typography variant="caption" tone="muted" style={{ width: 130 }}>{k}</Typography>
          <Typography variant="caption" style={{ flex: 1 }}>{v}</Typography>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  sizeRow: { flexDirection: "row", alignItems: "center", gap: spacing.md, minHeight: 56, paddingVertical: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.divider },
  priceLine: { flexDirection: "row", alignItems: "center", gap: spacing.sm, flexWrap: "wrap" },
  strike: { textDecorationLine: "line-through" },
  few: { backgroundColor: colors.accentTint, borderRadius: radius.xs, paddingHorizontal: 6, paddingVertical: 1 },
  button: { minWidth: 74, borderRadius: radius.sm, alignItems: "center", justifyContent: "center", paddingHorizontal: spacing.sm },
  add: { backgroundColor: colors.surface, borderWidth: 1.5, borderColor: colors.primary },
  filled: { backgroundColor: colors.primary, borderWidth: 1.5, borderColor: colors.primary },
  disabled: { backgroundColor: colors.surfaceMuted, borderWidth: 1, borderColor: colors.border },
  backdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: colors.overlay },
  sheet: { backgroundColor: colors.background, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, padding: spacing.lg, gap: spacing.md },
  section: { marginTop: spacing.xl, gap: spacing.sm },
  detail: { flexDirection: "row", gap: spacing.md },
});
