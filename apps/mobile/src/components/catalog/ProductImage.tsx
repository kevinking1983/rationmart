import Ionicons from "@expo/vector-icons/Ionicons";
import { Image } from "expo-image";
import { useState } from "react";
import { StyleSheet, Text, View, type ImageStyle, type StyleProp } from "react-native";

import { makeStyles, useTheme } from "@/lib/theme";
import { word } from "@ration/shared/src/words";

interface Props {
  uri?: string | null;
  /** A square of this size; or `fill` to take the whole of its parent (a card's photo box). */
  size?: number;
  fill?: boolean;
  style?: StyleProp<ImageStyle>;
  /** Black and white with an "Out of stock" label: in the store's inventory, nothing to sell now. */
  outOfStock?: boolean;
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    faded: { opacity: 0.5 },
    outLabel: { position: "absolute", left: 0, right: 0, bottom: 6, alignItems: "center" },
    outText: { backgroundColor: "rgba(20,20,20,0.8)", color: "#fff", fontSize: 10, fontWeight: "700", letterSpacing: 0.5, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4, overflow: "hidden" },
    placeholder: { borderRadius: t.radius.button + 2, backgroundColor: c.mint, alignItems: "center", justifyContent: "center" },
  }),
);

/** Product photo with a mint placeholder (the mockup's) when the catalog has no image yet. */
export function ProductImage({ uri, size = 96, fill, style, outOfStock }: Props) {
  const s = useStyles();
  const { colors: c } = useTheme();
  // A photo link that stops loading shows the placeholder, not an empty box.
  const [failed, setFailed] = useState<string | null>(null);
  const box = fill ? StyleSheet.absoluteFill : { width: size, height: size };
  if (outOfStock) {
    return (
      <View style={[box, style]}>
        {/* grayscale where the platform supports it; the faded photo and the label work everywhere */}
        <View style={[StyleSheet.absoluteFill, s.faded, { filter: [{ grayscale: 1 }] }]}>
          <ProductImage uri={uri} fill />
        </View>
        <View style={s.outLabel}>
          <Text style={[s.outText, !fill && size < 90 && { fontSize: 8 }]}>{word("catalog.outOfStock")}</Text>
        </View>
      </View>
    );
  }
  if (!uri || failed === uri) {
    return (
      <View style={[s.placeholder, box, fill && { borderRadius: 0 }, style]}>
        <Ionicons name="basket-outline" size={fill ? 32 : size * 0.4} color={c.mintInk} />
      </View>
    );
  }
  return <Image source={{ uri }} style={[box, fill ? null : { borderRadius: 12 }, style]} contentFit="cover" transition={150} recyclingKey={uri} onError={() => setFailed(uri)} />;
}
