import { SECTIONS, type Section } from "@ration/api";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { useSections } from "@/lib/api/sections";
import { selectionFeedback } from "@/lib/haptics";
import { makeStyles } from "@/lib/theme";
import { useLocation } from "@/stores/location";
import { word } from "@ration/shared/src/words";

/** The three ways to shop, as the mockup names them: what each is for, under its name. */
const LOOK: Record<Section, { title: string; sub: string }> = {
  ten_min: { title: word("common.n10Min"), sub: word("common.dailyNeeds") },
  two_day: { title: word("common.n2Day"), sub: word("common.monthlyBulk") },
  b2b: { title: word("common.business"), sub: word("common.forShopsGst") },
};

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    track: { flexDirection: "row", marginHorizontal: 16, marginTop: 4, padding: 3, borderRadius: 14, backgroundColor: "rgba(255,255,255,0.14)" },
    tab: { flex: 1, minHeight: t.touch, paddingVertical: 6, paddingHorizontal: 4, alignItems: "center", justifyContent: "center", borderRadius: 11 },
    on: { backgroundColor: c.card },
    title: { fontSize: t.fs(13), lineHeight: t.fs(17), fontWeight: "800", color: c.onPrimary },
    titleOn: { color: c.primaryInk },
    sub: { fontSize: t.fs(10), lineHeight: t.fs(13), fontWeight: "600", color: c.onPrimaryMuted },
    subOn: { color: c.primaryInk },
  }),
);

/**
 * 10 min · 2-day · Business on the green header (the SectionSwitcher's logic: switching keeps each
 * section's own cart; a section that is switched off says "Coming soon" under its name).
 */
export function SectionTabs() {
  const s = useStyles();
  const section = useLocation((st) => st.section);
  const setSection = useLocation((st) => st.setSection);
  const sections = useSections().data;
  return (
    <View style={s.track} accessibilityRole="tablist">
      {SECTIONS.map((key) => {
        const st = sections?.find((x) => x.channel === key);
        const on = key === section;
        const soon = !!st && !st.is_enabled;
        const sub = soon ? word("common.comingSoon") : LOOK[key].sub;
        return (
          <Pressable
            key={key}
            onPress={() => {
              if (on) return;
              selectionFeedback();
              setSection(key);
            }}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            accessibilityLabel={`${LOOK[key].title}, ${sub}`}
            style={({ pressed }) => [s.tab, on && s.on, pressed && !on && { opacity: 0.8 }]}
          >
            <Text style={[s.title, on && s.titleOn]} numberOfLines={1}>{LOOK[key].title}</Text>
            <Text style={[s.sub, on && s.subOn]} numberOfLines={1}>{sub}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}
