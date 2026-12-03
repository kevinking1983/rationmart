import { Image } from "expo-image";
import { StyleSheet, Text, View } from "react-native";

import { Typography } from "@/components/ui";
import { makeStyles } from "@/lib/theme";

import { guessText, nameOf, type WorkLine } from "./photoLines";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    row: { flexDirection: "row", gap: 12 },
    photo: { width: t.fs(96), height: t.fs(128), borderRadius: t.radius.card, backgroundColor: c.cream, overflow: "hidden" },
    line: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: 8, paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: c.lineSoft },
    written: { flexShrink: 1, fontSize: t.fs(13), color: c.ink },
    gone: { textDecorationLine: "line-through", color: c.muted },
    guess: { fontSize: t.fs(13), fontWeight: "800", color: c.goldInk, textAlign: "right" },
    sure: { color: c.mintInk },
  }),
);

/**
 * "Is this what you wanted?" (mockup screen 2): each line as written beside the AI's soft guess,
 * gold and with a question mark ("Toor dal?"), "Looks right" only where it is sure. Never final: the
 * store reads the list and calls, or the customer fixes it.
 */
export function ListGuesses({ lines, photoUri, max = 12 }: { lines: WorkLine[]; photoUri: string | null; max?: number }) {
  const s = useStyles();
  const shown = lines.slice(0, max);
  return (
    <View style={s.row}>
      {photoUri ? (
        <View style={s.photo}>
          <Image source={{ uri: photoUri }} cachePolicy="memory" style={StyleSheet.absoluteFill} contentFit="cover" accessibilityLabel="Your list photo" />
        </View>
      ) : null}
      <View style={{ flex: 1, gap: 2 }}>
        <Typography variant="heading" weight="heavy" accessibilityRole="header">Is this what you wanted?</Typography>
        <Typography variant="caption" tone="muted">Handwriting can be tricky, so these are only our best guesses.</Typography>
        <View style={{ marginTop: 6 }}>
          {shown.map((l) => (
            <View key={l.n} style={s.line} accessible accessibilityLabel={`${l.written || "A line we could not read"}: ${guessText(l)}${nameOf(l) && l.sure === "clear" ? `, ${nameOf(l)}` : ""}`}>
              <Text style={[s.written, l.removed && s.gone]} numberOfLines={1}>{l.written || "…"}{l.productId && l.packs > 1 ? ` × ${l.packs}` : ""}</Text>
              <Text style={[s.guess, l.sure === "clear" && s.sure]} numberOfLines={1}>{l.removed ? "Left out" : guessText(l)}</Text>
            </View>
          ))}
          {lines.length > shown.length ? <Typography variant="caption" tone="muted" style={{ marginTop: 4 }}>And {lines.length - shown.length} more</Typography> : null}
        </View>
      </View>
    </View>
  );
}
