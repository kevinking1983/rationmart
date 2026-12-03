import Ionicons from "@expo/vector-icons/Ionicons";
import { PICK_DAY_LINE } from "@ration/api";
import { useEffect } from "react";
import { StyleSheet, Text, View } from "react-native";

import { makeStyles, useTheme } from "@/lib/theme";
import { useListAddedNote } from "@/stores/firstList";
import { useLocation } from "@/stores/location";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    box: { marginTop: 12, padding: 12, borderRadius: 12, backgroundColor: c.mint, flexDirection: "row", gap: 8 },
    text: { fontSize: t.fs(13), lineHeight: t.fs(18), fontWeight: "700", color: c.primaryInk },
    sub: { fontSize: t.fs(12), lineHeight: t.fs(17), color: c.ink },
  }),
);

/**
 * firstlist build (0149): the cart's line after "Add all to the 2-day cart" (a message the customer waits for: what
 * went in, and what was out of stock, by name). Shown once: it goes when the cart closes.
 */
export function ListAddedNote() {
  const s = useStyles();
  const { colors: c } = useTheme();
  const lines = useListAddedNote((st) => st.lines);
  const clear = useListAddedNote((st) => st.set);
  const twoDay = useLocation((st) => st.section === "two_day");
  useEffect(() => () => clear(null), [clear]);
  if (!lines?.length) return null;
  return (
    <View style={s.box} accessibilityLiveRegion="polite">
      <Ionicons name="checkmark-circle" size={18} color={c.primaryInk} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={s.text}>{lines[0]}</Text>
        {lines.slice(1).map((l) => <Text key={l} style={s.sub}>{l}</Text>)}
        {twoDay ? <Text style={s.sub}>{PICK_DAY_LINE}</Text> : null}
      </View>
    </View>
  );
}
