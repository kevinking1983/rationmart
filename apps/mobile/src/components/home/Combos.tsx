import type { Combo } from "@ration/api";
import { router } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { ProductImage } from "@/components/catalog/ProductImage";
import { Button, Rail } from "@/components/ui";
import { makeStyles } from "@/lib/theme";

import { addProducts, useAdder } from "./addToCart";
import { rupees } from "./words";
import { word } from "@ration/shared/src/words";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    tile: { flex: 1, backgroundColor: c.cream, borderRadius: t.radius.tile, padding: 14, gap: 6 },
    photos: { flexDirection: "row", gap: 6 },
    photo: { width: 50, height: 50, borderRadius: 10, overflow: "hidden", backgroundColor: c.card },
    name: { fontSize: t.fs(15), fontWeight: "800", color: c.ink },
    line: { fontSize: t.fs(12), lineHeight: t.fs(17), color: c.muted },
    foot: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, marginTop: 4 },
    total: { fontSize: t.fs(15), fontWeight: "800", color: c.ink },
    mrp: { fontSize: t.fs(11), color: c.muted, textDecorationLine: "line-through" },
    note: { fontSize: t.fs(11), fontWeight: "700", color: c.goldInk },
  }),
);

function ComboTile({ combo }: { combo: Combo }) {
  const s = useStyles();
  const adder = useAdder();
  return (
    <View style={s.tile}>
      <View style={s.photos}>
        {combo.items.slice(0, 4).map((p) => (
          <Pressable key={p.id} onPress={() => router.push({ pathname: "/product/[slug]", params: { slug: p.slug } })} style={s.photo} accessibilityRole="button" accessibilityLabel={word("home.open", { name: p.name })}>
            <ProductImage uri={p.images[0]} size={50} />
          </Pressable>
        ))}
      </View>
      <Text style={s.name} numberOfLines={1}>{combo.name}</Text>
      <View>
        {combo.items.map((p) => (
          <Text key={p.id} style={s.line} numberOfLines={1}>{p.quantity} × {p.name}{p.unit_label && !p.name.includes(p.unit_label) ? ` ${p.unit_label}` : ""}</Text>
        ))}
      </View>
      <View style={{ flex: 1 }} />
      {adder.note ? <Text style={s.note} accessibilityLiveRegion="polite">{adder.note}</Text> : null}
      <View style={s.foot}>
        <View>
          <Text style={s.total}>{rupees(combo.total)}</Text>
          {combo.mrp_total > combo.total ? <Text style={s.mrp}>{rupees(combo.mrp_total)}</Text> : null}
        </View>
        <Button title={word("home.addAll")} size="sm" loading={adder.busy} onPress={() => void adder.run(() => addProducts(combo.items, adder.source))} accessibilityHint={word("home.addsEachItemOf", { name: combo.name })} />
      </View>
    </View>
  );
}

/**
 * "Combos people here buy together": sets from delivered orders near the customer (a fixed rule,
 * not AI), each item at its usual quantity and today's price (no combo discount). Add all adds each.
 */
export function Combos({ combos, head }: { combos: Combo[]; head?: { title: string; subtitle?: string; onAction?: () => void } }) {
  return (
    <Rail
      items={combos}
      min={2}
      // home build (0148): Home's "Goes well together." passes its own words and See all.
      head={head ?? { title: word("home.combosPeopleHereBuy"), subtitle: word("home.eachItemAtIts") }}
      keyOf={(c) => String(c.id)}
      itemWidth={260}
      renderItem={(c) => <ComboTile combo={c} />}
    />
  );
}
