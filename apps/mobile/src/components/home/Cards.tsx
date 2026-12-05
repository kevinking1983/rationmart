import Ionicons from "@expo/vector-icons/Ionicons";
import type { UpcomingFestival } from "@ration/api";
import { router, type Href } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { ProductImage } from "@/components/catalog/ProductImage";
import { Button } from "@/components/ui";
import { askLogin, openWithLogin } from "@/lib/login";
import { makeStyles, useTheme } from "@/lib/theme";

import { rupees } from "./words";
import { word } from "@ration/shared/src/words";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    season: { marginHorizontal: 12, marginTop: 26, borderRadius: t.radius.tile + 2, backgroundColor: c.primaryDark, padding: 16 },
    eyebrow: { fontSize: t.fs(11), fontWeight: "800", letterSpacing: 0.9, color: c.goldOnGreen },
    seasonTitle: { fontSize: t.fs(20), lineHeight: t.fs(25), fontWeight: "900", color: c.onPrimary, marginTop: 2 },
    seasonSub: { fontSize: t.fs(12), lineHeight: t.fs(16), color: c.onPrimaryMuted, marginTop: 4 },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 10 },
    chip: { backgroundColor: "rgba(255,255,255,0.14)", borderRadius: t.radius.pill, paddingHorizontal: 12, paddingVertical: 6 },
    chipText: { fontSize: t.fs(12), fontWeight: "600", color: c.onPrimary },
    photos: { flexDirection: "row", gap: 8, marginTop: 12 },
    photo: { flex: 1, height: 90, borderRadius: 12, overflow: "hidden", backgroundColor: c.card },
    seasonFoot: { flexDirection: "row", marginTop: 14 },
    business: { marginHorizontal: 12, marginTop: 26, backgroundColor: c.card, borderWidth: 1.5, borderColor: c.primaryInk, borderRadius: t.radius.tile, padding: 14, flexDirection: "row", gap: 12, alignItems: "center" },
    bizEyebrow: { fontSize: t.fs(11), fontWeight: "800", letterSpacing: 0.6, color: c.mintInk },
    bizTitle: { fontSize: t.fs(15), fontWeight: "800", color: c.ink, marginTop: 2 },
    sub: { fontSize: t.fs(12), lineHeight: t.fs(16), color: c.muted },
    tiles: { flexDirection: "row", gap: 10, paddingHorizontal: 16, marginTop: 26 },
    tile: { flex: 1, backgroundColor: c.card, borderWidth: 1, borderColor: c.line, borderRadius: t.radius.box, padding: 14, gap: 2 },
    tileTitle: { fontSize: t.fs(15), fontWeight: "800", color: c.ink },
    savings: { marginHorizontal: 16, marginTop: 26, backgroundColor: c.card, borderWidth: 1, borderColor: c.line, borderRadius: t.radius.tile, padding: 14, flexDirection: "row", gap: 12, alignItems: "center" },
    big: { fontSize: t.fs(26), fontWeight: "900", color: c.primaryInk },
    link: { fontWeight: "700", color: c.primaryInk },
    signIn: { marginHorizontal: 12, marginTop: 16, backgroundColor: c.mint, borderRadius: t.radius.tile, padding: 16, gap: 4 },
    signInTitle: { fontSize: t.fs(15), fontWeight: "800", color: c.ink },
  }),
);

/** The season card: the coming festival on deep green, its first items, and Plan my festive list. */
export function SeasonCard({ festival }: { festival: UpcomingFestival }) {
  const s = useStyles();
  const open = () => router.push({ pathname: "/festival", params: { id: festival.festival_id } });
  const photos = festival.preview.filter((p) => p.image).slice(0, 3);
  return (
    <View style={s.season}>
      <Text style={s.eyebrow}>{festival.title.toUpperCase()}</Text>
      <Text style={s.seasonTitle}>{festival.line}</Text>
      {festival.short_line ? <Text style={s.seasonSub}>{festival.short_line}</Text> : null}
      {festival.preview.length ? (
        <View style={s.chips}>
          {festival.preview.slice(0, 4).map((p) => (
            <View key={p.product_id} style={s.chip}><Text style={s.chipText} numberOfLines={1}>{p.label}</Text></View>
          ))}
        </View>
      ) : null}
      {photos.length === 3 ? (
        <View style={s.photos}>
          {photos.map((p) => (
            <View key={p.product_id} style={s.photo}><ProductImage uri={p.image} fill /></View>
          ))}
        </View>
      ) : null}
      <View style={s.seasonFoot}>
        <Button title={word("common.planMyFestiveList")} variant="accent" size="sm" onPress={open} />
      </View>
    </View>
  );
}

/** RationMart Business: only where the Business section is open, and not while shopping in it. */
export function BusinessCard({ onSwitch }: { onSwitch: () => void }) {
  const s = useStyles();
  return (
    <View style={s.business}>
      <View style={{ flex: 1 }}>
        <Text style={s.bizEyebrow}>{word("home.rationmartBusiness")}</Text>
        <Text style={s.bizTitle}>{word("home.runAShopHotel")}</Text>
        <Text style={s.sub}>{word("home.businessPricesInBulk")}</Text>
      </View>
      <Button title={word("home.switch")} size="sm" onPress={onSwitch} accessibilityHint={word("home.showsRationmartBusiness")} />
    </View>
  );
}

/** Cook tonight and Family cart, side by side. */
export function CookFamilyTiles() {
  const s = useStyles();
  const tiles: { title: string; body: string; href: Href; login?: string }[] = [
    { title: word("common.cookTonight"), body: word("home.pickADishGet"), href: "/cook" },
    { title: word("common.familyCart"), body: word("home.everyoneAddsYouPay"), href: "/family" as Href, login: "Log in to share a cart with your family." },
  ];
  return (
    <View style={s.tiles}>
      {tiles.map((t) => (
        <Pressable
          key={t.title}
          onPress={() => (t.login ? openWithLogin(t.href, t.login) : router.push(t.href))}
          style={({ pressed }) => [s.tile, pressed && { opacity: 0.85 }]}
          accessibilityRole="button"
          accessibilityLabel={`${t.title}. ${t.body}`}
        >
          <Text style={s.tileTitle}>{t.title}</Text>
          <Text style={s.sub}>{t.body}</Text>
        </Pressable>
      ))}
    </View>
  );
}

/** "₹1,240 That's what you saved this month." Only when there is a saving to show (home build: the words as the boards). */
export function SavingsCard({ paise }: { paise: number }) {
  const s = useStyles();
  if (paise <= 0) return null;
  return (
    <Pressable onPress={() => router.navigate("/(tabs)/for-you")} style={s.savings} accessibilityRole="button" accessibilityLabel={word("home.youSavedThisMonth", { paise: rupees(paise) })}>
      <Text style={s.big}>{rupees(paise)}</Text>
      <Text style={[s.sub, { flex: 1 }]}>{word("home.thatSWhatYou")}<Text style={s.link}>{word("home.seeHow")}</Text></Text>
    </Pressable>
  );
}

/** For visitors: the personal rows need an account, said gently once (home build: the boards' words). */
export function SignInCard() {
  const s = useStyles();
  const { colors: c } = useTheme();
  return (
    <View style={s.signIn}>
      <Ionicons name="sparkles-outline" size={20} color={c.primaryInk} />
      <Text style={s.signInTitle}>{word("home.dealsAndSavingsAll")}</Text>
      <Text style={s.sub}>{word("home.logInToSee")}</Text>
      <View style={{ flexDirection: "row", marginTop: 8 }}>
        <Button title={word("common.logIn")} size="sm" onPress={() => askLogin({ reason: word("home.logInToSeeYour") })} />
      </View>
    </View>
  );
}
