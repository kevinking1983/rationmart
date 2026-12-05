import Ionicons from "@expo/vector-icons/Ionicons";
import { formatInr } from "@ration/shared";
import type { HomeChip, HomeDayKind, HomeHeroDay, HomePlace, HomeProduct } from "@ration/api";
import { Image } from "expo-image";
import { router } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { ProductImage } from "@/components/catalog/ProductImage";
import { AiBadge, Button, Sheet } from "@/components/ui";
import { useAiFeature } from "@/lib/api/ai";
import { makeStyles, useTheme } from "@/lib/theme";

import { freshWords } from "../words";

import { openHomeLink } from "./links";
import { word } from "@ration/shared/src/words";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    // 2. The hero: the day's words on deep green, four tiles, Take a look and All.
    hero: { marginHorizontal: 12, marginTop: 14, borderRadius: t.radius.tile + 2, backgroundColor: c.primaryDark, padding: 16, gap: 10 },
    heroTitle: { fontSize: t.fs(22), lineHeight: t.fs(27), fontWeight: "900", color: c.onPrimary },
    heroLine: { fontSize: t.fs(13), lineHeight: t.fs(18), color: c.onPrimaryMuted },
    tiles: { flexDirection: "row", gap: 8 },
    tile: { flex: 1, gap: 4, alignItems: "center" },
    tilePhoto: { width: "100%", aspectRatio: 1, borderRadius: 12, overflow: "hidden", backgroundColor: c.card },
    tileLabel: { fontSize: t.fs(11), lineHeight: t.fs(14), fontWeight: "700", color: c.onPrimary, textAlign: "center" },
    heroFoot: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
    all: { fontSize: t.fs(13), fontWeight: "700", color: c.goldOnGreen },
    // 3. The side card.
    side: { marginHorizontal: 12, marginTop: 12, borderRadius: t.radius.tile, backgroundColor: c.mint, padding: 14, gap: 10 },
    sideTitle: { fontSize: t.fs(16), lineHeight: t.fs(21), fontWeight: "800", color: c.ink },
    freshRow: { flexDirection: "row", gap: 8 },
    fresh: { flex: 1, gap: 4 },
    freshPhoto: { width: "100%", aspectRatio: 1, borderRadius: 12, overflow: "hidden", backgroundColor: c.card },
    freshName: { fontSize: t.fs(11), lineHeight: t.fs(14), fontWeight: "700", color: c.ink },
    sideFoot: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
    note: { fontSize: t.fs(11), fontWeight: "700", color: c.mintInk },
    link: { fontSize: t.fs(13), fontWeight: "700", color: c.primaryInk },
    plan: { marginHorizontal: 12, marginTop: 12, borderRadius: t.radius.tile, backgroundColor: c.cream, padding: 16, gap: 10 },
    // 4. The chips.
    chips: { paddingHorizontal: 12, gap: 8, paddingTop: 14 },
    chip: { borderRadius: t.radius.pill, borderWidth: 1, borderColor: c.line, backgroundColor: c.card, paddingHorizontal: 14, minHeight: t.fs(34), justifyContent: "center" },
    chipText: { fontSize: t.fs(13), fontWeight: "700", color: c.ink },
    // The List sheet.
    way: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12 },
    wayIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: c.mint, alignItems: "center", justifyContent: "center" },
    wayTitle: { fontSize: t.fs(15), fontWeight: "800", color: c.ink },
    wayBody: { fontSize: t.fs(12), lineHeight: t.fs(16), color: c.muted },
  }),
);

/** 2. The hero chosen by the day (festival week, the new month, the morning, the weekend, other days). */
export function Hero({ hero }: { hero: (HomeHeroDay & { kind: HomeDayKind }) | null }) {
  const s = useStyles();
  if (!hero) return null;
  const tiles = hero.tiles.slice(0, 4);
  return (
    <View style={s.hero}>
      <Text style={s.heroTitle} accessibilityRole="header">{hero.title}</Text>
      {hero.line ? <Text style={s.heroLine}>{hero.line}</Text> : null}
      {tiles.length ? (
        <View style={s.tiles}>
          {tiles.map((t) => (
            <Pressable key={t.label} onPress={() => openHomeLink(t.link)} style={s.tile} accessibilityRole="link" accessibilityLabel={t.label}>
              <View style={s.tilePhoto}>{t.image ? <Image source={{ uri: t.image }} style={StyleSheet.absoluteFill} contentFit="cover" /> : null}</View>
              <Text style={s.tileLabel} numberOfLines={2}>{t.label}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      <View style={s.heroFoot}>
        {hero.action_label && hero.action_link ? (
          <Button title={hero.action_label} variant="accent" size="sm" onPress={() => openHomeLink(hero.action_link)} />
        ) : <View />}
        <Pressable onPress={() => router.navigate("/(tabs)/for-you")} hitSlop={12} accessibilityRole="button" accessibilityLabel={word("home.allForYou")}>
          <Text style={s.all}>{word("home.all")}</Text>
        </Pressable>
      </View>
    </View>
  );
}

/**
 * 3. The side card: "Fresh on the shelves today." with three items and the one line the data backs;
 * a new customer (no orders yet) sees "A month's ration, planned in a minute." with Start a list.
 */
export function SideCard({ fresh, newCustomer }: { fresh: HomePlace<HomeProduct> | null; newCustomer: boolean }) {
  const s = useStyles();
  if (newCustomer) {
    return (
      <View style={s.plan}>
        <Text style={s.sideTitle}>{word("home.aMonthSRation")}</Text>
        <View style={{ flexDirection: "row" }}>
          <Button title={word("home.startAList")} size="sm" onPress={() => openHomeLink("/monthly-list")} />
        </View>
      </View>
    );
  }
  const items = (fresh?.items ?? []).slice(0, 3);
  if (items.length < 3) return null;
  const note = items.map((f) => freshWords({ packed_for_order: !!f.packed_for_order, arrived_today: !!f.arrived_today, best_before: null, shelf_life: null })).find(Boolean);
  return (
    <View style={s.side}>
      <Text style={s.sideTitle} accessibilityRole="header">{fresh?.title ?? word("home.freshOnTheShelvesToday")}</Text>
      <View style={s.freshRow}>
        {items.map((f) => (
          <Pressable key={f.id} onPress={() => router.push({ pathname: "/product/[slug]", params: { slug: f.slug } })} style={s.fresh} accessibilityRole="link" accessibilityLabel={`${f.name}, ${f.unit_label}, ${formatInr(f.price)}`}>
            <View style={s.freshPhoto}><ProductImage uri={f.images[0]} fill /></View>
            <Text style={s.freshName} numberOfLines={2}>{f.name} {f.unit_label} · {formatInr(f.price)}</Text>
          </Pressable>
        ))}
      </View>
      <View style={s.sideFoot}>
        {note ? <Text style={s.note}>{note}</Text> : <View />}
        {fresh?.link ? (
          <Pressable onPress={() => openHomeLink(fresh.link)} hitSlop={12} accessibilityRole="button" accessibilityLabel={word("home.shopFresh")}>
            <Text style={s.link}>{word("home.shopFresh2")}</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

/** 4. The chips: ours, by date and place. */
export function Chips({ chips }: { chips: HomeChip[] }) {
  const s = useStyles();
  if (!chips.length) return null;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips}>
      {chips.map((c) => (
        <Pressable key={c.kind + c.label} onPress={() => openHomeLink(c.link)} style={({ pressed }) => [s.chip, pressed && { opacity: 0.8 }]} accessibilityRole="link" accessibilityLabel={c.label}>
          <Text style={s.chipText}>{c.label}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

/**
 * The List button's sheet: our voice, paste and photo orders. Say it only while voice ordering is
 * on (AI: it turns speech into a cart the customer checks); the photo goes to the store team, who
 * call before packing.
 */
export function ListSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const s = useStyles();
  const { colors: c } = useTheme();
  const voice = useAiFeature("voice_order");
  const listAi = useAiFeature("list_to_cart");
  const go = (link: string) => {
    onClose();
    openHomeLink(link);
  };
  const ways = [
    ...(voice ? [{ key: "say", icon: "mic-outline" as const, title: word("home.sayIt"), body: word("home.speakTheListWe"), link: "/assistant?listen=1", ai: true }] : []),
    { key: "write", icon: "create-outline" as const, title: word("home.writeIt"), body: word("home.pasteOrTypeA"), link: "/list", ai: listAi },
    { key: "photo", icon: "camera-outline" as const, title: word("home.photo"), body: word("home.snapAHandwrittenList"), link: "/photo-order", ai: false },
  ];
  return (
    <Sheet visible={visible} onClose={onClose} title={word("home.orderFromAList")}>
      {ways.map((w) => (
        <Pressable key={w.key} onPress={() => go(w.link)} style={({ pressed }) => [s.way, pressed && { opacity: 0.8 }]} accessibilityRole="button" accessibilityLabel={`${w.title}. ${w.body}${w.ai ? word("home.usesAiYouCheck") : ""}`}>
          <View style={s.wayIcon}><Ionicons name={w.icon} size={20} color={c.primaryInk} /></View>
          <View style={{ flex: 1 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <Text style={s.wayTitle}>{w.title}</Text>
              {w.ai ? <AiBadge /> : null}
            </View>
            <Text style={s.wayBody}>{w.body}</Text>
          </View>
          <Ionicons name="chevron-forward" size={16} color={c.muted} />
        </Pressable>
      ))}
    </Sheet>
  );
}

/** The List button's open state for the screen. */
export function useListSheet() {
  const [open, setOpen] = useState(false);
  return { open, show: () => setOpen(true), hide: () => setOpen(false) };
}
