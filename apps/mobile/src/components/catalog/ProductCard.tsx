import Ionicons from "@expo/vector-icons/Ionicons";
import { cardStockLine, hasSizes, openingSoonLine, promiseLabel } from "@ration/api";
import { useQuery } from "@tanstack/react-query";
import { formatInr } from "@ration/shared";
import { router } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { Tag, type TagTone } from "@/components/ui";
import { catalogApi, type Product } from "@/lib/api/catalog";
import { makeStyles, useTheme } from "@/lib/theme";
import { useLocation } from "@/stores/location";

import { AddButton } from "./AddButton";
import { ProductImage } from "./ProductImage";
import { SizesAddButton } from "./Sizes";
import { Stars } from "./Stars";
import { word } from "@ration/shared/src/words";

/** In the store's inventory but nothing to sell right now (coming-soon products are shown as such instead). */
export const isOutOfStock = (p: Pick<Product, "available" | "orderable">) => p.orderable !== false && p.available <= 0;

export const discountPercent = (p: Pick<Product, "mrp" | "price">) => (p.mrp > p.price ? Math.round(((p.mrp - p.price) / p.mrp) * 100) : 0);


/**
 * The card's last line, "10 mins · 4 left": how fast (the store's promise; 2 days for 2-day) and
 * stock only when a store is chosen (before a location the default list's numbers are not real
 * stock, so nothing is claimed).
 */
export function useCardDelivery(p: Pick<Product, "available" | "orderable">): string | null {
  const section = useLocation((s) => s.section);
  const store = useLocation((s) => s.store);
  // Honest while Opening soon (waitlist build): no delivery time while no store has opened.
  const soon = useLocation((s) => s.openingSoon);
  // customer build (r1): "N left" from Console > Sizes' "Few left" number, as the size cards (5 while it loads).
  const fewLeftAt = useQuery({ queryKey: ["few-left-at"], queryFn: catalogApi.fewLeftAt, staleTime: 60 * 60_000 }).data;
  if (p.orderable === false || p.available <= 0) return null;
  const when = soon?.on && section !== "b2b" ? openingSoonLine(soon) : section === "two_day" ? "2 days" : section === "ten_min" && store ? promiseLabel(store, "mins") : null;
  const stock = store ? cardStockLine(p.available, fewLeftAt) : null;
  return [when, stock].filter(Boolean).join(" · ") || null;
}

export interface ProductCardProps {
  product: Product;
  /** Its width in a horizontal row (132 by default); ignored with `fill`. */
  width?: number;
  /** Fill the column it sits in (a Grid's cell) instead of a fixed width. */
  fill?: boolean;
  localName?: string;
  /**
   * The tag in the photo's top-left corner, only from data that backs it: "Your regular" (mint) on
   * Buy again, "Top rated" (gold), "12% OFF" (primary) on Deals. None by default.
   */
  tag?: { label: string; tone?: TagTone } | null;
  /** The heart in the top-right corner, shown when the screen can save the product. */
  saved?: boolean;
  onToggleSaved?: () => void;
  /** Called when the customer adds it (e.g. to record that they used an AI search result). */
  onAdd?: () => void;
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    card: { backgroundColor: c.card, borderRadius: t.radius.card, borderWidth: 1, borderColor: c.line, overflow: "hidden" },
    photo: { aspectRatio: 1.2, backgroundColor: c.card },
    heart: { position: "absolute", top: 2, right: 2, width: 32, height: 32, alignItems: "center", justifyContent: "center" },
    veg: { position: "absolute", bottom: 6, right: 6, width: 12, height: 12, borderWidth: 1.5, borderRadius: 2, alignItems: "center", justifyContent: "center", backgroundColor: c.card },
    vegDot: { width: 5, height: 5, borderRadius: 3 },
    body: { paddingHorizontal: 7, paddingTop: 6, paddingBottom: 8, gap: 3 },
    sizeRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 4, minHeight: t.fs(30) },
    size: { flex: 1, fontSize: t.fs(11), fontWeight: "600", color: c.muted },
    priceRow: { flexDirection: "row", alignItems: "baseline", gap: 4, flexWrap: "wrap" },
    price: { fontSize: t.fs(14), fontWeight: "800", color: c.ink },
    from: { fontSize: t.fs(10), fontWeight: "600", color: c.muted },
    mrp: { fontSize: t.fs(10), fontWeight: "500", color: c.muted, textDecorationLine: "line-through" },
    saving: { fontSize: t.fs(10), lineHeight: t.fs(13), fontWeight: "700", color: c.mintInk, minHeight: t.fs(13) },
    name: { fontSize: t.fs(11), lineHeight: t.fs(14), fontWeight: "600", color: c.ink, minHeight: t.fs(28) },
    nameOut: { color: c.muted },
    local: { fontSize: t.fs(10), fontWeight: "700", color: c.primaryInk },
    meta: { fontSize: t.fs(10), color: c.muted },
  }),
);

/**
 * The mockup's product card, left to right and top to bottom: the photo with its tag top-left and the
 * heart top-right (veg mark bottom-right); the size on the left and ADD on the right, under the thumb;
 * the price with the MRP struck; the saving; the name; then delivery time and stock.
 */
export function ProductCard({ product, width = 132, fill, localName, tag, saved, onToggleSaved, onAdd }: ProductCardProps) {
  const s = useStyles();
  const { colors: c } = useTheme();
  const off = discountPercent(product);
  const out = isOutOfStock(product);
  // One card for a product with sizes: the default size, "from" the lowest price, Add opens the picker.
  const sized = hasSizes(product);
  const delivery = useCardDelivery(product);
  const price = sized ? (product.from_price ?? product.price) : product.price;
  return (
    <Pressable
      onPress={() => router.push({ pathname: "/product/[slug]", params: { slug: product.slug } })}
      style={({ pressed }) => [s.card, fill ? { flex: 1 } : { width }, pressed && { opacity: 0.85 }]}
      accessibilityRole="button"
      accessibilityLabel={`${product.name}${localName ? `, ${localName}` : ""}, ${product.unit_label}, ${sized ? word("catalog.sizesFrom", { length: product.sizes!.length }) : ""}${formatInr(price)}${off > 0 && !sized ? word("catalog.offMrp", { off }) : ""}${out ? word("common.outOfStock") : ""}`}
      accessibilityHint={word("common.opensTheProduct")}
    >
      <View style={s.photo}>
        <ProductImage uri={product.images[0]} fill outOfStock={out} />
        {tag && !out ? <Tag label={tag.label} tone={tag.tone ?? "mint"} corner /> : null}
        {onToggleSaved ? (
          <Pressable onPress={onToggleSaved} hitSlop={6} style={s.heart} accessibilityRole="button" accessibilityLabel={saved ? word("catalog.removeFromSaved", { name: product.name }) : word("catalog.saveForLater", { name: product.name })} accessibilityState={{ selected: !!saved }}>
            <Ionicons name={saved ? "heart" : "heart-outline"} size={17} color={saved ? c.dangerInk : c.muted} />
          </Pressable>
        ) : null}
        {product.is_veg != null ? (
          <View style={[s.veg, { borderColor: product.is_veg ? c.veg : c.nonVeg }]} accessible accessibilityLabel={product.is_veg ? word("common.vegetarian") : word("common.nonVegetarian")}>
            <View style={[s.vegDot, { backgroundColor: product.is_veg ? c.veg : c.nonVeg }]} />
          </View>
        ) : null}
      </View>
      <View style={s.body}>
        <View style={s.sizeRow}>
          <Text style={s.size} numberOfLines={1}>{product.unit_label}</Text>
          {sized ? <SizesAddButton product={product} compact onAdd={onAdd} /> : <AddButton product={product} compact onAdd={onAdd} />}
        </View>
        <View style={s.priceRow}>
          {sized ? <Text style={s.from}>{word("catalog.from")}</Text> : null}
          <Text style={s.price}>{formatInr(price)}</Text>
          {off > 0 && !sized ? <Text style={s.mrp}>{formatInr(product.mrp)}</Text> : null}
        </View>
        {/* Kept as an empty line when there is no saving, so the names line up across a row. */}
        <Text style={s.saving} numberOfLines={1}>{off > 0 && !sized && !out ? word("catalog.offOnMrp2", { off }) : ""}</Text>
        <Text style={[s.name, out && s.nameOut]} numberOfLines={2}>{product.name}</Text>
        {localName ? <Text style={s.local} numberOfLines={1}>{localName}</Text> : null}
        <Stars product={product} />
        {delivery ? <Text style={s.meta} numberOfLines={1}>{delivery}</Text> : null}
      </View>
    </Pressable>
  );
}
