import Ionicons from "@expo/vector-icons/Ionicons";
import { router, type Href } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { AiBadge, Button } from "@/components/ui";
import { useAiFeature } from "@/lib/api/ai";
import { openWithLogin } from "@/lib/login";
import { makeStyles, useTheme } from "@/lib/theme";
import { useVoice } from "@/stores/voice";
import { word } from "@ration/shared/src/words";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    box: { marginHorizontal: 12, marginTop: 14, backgroundColor: c.card, borderWidth: 1, borderColor: c.line, borderRadius: t.radius.tile, padding: 12 },
    head: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingBottom: 10 },
    title: { fontSize: t.fs(14), fontWeight: "800", color: c.ink },
    how: { fontSize: t.fs(12), fontWeight: "700", color: c.primaryInk },
    featured: { backgroundColor: c.cream, borderRadius: t.radius.box, padding: 14, flexDirection: "row", gap: 12, alignItems: "center" },
    paper: {
      width: 70, height: 84, borderRadius: 10, backgroundColor: c.card, transform: [{ rotate: "-4deg" }],
      paddingHorizontal: 9, paddingTop: 12, gap: 7,
    },
    line: { height: 2, borderRadius: 1, backgroundColor: c.goldInk, opacity: 0.45 },
    big: { fontSize: t.fs(15), lineHeight: t.fs(19), fontWeight: "900", color: c.ink },
    body: { fontSize: t.fs(12), lineHeight: t.fs(16), color: c.muted, marginTop: 2 },
    tiles: { flexDirection: "row", gap: 8, marginTop: 10 },
    tile: { flex: 1, gap: 4, borderRadius: t.radius.card, padding: 10, minHeight: t.touch * 2 },
    mint: { backgroundColor: c.mint },
    gold: { backgroundColor: c.gold },
    eyebrowRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 4 },
    eyebrow: { fontSize: t.fs(10), fontWeight: "900", letterSpacing: 0.6, color: c.primaryInk },
    eyebrowGold: { color: c.onGold },
    tileTitle: { fontSize: t.fs(12), lineHeight: t.fs(15), fontWeight: "800", color: c.ink },
    tileTitleGold: { color: c.onGold },
    tileBody: { fontSize: t.fs(10), lineHeight: t.fs(13), color: c.muted },
    tileBodyGold: { color: c.onGold },
  }),
);

interface Way {
  key: string;
  eyebrow: string;
  title: string;
  body: string;
  href: Href;
  reason?: string;
  gold?: boolean;
  /** The screen it opens answers with AI (its answers carry the AI mark and Report there). */
  ai: boolean;
}

/**
 * "Order your way" (the mockup, right under the notices): the handwritten list is the featured
 * tile (the store team reads it and always calls before packing, 0121), then Paste any text, Talk
 * to us (only while voice ordering is on) and Find by photo (only while Lens or photo search is on).
 */
export function OrderYourWay() {
  const s = useStyles();
  const { colors: c } = useTheme();
  const listAi = useAiFeature("list_to_cart");
  const voice = useAiFeature("voice_order");
  const lensOn = useAiFeature("lens_search");
  const photoOn = useAiFeature("photo_search");
  const lens = lensOn || photoOn;
  // "Say Mira" only while the wake phrase is switched on (Account > Voice); otherwise the mic.
  const wake = useVoice((st) => st.wake);
  const ways: Way[] = [
    { key: "list", eyebrow: word("home.list"), title: word("home.pasteAnyText"), body: word("home.aMessageANote"), href: "/list", reason: word("home.logInToFill"), ai: listAi },
    ...(voice
      ? [{ key: "voice", eyebrow: word("home.voice"), title: word("common.talkToUs2"), body: wake ? word("home.tapTheMicOr") : word("home.tapTheMicAnd"), href: { pathname: "/assistant", params: { listen: "1" } }, reason: word("home.logInToTalk"), gold: true, ai: true } as Way]
      : []),
    ...(lens ? [{ key: "lens", eyebrow: word("common.lens"), title: word("common.findByPhoto2"), body: word("home.pointAtAnyPack"), href: { pathname: "/search", params: { lens: "1" } }, ai: true } as Way] : []),
  ];
  // Search (Lens) is open to visitors; the list and the assistant need an account.
  const open = (w: Way) => (w.reason ? openWithLogin(w.href, w.reason) : router.push(w.href));
  return (
    <View style={s.box}>
      <View style={s.head}>
        <Text style={s.title} accessibilityRole="header">{word("home.orderYourWay")}</Text>
      </View>
      <View style={s.featured}>
        <View style={s.paper} accessible={false}>
          {[0.9, 0.7, 0.8, 0.55, 0.75].map((w, i) => (
            <View key={i} style={[s.line, { width: `${w * 100}%` }]} />
          ))}
        </View>
        <View style={{ flex: 1 }}>
          <Text style={s.big}>{word("home.gotAHandwrittenList")}</Text>
          <Text style={s.body}>{word("home.justSnapItYour")}</Text>
          <View style={{ flexDirection: "row", marginTop: 8 }}>
            <Button
              title={word("common.snapYourList")}
              size="sm"
              left={<Ionicons name="camera-outline" size={16} color={c.onPrimary} />}
              onPress={() => openWithLogin("/photo-order", "Log in to send a photo of your list.")}
              accessibilityHint={word("home.opensTheCameraFor")}
            />
          </View>
        </View>
      </View>
      {ways.length ? (
        <View style={s.tiles}>
          {ways.map((w) => (
            <Pressable
              key={w.key}
              onPress={() => open(w)}
              style={({ pressed }) => [s.tile, w.gold ? s.gold : s.mint, pressed && { opacity: 0.85 }]}
              accessibilityRole="button"
              accessibilityLabel={`${w.title}. ${w.body}${w.ai ? word("home.usesAiYouCheck") : ""}`}
            >
              <View style={s.eyebrowRow}>
                <Text style={[s.eyebrow, w.gold && s.eyebrowGold]}>{w.eyebrow}</Text>
                {w.ai ? <AiBadge /> : null}
              </View>
              <Text style={[s.tileTitle, w.gold && s.tileTitleGold]}>{w.title}</Text>
              <Text style={[s.tileBody, w.gold && s.tileBodyGold]}>{w.body}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}
