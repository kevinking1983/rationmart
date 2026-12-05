import Ionicons from "@expo/vector-icons/Ionicons";
import { useState } from "react";
import { FlatList, Modal, Pressable, ScrollView, StyleSheet, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ProductImage } from "@/components/catalog/ProductImage";
import { Tag, Typography, type TagTone } from "@/components/ui";
import { makeStyles, useTheme } from "@/lib/theme";
import { word } from "@ration/shared/src/words";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    box: { backgroundColor: c.mint },
    top: { position: "absolute", left: 0, right: 0, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 12 },
    round: { width: t.fs(40), height: t.fs(40), borderRadius: 999, backgroundColor: c.card, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: c.line },
    dots: { position: "absolute", bottom: 12, left: 0, right: 0, flexDirection: "row", justifyContent: "center", gap: 5 },
    dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: c.line },
    dotOn: { width: 16, backgroundColor: c.primaryInk },
    veg: { position: "absolute", bottom: 10, right: 12, width: 18, height: 18, borderWidth: 2, borderRadius: 3, alignItems: "center", justifyContent: "center", backgroundColor: c.card },
    vegDot: { width: 8, height: 8, borderRadius: 4 },
    tag: { position: "absolute", left: 12, bottom: 10 },
    zoom: { flex: 1, backgroundColor: c.overlay, justifyContent: "center" },
    zoomClose: { position: "absolute", right: 16, width: 44, height: 44, borderRadius: 22, backgroundColor: c.card, alignItems: "center", justifyContent: "center" },
    count: { position: "absolute", left: 0, right: 0, alignItems: "center" },
    countText: { backgroundColor: c.card, paddingHorizontal: 10, paddingVertical: 3, borderRadius: 999, overflow: "hidden" },
  }),
);

/**
 * The product page's photos, the whole width (mockup screen 4): swipe sideways with dots for where
 * you are, the tag bottom-left (only a claim the data backs), the veg mark bottom-right, and the
 * page's round buttons over the top. Tap a photo to see it full screen (pinch to zoom where the
 * phone allows it).
 */
export function Gallery({ images, name, outOfStock, isVeg, tag, actions }: {
  images: string[];
  name: string;
  outOfStock?: boolean;
  isVeg: boolean | null;
  tag?: { label: string; tone?: TagTone } | null;
  /** The round buttons over the photo: back on the left, the rest on the right. */
  actions: { icon: React.ComponentProps<typeof Ionicons>["name"]; label: string; onPress: () => void; left?: boolean }[];
}) {
  const s = useStyles();
  const { colors: c } = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const height = Math.round(width * 0.86);
  const [index, setIndex] = useState(0);
  const [zoom, setZoom] = useState<number | null>(null);
  const list = images.length ? images : [null];
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => setIndex(Math.round(e.nativeEvent.contentOffset.x / width));
  const left = actions.filter((a) => a.left);
  const right = actions.filter((a) => !a.left);
  const button = (a: (typeof actions)[number]) => (
    <Pressable key={a.label} onPress={a.onPress} hitSlop={6} style={({ pressed }) => [s.round, pressed && { opacity: 0.85 }]} accessibilityRole="button" accessibilityLabel={a.label}>
      <Ionicons name={a.icon} size={20} color={c.ink} />
    </Pressable>
  );
  return (
    <View style={[s.box, { height: height + insets.top, paddingTop: insets.top }]}>
      <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false} onMomentumScrollEnd={onScroll}
        accessibilityLabel={list.length > 1 ? word("product.photosSwipeToSee", { name, length: list.length }) : name}>
        {list.map((uri, i) => (
          <Pressable key={uri ?? i} onPress={() => uri && setZoom(i)} disabled={!uri} accessibilityRole={uri ? "imagebutton" : undefined}
            accessibilityLabel={uri ? word("product.photoOfTapTo", { value: i + 1, length: list.length }) : undefined}>
            <ProductImage uri={uri} size={width} style={{ width, height, borderRadius: 0 }} outOfStock={outOfStock} />
          </Pressable>
        ))}
      </ScrollView>
      <View style={[s.top, { top: insets.top + 8 }]} pointerEvents="box-none">
        {left.map(button)}
        <View style={{ flex: 1 }} />
        {right.map(button)}
      </View>
      {tag && !outOfStock ? <View style={s.tag}><Tag label={tag.label} tone={tag.tone ?? "mint"} /></View> : null}
      {list.length > 1 ? (
        <View style={s.dots} importantForAccessibility="no-hide-descendants">
          {list.map((uri, i) => <View key={uri ?? i} style={[s.dot, i === index && s.dotOn]} />)}
        </View>
      ) : null}
      {isVeg != null ? (
        <View style={[s.veg, { borderColor: isVeg ? c.veg : c.nonVeg }]} accessible accessibilityLabel={isVeg ? word("common.vegetarian") : word("common.nonVegetarian")}>
          <View style={[s.vegDot, { backgroundColor: isVeg ? c.veg : c.nonVeg }]} />
        </View>
      ) : null}
      <Modal visible={zoom !== null} transparent animationType="fade" onRequestClose={() => setZoom(null)} statusBarTranslucent>
        <View style={s.zoom}>
          <FlatList
            horizontal
            pagingEnabled
            data={images}
            initialScrollIndex={zoom ?? 0}
            getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
            keyExtractor={(u) => u}
            showsHorizontalScrollIndicator={false}
            renderItem={({ item, index: i }) => (
              // iOS pinches inside a zoomable ScrollView; Android shows the photo the whole width.
              <ScrollView style={{ width }} maximumZoomScale={3} minimumZoomScale={1} centerContent contentContainerStyle={{ flexGrow: 1, justifyContent: "center" }}
                accessibilityLabel={word("common.photoOf", { value: i + 1, length: images.length })}>
                <ProductImage uri={item} size={width} style={{ borderRadius: 0 }} />
              </ScrollView>
            )}
          />
          {images.length > 1 ? (
            <View style={[s.count, { bottom: insets.bottom + 24 }]} pointerEvents="none">
              <Typography variant="caption" weight="bold" style={s.countText}>{word("product.swipeFor")}{images.length - 1}{word("common.more")}</Typography>
            </View>
          ) : null}
          <Pressable onPress={() => setZoom(null)} style={[s.zoomClose, { top: insets.top + 12 }]} accessibilityRole="button" accessibilityLabel={word("common.closeThePhoto")}>
            <Ionicons name="close" size={22} color={c.ink} />
          </Pressable>
        </View>
      </Modal>
    </View>
  );
}
