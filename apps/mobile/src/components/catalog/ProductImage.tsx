import Ionicons from "@expo/vector-icons/Ionicons";
import { Image } from "expo-image";
import { useState } from "react";
import { StyleSheet, Text, View, type ImageStyle, type StyleProp } from "react-native";

import { colors, radius } from "@/constants/theme";

interface Props {
  uri?: string | null;
  size?: number;
  style?: StyleProp<ImageStyle>;
  /** Black and white with an "Out of stock" label: in the store's inventory, nothing to sell now. */
  outOfStock?: boolean;
}

/** Product photo with a brand-tinted placeholder when the catalog has no image yet. */
export function ProductImage({ uri, size = 96, style, outOfStock }: Props) {
  // A photo link that stops loading shows the placeholder, not an empty box.
  const [failed, setFailed] = useState<string | null>(null);
  if (outOfStock) {
    return (
      <View style={[{ width: size, height: size }, style]}>
        {/* grayscale where the platform supports it; the faded photo and the label work everywhere */}
        <View style={[styles.faded, { filter: [{ grayscale: 1 }] }]}>
          <ProductImage uri={uri} size={size} />
        </View>
        <View style={styles.outLabel}>
          <Text style={[styles.outText, size < 90 && { fontSize: 8 }]}>OUT OF STOCK</Text>
        </View>
      </View>
    );
  }
  if (!uri || failed === uri) {
    return (
      <View style={[styles.placeholder, { width: size, height: size }, style]}>
        <Ionicons name="basket-outline" size={size * 0.4} color={colors.primaryLight} />
      </View>
    );
  }
  return <Image source={{ uri }} style={[{ width: size, height: size, borderRadius: radius.md }, style]} contentFit="cover" transition={150} recyclingKey={uri} onError={() => setFailed(uri)} />;
}

const styles = StyleSheet.create({
  faded: { opacity: 0.5 },
  outLabel: { position: "absolute", left: 0, right: 0, bottom: 6, alignItems: "center" },
  outText: { backgroundColor: "rgba(20,20,20,0.8)", color: "#fff", fontSize: 10, fontWeight: "700", letterSpacing: 0.5, paddingHorizontal: 6, paddingVertical: 2, borderRadius: radius.xs, overflow: "hidden" },
  placeholder: { borderRadius: radius.md, backgroundColor: colors.primaryTint, alignItems: "center", justifyContent: "center" },
});
