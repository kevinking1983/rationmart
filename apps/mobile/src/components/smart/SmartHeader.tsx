import Ionicons from "@expo/vector-icons/Ionicons";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { goBack } from "@/lib/nav";
import { makeStyles, useTheme } from "@/lib/theme";
import { word } from "@ration/shared/src/words";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    bar: { flexDirection: "row", alignItems: "center", gap: 4, paddingLeft: 4, paddingRight: 12, minHeight: 52 },
    back: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
    title: { flex: 1, fontSize: t.fs(17), fontWeight: "800", color: c.ink },
  }),
);

/** A Smart ordering screen's plain header: back, the title, and anything on the right. */
export function SmartHeader({ title, right }: { title: string; right?: React.ReactNode }) {
  const s = useStyles();
  const { colors: c } = useTheme();
  return (
    <View style={s.bar}>
      <Pressable onPress={() => goBack()} hitSlop={8} style={s.back} accessibilityRole="button" accessibilityLabel={word("common.back")}>
        <Ionicons name="arrow-back" size={24} color={c.ink} />
      </Pressable>
      <Text style={s.title} numberOfLines={1} accessibilityRole="header">{title}</Text>
      {right}
    </View>
  );
}
