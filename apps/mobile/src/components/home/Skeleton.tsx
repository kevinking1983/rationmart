import { StyleSheet, View } from "react-native";

import { makeStyles } from "@/lib/theme";
import { word } from "@ration/shared/src/words";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    wrap: { paddingHorizontal: 16, marginTop: 24, gap: 10 },
    title: { width: 150, height: t.fs(18), borderRadius: 6, backgroundColor: c.skeleton },
    sub: { width: 210, height: t.fs(11), borderRadius: 6, backgroundColor: c.skeleton, marginTop: -4 },
    row: { flexDirection: "row", gap: 10 },
    box: { borderRadius: t.radius.card, backgroundColor: c.skeleton },
  }),
);

/**
 * A row's loading placeholder, the size of the row it stands for (cards: three product cards;
 * tiles: two wide tiles), so the page does not jump when the row arrives.
 */
export function RowSkeleton({ kind = "cards" }: { kind?: "cards" | "tiles" | "card" }) {
  const s = useStyles();
  const boxes = kind === "cards" ? [0, 1, 2] : kind === "tiles" ? [0, 1] : [0];
  const size = kind === "cards" ? { flex: 1, height: 200 } : kind === "tiles" ? { width: 250, height: 150 } : { flex: 1, height: 120 };
  return (
    <View style={s.wrap} accessible accessibilityLabel={word("common.loading")}>
      <View style={s.title} />
      <View style={s.sub} />
      <View style={s.row}>
        {boxes.map((b) => (
          <View key={b} style={[s.box, size]} />
        ))}
      </View>
    </View>
  );
}
