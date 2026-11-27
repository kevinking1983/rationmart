import Ionicons from "@expo/vector-icons/Ionicons";
import { router } from "expo-router";
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";

import { useAiFeature } from "@/lib/api/ai";
import { openWithLogin } from "@/lib/login";
import { makeStyles, useTheme } from "@/lib/theme";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    // Inset like the home header around it; a screen can pass its own `style`.
    wrap: { flexDirection: "row", alignItems: "center", gap: 8, marginHorizontal: 16, marginBottom: 12 },
    bar: { flex: 1, flexDirection: "row", alignItems: "center", gap: 8, minHeight: t.fs(46), paddingLeft: 12, paddingRight: 6, backgroundColor: c.card, borderRadius: 12 },
    placeholder: { flex: 1, color: c.muted, fontSize: t.fs(13), fontWeight: "500" },
    lens: { width: 34, height: 34, borderRadius: 10, backgroundColor: c.mint, alignItems: "center", justifyContent: "center" },
    mic: { width: t.fs(46), height: t.fs(46), borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: c.gold },
  }),
);

/**
 * "Search or ask" on the green header (opens the search screen, where a sentence goes to AI
 * search), with Lens inside it (find by photo) and the gold voice button beside it, each only
 * while its AI feature is open to this customer.
 */
export function SearchBar({ style }: { style?: StyleProp<ViewStyle> }) {
  const s = useStyles();
  const { colors: c } = useTheme();
  const voice = useAiFeature("voice_order");
  const lensOn = useAiFeature("lens_search");
  const photoOn = useAiFeature("photo_search");
  const lens = lensOn || photoOn;
  const smart = useAiFeature("smart_search");
  return (
    <View style={[s.wrap, style]}>
      <Pressable onPress={() => router.push("/search")} style={s.bar} accessibilityRole="search" accessibilityLabel={smart ? "Search or ask" : "Search for products"}>
        <Ionicons name="search" size={17} color={c.primaryInk} />
        <Text style={s.placeholder} numberOfLines={1}>{smart ? "Search or ask: “breakfast for 4”" : "Search for atta, milk, chips…"}</Text>
        {lens ? (
          <Pressable onPress={() => router.push({ pathname: "/search", params: { lens: "1" } })} hitSlop={6} style={s.lens} accessibilityRole="button" accessibilityLabel="Lens: find by photo">
            <Ionicons name="scan-outline" size={17} color={c.primaryInk} />
          </Pressable>
        ) : null}
      </Pressable>
      {voice ? (
        <Pressable
          onPress={() => openWithLogin({ pathname: "/assistant", params: { listen: "1" } }, "Log in to talk to RationMart.")}
          style={s.mic}
          accessibilityRole="button"
          accessibilityLabel="Speak your order"
          accessibilityHint="Opens the shopping assistant and listens"
        >
          <Ionicons name="mic-outline" size={20} color={c.onGold} />
        </Pressable>
      ) : null}
    </View>
  );
}
