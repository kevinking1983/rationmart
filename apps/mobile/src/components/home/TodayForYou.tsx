import type { AccountSummary, TopUpItem, UpcomingFestival } from "@ration/api";
import { router } from "expo-router";
import { ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";

import { Button, SectionHead } from "@/components/ui";
import { makeStyles } from "@/lib/theme";

import { addProducts, useAdder } from "./addToCart";
import { items, joinNames } from "./words";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    track: { paddingHorizontal: 16, gap: 10 },
    tile: { flex: 1, borderRadius: t.radius.tile, padding: 14, gap: 6, justifyContent: "space-between" },
    card: { backgroundColor: c.card, borderWidth: 1, borderColor: c.line },
    mint: { backgroundColor: c.mint },
    deep: { backgroundColor: c.primaryDark },
    eyebrow: { fontSize: t.fs(11), fontWeight: "800", letterSpacing: 0.6, color: c.mintInk },
    eyebrowMint: { color: c.primaryInk },
    eyebrowDeep: { color: c.goldOnGreen },
    title: { fontSize: t.fs(15), lineHeight: t.fs(20), fontWeight: "800", color: c.ink },
    titleDeep: { color: c.onPrimary },
    sub: { fontSize: t.fs(12), lineHeight: t.fs(16), color: c.muted },
    subDeep: { color: c.onPrimaryMuted },
    note: { fontSize: t.fs(11), fontWeight: "700", color: c.mintInk },
    actions: { flexDirection: "row", marginTop: 4 },
  }),
);

/**
 * "Today for you": the most useful first. Time to top up (the customer's usual items that are due,
 * at their usual quantity), then their monthly list (when one is saved), then the coming festival.
 * Only the tiles with something behind them show; with none, the whole row hides.
 */
export function TodayForYou({ topUp, plan, festival }: {
  topUp: TopUpItem[];
  plan: AccountSummary["plan"];
  festival: UpcomingFestival | null;
}) {
  const s = useStyles();
  const { width } = useWindowDimensions();
  const adder = useAdder();
  const tiles: React.ReactElement[] = [];
  if (topUp.length) {
    tiles.push(
      <View key="top-up" style={[s.tile, s.card]}>
        <View style={{ gap: 4 }}>
          <Text style={s.eyebrow}>TIME TO TOP UP?</Text>
          <Text style={s.title} numberOfLines={2}>{joinNames(topUp.map((p) => p.name))}</Text>
          <Text style={s.sub}>Your usual {topUp.length === 1 ? "pick" : "staples"}, in one tap</Text>
        </View>
        {adder.note ? <Text style={s.note} accessibilityLiveRegion="polite">{adder.note}</Text> : null}
        <View style={s.actions}>
          <Button title="Add to cart" size="sm" loading={adder.busy} onPress={() => void adder.run(() => addProducts(topUp))} accessibilityHint={`Adds ${joinNames(topUp.map((p) => p.name), 6)} at your usual quantities`} />
        </View>
      </View>,
    );
  }
  if (plan && plan.items > 0) {
    tiles.push(
      <View key="plan" style={[s.tile, s.mint]}>
        <View style={{ gap: 4 }}>
          <Text style={[s.eyebrow, s.eyebrowMint]}>MONTHLY RATION</Text>
          <Text style={s.title} numberOfLines={2}>Your monthly list, ready when you are</Text>
          <Text style={s.sub}>{items(plan.items)} · change anything you like</Text>
        </View>
        <View style={s.actions}>
          <Button title="Take a look" size="sm" onPress={() => router.push({ pathname: "/account/plan", params: { section: plan.section } })} />
        </View>
      </View>,
    );
  }
  if (festival) {
    tiles.push(
      <View key="festival" style={[s.tile, s.deep]}>
        <View style={{ gap: 4 }}>
          <Text style={[s.eyebrow, s.eyebrowDeep]} numberOfLines={1}>{festival.title.toUpperCase()}</Text>
          <Text style={[s.title, s.titleDeep]} numberOfLines={2}>Plan your festive list</Text>
          <Text style={[s.sub, s.subDeep]} numberOfLines={2}>{festival.line}</Text>
        </View>
        <View style={s.actions}>
          <Button title="Let's plan" size="sm" variant="accent" onPress={() => router.push({ pathname: "/festival", params: { id: festival.festival_id } })} />
        </View>
      </View>,
    );
  }
  if (!tiles.length) return null;
  // One tile fills the row; several scroll sideways, the most useful first.
  const tileWidth = tiles.length === 1 ? width - 32 : 250;
  return (
    <View>
      <SectionHead title="Today for you" action="All" onAction={() => router.navigate("/(tabs)/for-you")} first />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.track}>
        {tiles.map((tile) => (
          <View key={tile.key} style={{ width: tileWidth }}>{tile}</View>
        ))}
      </ScrollView>
    </View>
  );
}
