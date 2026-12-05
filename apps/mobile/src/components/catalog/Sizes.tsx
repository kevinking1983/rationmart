import { looseDetailsLine, productDetailRows } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { Button, Sheet, Tag, Typography } from "@/components/ui";
import { catalogApi, type Product } from "@/lib/api/catalog";
import { selectionFeedback } from "@/lib/haptics";
import { makeStyles } from "@/lib/theme";
import { useCart } from "@/stores/cart";
import { formatInr } from "@ration/shared";

import { AddButton, useAddStyles } from "./AddButton";
import { word } from "@ration/shared/src/words";

const outOfStock = (p: Pick<Product, "available" | "orderable">) => p.orderable !== false && p.available <= 0;

/**
 * The sizes of one product, each with its price (and MRP for packed items), "Few left", and its
 * own ADD; a size that is out of stock is greyed. In the size picker and on the product page.
 */
export function SizeRows({ product, onAdd }: { product: Product; onAdd?: () => void }) {
  const styles = useStyles();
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
                {!loose && s.mrp > s.price ? <Typography variant="caption" tone="muted">{word("common.mrp")}<Typography variant="caption" tone="muted" style={styles.strike}>{formatInr(s.mrp)}</Typography></Typography> : null}
                {s.few_left ? <Tag label={word("common.fewLeft")} tone="cream" /> : null}
              </View>
            </View>
            <AddButton product={s} compact onAdd={onAdd} />
          </View>
        );
      })}
    </View>
  );
}

/** "Add" on a product with sizes: "ADD" with "N options" under it; opens the size picker (a bottom sheet). */
export function SizesAddButton({ product, compact, onAdd }: { product: Product; compact?: boolean; onAdd?: () => void }) {
  const a = useAddStyles();
  const [open, setOpen] = useState(false);
  const sizes = product.sizes ?? [product];
  const inCart = useCart((st) => sizes.reduce((n, p) => n + (st.lines[p.id]?.quantity ?? 0), 0));
  const allOut = sizes.every((sz) => sz.orderable === false || sz.available <= 0);
  const size = compact ? a.compact : a.regular;
  return (
    <>
      {allOut && !inCart ? (
        <View style={[a.base, size, a.disabled]} accessible accessibilityLabel={word("catalog.outOfStock2", { name: product.name })} accessibilityState={{ disabled: true }}>
          <Text style={a.disabledText}>{word("common.outOfStock2")}</Text>
        </View>
      ) : (
        <Pressable
          onPress={() => { selectionFeedback(); setOpen(true); }}
          hitSlop={compact ? 8 : 6}
          accessibilityRole="button"
          accessibilityLabel={word("catalog.chooseASizeOf2", { name: product.name, value: inCart ? word("catalog.inCart", { inCart }) : word("catalog.options2", { length: sizes.length }) })}
          style={({ pressed }) => [a.base, size, inCart ? a.filled : a.add, { opacity: pressed ? 0.85 : 1 }]}
        >
          {inCart ? <Text style={a.filledText}>{word("catalog.inCart2", { inCart })}</Text> : (
            <>
              <Text style={a.addText}>{word("common.add")}</Text>
              <Text style={a.sub}>{sizes.length}{word("catalog.options")}</Text>
            </>
          )}
        </Pressable>
      )}
      <Sheet
        visible={open}
        onClose={() => setOpen(false)}
        title={product.name}
        subtitle={product.group?.kind === "loose" ? word("catalog.packedFreshForYour") : word("catalog.chooseASize")}
        footer={<Button title={word("common.done")} fullWidth onPress={() => setOpen(false)} />}
      >
        <SizeRows product={product} onAdd={onAdd} />
      </Sheet>
    </>
  );
}

/**
 * "Product details" (point 79; 0109, the details the law requires): for a branded or supplier-packed
 * item, what its pack says; for a loose or unbranded item, "Packed by RationMart" with the store's
 * address, its best before and the store's FSSAI number.
 */
export function ProductDetailsBlock({ storeId, productId }: { storeId: string; productId: string }) {
  const styles = useStyles();
  const details = useQuery({ queryKey: ["product-details", storeId, productId], queryFn: () => catalogApi.details(storeId, productId), staleTime: 10 * 60_000 });
  const d = details.data;
  if (!d || !d.kind) return null;
  const basin = d.kind === "loose" && d.basin_best_before
    ? new Date(d.basin_best_before).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" })
    : null;
  const rows = productDetailRows(d, basin);
  if (d.kind === "packed" && rows.length <= 1) return null;
  return (
    <View style={styles.section}>
      <Typography variant="heading">{word("common.productDetails")}</Typography>
      {d.kind === "loose" ? <Typography tone="muted">{looseDetailsLine(d)}</Typography> : null}
      {rows.map(([k, v]) => (
        <View key={k} style={styles.detail}>
          <Typography variant="caption" tone="muted" style={{ width: 130 }}>{k}</Typography>
          <Typography variant="caption" style={{ flex: 1 }}>{v}</Typography>
        </View>
      ))}
    </View>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    sizeRow: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 56, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.lineSoft },
    priceLine: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
    strike: { textDecorationLine: "line-through" },
    section: { marginTop: 20, gap: 8 },
    detail: { flexDirection: "row", gap: 12 },
  }),
);
