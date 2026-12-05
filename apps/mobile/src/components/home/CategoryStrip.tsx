import type { CategoryNode } from "@ration/api";
import { Image } from "expo-image";
import { router } from "expo-router";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { makeStyles } from "@/lib/theme";
import { word } from "@ration/shared/src/words";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    track: { paddingHorizontal: 10, gap: 2, marginTop: 10 },
    tab: { minWidth: t.fs(62), alignItems: "center", gap: 3, paddingTop: 6, paddingBottom: 8, paddingHorizontal: 4, borderBottomWidth: 3, borderBottomColor: "transparent" },
    on: { borderBottomColor: c.gold },
    icon: { width: t.fs(30), height: t.fs(30), borderRadius: 10, backgroundColor: "rgba(255,255,255,0.16)", alignItems: "center", justifyContent: "center", overflow: "hidden" },
    emoji: { fontSize: t.fs(15) },
    all: { fontSize: t.fs(9), fontWeight: "800", color: c.onPrimary },
    label: { fontSize: t.fs(10), fontWeight: "700", color: c.onPrimary, maxWidth: t.fs(76), textAlign: "center" },
    off: { opacity: 0.8 },
  }),
);

/**
 * The category tabs under the search bar (the mockup's strip): "All" is the home you are on; each
 * department opens its shelves. Its own photo when it has one, else its icon.
 */
export function CategoryStrip({ departments }: { departments: CategoryNode[] }) {
  const s = useStyles();
  if (departments.length < 2) return null;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.track} accessibilityRole="tablist">
      <View style={[s.tab, s.on]} accessible accessibilityRole="tab" accessibilityState={{ selected: true }} accessibilityLabel={word("home.allTheHomePage")}>
        <View style={s.icon}><Text style={s.all}>{word("common.all")}</Text></View>
        <Text style={s.label}>{word("common.all")}</Text>
      </View>
      {departments.map((d) => (
        <Pressable
          key={d.id}
          onPress={() => router.push({ pathname: "/category/[slug]", params: { slug: d.slug } })}
          accessibilityRole="tab"
          accessibilityState={{ selected: false }}
          accessibilityLabel={d.name}
          style={({ pressed }) => [s.tab, s.off, pressed && { opacity: 0.6 }]}
        >
          <View style={s.icon}>
            {d.image_url ? <Image source={{ uri: d.image_url }} style={StyleSheet.absoluteFill} contentFit="cover" /> : <Text style={s.emoji}>{d.icon ?? "🛍️"}</Text>}
          </View>
          <Text style={s.label} numberOfLines={1}>{d.name}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}
