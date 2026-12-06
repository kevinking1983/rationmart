import Ionicons from "@expo/vector-icons/Ionicons";
import { closeDishCta, dishCardLine, type CloseDish } from "@ration/api";
import { Image } from "expo-image";
import { router } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { Button, Rail } from "@/components/ui";
import { makeStyles, useTheme } from "@/lib/theme";

import { addLines, useAdder } from "./addToCart";
import { word } from "@ration/shared/src/words";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    card: { flex: 1, backgroundColor: c.card, borderWidth: 1, borderColor: c.line, borderRadius: t.radius.tile, overflow: "hidden" },
    photo: { height: 96, backgroundColor: c.cream, alignItems: "center", justifyContent: "center" },
    body: { flex: 1, padding: 12, paddingTop: 10, gap: 2 },
    name: { fontSize: t.fs(15), lineHeight: t.fs(20), fontWeight: "800", color: c.ink },
    why: { fontSize: t.fs(11), lineHeight: t.fs(15), color: c.muted },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: 4, marginTop: 8, marginBottom: 10 },
    have: { backgroundColor: c.mint, borderRadius: t.radius.tag, paddingHorizontal: 6, paddingVertical: 2 },
    haveText: { fontSize: t.fs(10), fontWeight: "700", color: c.primaryInk },
    need: { backgroundColor: c.cream, borderRadius: t.radius.tag, paddingHorizontal: 6, paddingVertical: 2 },
    needText: { fontSize: t.fs(10), fontWeight: "700", color: c.goldInk },
    note: { fontSize: t.fs(11), fontWeight: "700", color: c.mintInk, marginTop: 6 },
  }),
);

function DishCard({ dish }: { dish: CloseDish }) {
  const s = useStyles();
  const { colors: c } = useTheme();
  const adder = useAdder();
  return (
    <View style={s.card}>
      <Pressable onPress={() => router.push({ pathname: "/cook", params: { dish: dish.dish_id } })} accessibilityRole="button" accessibilityLabel={word("home.openInCookTonight", { name: dish.name, dish: dishCardLine(dish) })}>
        <View style={s.photo}>
          {dish.photo_url ? <Image source={{ uri: dish.photo_url }} style={StyleSheet.absoluteFill} contentFit="cover" /> : <Ionicons name="restaurant-outline" size={30} color={c.goldInk} />}
        </View>
      </Pressable>
      <View style={s.body}>
        <Text style={s.name} numberOfLines={1}>{dish.name}</Text>
        <Text style={s.why} numberOfLines={2}>{dishCardLine(dish)}</Text>
        <View style={s.chips}>
          {dish.have.slice(0, 3).map((h) => (
            <View key={`h-${h}`} style={s.have} accessible accessibilityLabel={word("home.youHave", { h })}>
              <Text style={s.haveText}>✓ {h}</Text>
            </View>
          ))}
          {dish.need.map((n) => (
            <View key={`n-${n.product_id}`} style={s.need} accessible accessibilityLabel={word("home.add", { label: n.label })}>
              <Text style={s.needText}>+ {n.label}</Text>
            </View>
          ))}
        </View>
        <View style={{ flex: 1 }} />
        <Button
          title={closeDishCta(dish)}
          size="sm"
          loading={adder.busy}
          onPress={() => void adder.run(() => addLines(dish.need.map((n) => ({ product_id: n.product_id, quantity: n.quantity })), { from: "dish", dish: dish.name }))}
          accessibilityHint={word("home.addsToYourCart2", { value: dish.need.map((n) => n.label).join(" and ") })}
        />
        {adder.note ? <Text style={s.note} accessibilityLiveRegion="polite">{adder.note}</Text> : null}
      </View>
    </View>
  );
}

/**
 * "You're close to these dishes" (right after Buy again): recipes the customer's own buying almost
 * covers, a fixed rule over their orders and the team's recipe book (not AI). "Add the 2 · ₹55"
 * adds just the missing items, each at its packs.
 */
export function DishesClose({ dishes, head }: { dishes: CloseDish[]; head?: { title: string; subtitle?: string } }) {
  return (
    <Rail
      items={dishes}
      min={1}
      // home build (0148): Home's "Cook tonight: sambar." passes its own words.
      head={{ title: head?.title ?? word("home.dishesForThisWeek"), subtitle: head?.subtitle ?? word("home.simpleDishesWithWhat"), action: word("common.more2"), onAction: () => router.push("/cook") }}
      keyOf={(d) => d.dish_id}
      itemWidth={220}
      renderItem={(d) => <DishCard dish={d} />}
    />
  );
}
