import Ionicons from "@expo/vector-icons/Ionicons";
import { morningClockText, type UpcomingFestival } from "@ration/api";
import { router } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { Button } from "@/components/ui";
import { makeStyles, useTheme } from "@/lib/theme";

import { openHomeLink } from "./links";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    banner: { marginHorizontal: 12, marginTop: 26, borderRadius: t.radius.tile + 2, padding: 16, gap: 4 },
    cream: { backgroundColor: c.cream },
    deep: { backgroundColor: c.primaryDark },
    mint: { backgroundColor: c.mint },
    eyebrow: { fontSize: t.fs(11), fontWeight: "800", letterSpacing: 0.9, color: c.goldInk },
    eyebrowDeep: { color: c.goldOnGreen },
    eyebrowMint: { color: c.mintInk },
    title: { fontSize: t.fs(19), lineHeight: t.fs(24), fontWeight: "900", color: c.ink },
    titleDeep: { color: c.onPrimary },
    body: { fontSize: t.fs(12), lineHeight: t.fs(17), color: c.muted },
    bodyDeep: { color: c.onPrimaryMuted },
    foot: { flexDirection: "row", marginTop: 10 },
    end: { alignItems: "center", marginTop: 30, gap: 12, paddingHorizontal: 16 },
    endTitle: { fontSize: t.fs(16), fontWeight: "800", color: c.ink, textAlign: "center" },
    endRow: { flexDirection: "row", gap: 10 },
    pill: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: c.card, borderWidth: 1, borderColor: c.line, borderRadius: t.radius.pill, paddingHorizontal: 14, minHeight: t.fs(38) },
    pillText: { fontSize: t.fs(13), fontWeight: "700", color: c.ink },
  }),
);

/** "5:30 to 7 am": the window, the am/pm said once when both share it. */
export const morningWindow = (from: string, to: string): string => {
  const a = morningClockText(from);
  const b = morningClockText(to);
  return a.slice(-2) === b.slice(-2) ? `${a.slice(0, -3)} to ${b}` : `${a} to ${b}`;
};

/** 9. Morning deliveries, where the store brings them: Book, or the calendar while a booking runs. */
export function MorningBanner({ window, active }: { window: { from: string; to: string }; active: boolean }) {
  const s = useStyles();
  return (
    <View style={[s.banner, s.cream]}>
      <Text style={s.eyebrow}>MORNING DELIVERIES</Text>
      <Text style={s.title}>Milk at the door before the day begins.</Text>
      <Text style={s.body}>Milk, bread and eggs at your door, {morningWindow(window.from, window.to)}</Text>
      <View style={s.foot}>
        <Button title={active ? "Your calendar" : "Book"} variant={active ? "secondary" : "accent"} size="sm" onPress={() => openHomeLink(active ? "/account/morning-calendar" : "/account/morning-book")} />
      </View>
    </View>
  );
}

/** 14. The 2-day banner (shopping in 10 minutes): Shop 2-day switches the section. */
export function TwoDayBanner({ line, onShop }: { line: string; onShop: () => void }) {
  const s = useStyles();
  return (
    <View style={[s.banner, s.deep]}>
      <Text style={[s.eyebrow, s.eyebrowDeep]}>2-DAY DELIVERY</Text>
      <Text style={[s.title, s.titleDeep]}>The month&apos;s groceries, on a day that suits you.</Text>
      <Text style={[s.body, s.bodyDeep]}>Pick a day and a 2-hour slot. {line}</Text>
      <View style={s.foot}>
        <Button title="Shop 2-day" variant="accent" size="sm" onPress={onShop} accessibilityHint="Shows RationMart 2-day delivery" />
      </View>
    </View>
  );
}

/** Kept: the coming festival's card (was Today for you's third tile); Let's plan opens its list. */
export function FestivalCard({ festival }: { festival: UpcomingFestival }) {
  const s = useStyles();
  return (
    <View style={[s.banner, s.deep]}>
      <Text style={[s.eyebrow, s.eyebrowDeep]} numberOfLines={1}>{festival.title.toUpperCase()}</Text>
      <Text style={[s.title, s.titleDeep]} numberOfLines={2}>{festival.short_line ?? festival.line}</Text>
      <View style={s.foot}>
        <Button title="Let's plan" variant="accent" size="sm" onPress={() => router.push({ pathname: "/festival", params: { id: festival.festival_id } })} />
      </View>
    </View>
  );
}

/** 19. Family cart: one basket, everyone adds, one person pays. */
export function FamilyBanner() {
  const s = useStyles();
  return (
    <View style={[s.banner, s.mint]}>
      <Text style={[s.eyebrow, s.eyebrowMint]}>FAMILY CART</Text>
      <Text style={s.title}>One basket for the whole family.</Text>
      <Text style={s.body}>Everyone adds what they need; one person pays.</Text>
      <View style={s.foot}>
        <Button title="Start one" size="sm" onPress={() => openHomeLink("/family")} accessibilityHint="Opens Family cart" />
      </View>
    </View>
  );
}

/** 20. The end: "That's the whole shelf for today.", Back to top and Browse all categories. */
export function HomeEndLine({ onTop }: { onTop: () => void }) {
  const s = useStyles();
  const { colors: c } = useTheme();
  return (
    <View style={s.end}>
      <Text style={s.endTitle}>That&apos;s the whole shelf for today.</Text>
      <View style={s.endRow}>
        <Pressable onPress={onTop} style={({ pressed }) => [s.pill, pressed && { opacity: 0.8 }]} accessibilityRole="button" accessibilityLabel="Back to top">
          <Ionicons name="chevron-up" size={14} color={c.ink} />
          <Text style={s.pillText}>Back to top</Text>
        </Pressable>
        <Pressable onPress={() => router.navigate("/(tabs)/categories")} style={({ pressed }) => [s.pill, pressed && { opacity: 0.8 }]} accessibilityRole="button" accessibilityLabel="Browse all categories">
          <Text style={s.pillText}>Browse all categories</Text>
        </Pressable>
      </View>
    </View>
  );
}
