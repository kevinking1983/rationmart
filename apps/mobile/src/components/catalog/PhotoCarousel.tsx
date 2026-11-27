import { useState } from "react";
import { ScrollView, StyleSheet, View, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";

import { radius, spacing } from "@/constants/theme";
import { makeStyles } from "@/lib/theme";

import { ProductImage } from "./ProductImage";

/**
 * A product's photos (front, back with the label, size in hand), swiped sideways, with dots for
 * where you are. One photo (or none) shows as before.
 */
export function PhotoCarousel({ images, size, outOfStock, name }: { images: string[]; size: number; outOfStock?: boolean; name: string }) {
  const styles = useStyles();
  const [index, setIndex] = useState(0);
  if (images.length <= 1) return <ProductImage uri={images[0]} size={size} style={styles.single} outOfStock={outOfStock} />;
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => setIndex(Math.round(e.nativeEvent.contentOffset.x / size));
  return (
    <View style={{ alignSelf: "center", width: size }}>
      <ScrollView
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={onScroll}
        style={{ width: size, borderRadius: radius.xl }}
        accessibilityLabel={`${name}: ${images.length} photos, swipe to see more`}
      >
        {images.map((uri, i) => (
          <View key={uri} accessible accessibilityLabel={`Photo ${i + 1} of ${images.length}`}>
            <ProductImage uri={uri} size={size} style={{ borderRadius: radius.xl }} outOfStock={outOfStock} />
          </View>
        ))}
      </ScrollView>
      <View style={styles.dots} importantForAccessibility="no-hide-descendants">
        {images.map((uri, i) => <View key={uri} style={[styles.dot, i === index && styles.dotOn]} />)}
      </View>
    </View>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    single: { alignSelf: "center", borderRadius: radius.xl },
    dots: { flexDirection: "row", justifyContent: "center", gap: 6, marginTop: spacing.sm },
    dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: c.line },
    dotOn: { backgroundColor: c.primaryInk, width: 16 },
  }),
);
