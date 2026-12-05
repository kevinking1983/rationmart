import Ionicons from "@expo/vector-icons/Ionicons";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";

import { useAiFeature } from "@/lib/api/ai";
import { openWithLogin } from "@/lib/login";
import { makeStyles, useTheme } from "@/lib/theme";
import { word } from "@ration/shared/src/words";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    // Inset like the home header around it; a screen can pass its own `style`.
    wrap: { flexDirection: "row", alignItems: "center", gap: 8, marginHorizontal: 16, marginBottom: 12 },
    bar: { flex: 1, flexDirection: "row", alignItems: "center", gap: 8, minHeight: t.fs(46), paddingLeft: 12, paddingRight: 6, backgroundColor: c.card, borderRadius: 12 },
    placeholder: { flex: 1, color: c.muted, fontSize: t.fs(13), fontWeight: "500" },
    lens: { width: 34, height: 34, borderRadius: 10, backgroundColor: c.mint, alignItems: "center", justifyContent: "center" },
    mic: { width: t.fs(46), height: t.fs(46), borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: c.gold },
    // home build (0148): the List button beside the search.
    list: { flexDirection: "row", alignItems: "center", gap: 4, height: t.fs(46), paddingHorizontal: 12, borderRadius: 12, backgroundColor: c.card },
    listText: { fontSize: t.fs(13), fontWeight: "800", color: c.primaryInk },
  }),
);

/**
 * "Search or ask" on the green header (opens the search screen, where a sentence goes to AI
 * search), with Lens inside it (find by photo) and the gold voice button beside it, each only
 * while its AI feature is open to this customer.
 */
export function SearchBar({ style, hints, onList }: {
  style?: StyleProp<ViewStyle>;
  // home build (0148): Home's hint turns every few seconds (one shows the assistant), and the List button.
  hints?: string[];
  onList?: () => void;
}) {
  const s = useStyles();
  const { colors: c } = useTheme();
  const voice = useAiFeature("voice_order");
  const lensOn = useAiFeature("lens_search");
  const photoOn = useAiFeature("photo_search");
  const lens = lensOn || photoOn;
  const smart = useAiFeature("smart_search");
  // home build (0148): the assistant's hint only while smart search is open to this customer.
  const turn = (hints ?? []).filter((h) => smart || !h.startsWith("Ask for"));
  const [i, setI] = useState(0);
  useEffect(() => {
    if (turn.length < 2) return;
    const t = setInterval(() => setI((n) => n + 1), 3500);
    return () => clearInterval(t);
  }, [turn.length]);
  const hint = turn.length ? turn[i % turn.length] : smart ? word("common.searchOrAskBreakfast") : word("common.searchForAttaMilk");
  return (
    <View style={[s.wrap, style]}>
      <Pressable onPress={() => router.push("/search")} style={s.bar} accessibilityRole="search" accessibilityLabel={smart ? word("common.searchOrAsk") : word("common.searchForProducts")}>
        <Ionicons name="search" size={17} color={c.primaryInk} />
        <Text style={s.placeholder} numberOfLines={1}>{hint}</Text>
        {lens ? (
          <Pressable onPress={() => router.push({ pathname: "/search", params: { lens: "1" } })} hitSlop={6} style={s.lens} accessibilityRole="button" accessibilityLabel={word("catalog.lensFindByPhoto")}>
            <Ionicons name="scan-outline" size={17} color={c.primaryInk} />
          </Pressable>
        ) : null}
      </Pressable>
      {onList ? (
        <Pressable onPress={onList} style={s.list} accessibilityRole="button" accessibilityLabel={word("catalog.listOrderFromA")} accessibilityHint={word("catalog.sayItWriteIt")}>
          <Ionicons name="list" size={16} color={c.primaryInk} />
          <Text style={s.listText}>{word("catalog.list")}</Text>
        </Pressable>
      ) : null}
      {voice ? (
        <Pressable
          onPress={() => openWithLogin({ pathname: "/assistant", params: { listen: "1" } }, "Log in to talk to RationMart.")}
          style={s.mic}
          accessibilityRole="button"
          accessibilityLabel={word("common.speakYourOrder")}
          accessibilityHint={word("catalog.opensTheShoppingAssistant")}
        >
          <Ionicons name="mic-outline" size={20} color={c.onGold} />
        </Pressable>
      ) : null}
    </View>
  );
}
