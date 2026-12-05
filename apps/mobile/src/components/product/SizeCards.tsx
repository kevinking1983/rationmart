import { unitPriceText } from "@ration/api";
import { formatInr } from "@ration/shared";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { discountPercent } from "@/components/catalog/ProductCard";
import { Tag, Typography } from "@/components/ui";
import type { Product } from "@/lib/api/catalog";
import { selectionFeedback } from "@/lib/haptics";
import { makeStyles } from "@/lib/theme";
import { word } from "@ration/shared/src/words";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    track: { gap: 10, paddingHorizontal: 16 },
    card: { minWidth: t.fs(148), borderRadius: t.radius.box, borderWidth: 1, borderColor: c.line, backgroundColor: c.card, paddingHorizontal: 14, paddingVertical: 10, gap: 1 },
    on: { borderColor: c.primaryInk, borderWidth: 1.5, backgroundColor: c.mint },
    out: { backgroundColor: c.sunken },
    size: { fontSize: t.fs(14), fontWeight: "800", color: c.ink },
    priceRow: { flexDirection: "row", alignItems: "baseline", gap: 5 },
    price: { fontSize: t.fs(17), fontWeight: "800", color: c.ink },
    mrp: { fontSize: t.fs(11), color: c.muted, textDecorationLine: "line-through" },
    off: { fontSize: t.fs(11), fontWeight: "800", color: c.mintInk },
    per: { fontSize: t.fs(11), color: c.muted },
    muted: { color: c.muted },
  }),
);

/**
 * "Choose a size" as cards (mockup screen 4): each size's price, MRP struck, % off and price per kg
 * (the unit price the law asks for); the chosen one is outlined green. A sold-out size stays to see
 * but cannot be chosen. A loose item shows no MRP (it is weighed for the order).
 */
export function SizeCards({ product, selected, onSelect }: { product: Product; selected: string; onSelect: (p: Product) => void }) {
  const s = useStyles();
  const loose = product.group?.kind === "loose";
  const sizes = product.sizes ?? [product];
  return (
    <View style={{ gap: 8 }} accessibilityRole="radiogroup" accessibilityLabel={word("product.chooseASize")}>
      <Typography variant="cardTitle" weight="heavy" style={{ paddingHorizontal: 16 }} accessibilityRole="header">{word("product.chooseASize")}</Typography>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.track}>
        {sizes.map((z) => {
          const on = z.id === selected;
          const out = z.orderable === false || z.available <= 0;
          const off = loose ? 0 : discountPercent(z);
          const per = unitPriceText(z.price, z.unit_label);
          return (
            <Pressable key={z.id} onPress={() => { selectionFeedback(); onSelect(z); }} disabled={out}
              style={({ pressed }) => [s.card, on && s.on, out && s.out, pressed && { opacity: 0.85 }]}
              accessibilityRole="radio" accessibilityState={{ checked: on, disabled: out }}
              accessibilityLabel={`${z.unit_label}, ${formatInr(z.price)}${off ? word("product.offMrp", { off, mrp: formatInr(z.mrp) }) : ""}${per ? `, ${per}` : ""}${out ? word("product.soldOut") : ""}`}>
              <Text style={[s.size, out && s.muted]}>{z.unit_label}</Text>
              <View style={s.priceRow}>
                <Text style={[s.price, out && s.muted]}>{formatInr(z.price)}</Text>
                {off ? <Text style={s.mrp}>{formatInr(z.mrp)}</Text> : null}
              </View>
              {out ? <Text style={s.per}>{word("product.soldOutHere")}</Text> : off ? <Text style={s.off}>{off}{word("product.off")}</Text> : null}
              {per ? <Text style={s.per}>{per.replace(" per ", "/")}</Text> : null}
              {z.few_left && !out ? <Tag label={word("common.fewLeft")} tone="cream" style={{ marginTop: 4 }} /> : null}
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}
