import Ionicons from "@expo/vector-icons/Ionicons";
import { useRef, useState } from "react";
import { Dimensions, Pressable, StyleSheet, Text, View, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import { create } from "zustand";

import { makeStyles, useTheme } from "@/lib/theme";
import { word } from "@ration/shared/src/words";

/**
 * Photos below the first screen load as the customer scrolls (home build): each block draws its
 * cards (and so asks for their photos) once the scroll comes within a screen of it. The scroll
 * position lives in a small store so only the blocks that change draw again.
 */
const useScroll = create<{ y: number; height: number; up: boolean }>(() => ({
  y: 0,
  height: Dimensions.get("window").height,
  up: false,
}));

/** Home's ScrollView reports here (scrollEventThrottle around 100). */
export const onHomeScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
  const { y: prev, up, height } = useScroll.getState();
  const y = e.nativeEvent.contentOffset.y;
  useScroll.setState({ y, height: e.nativeEvent.layoutMeasurement.height || height, up: y < prev - 4 ? true : y > prev + 4 ? false : up });
};
export const resetHomeScroll = () => useScroll.setState({ y: 0, up: false });

/** Draws its children once the scroll comes within a screen of it (and keeps them). */
export function LazyBlock({ children, placeholder = 240 }: { children: React.ReactNode; placeholder?: number }) {
  const ref = useRef<React.ComponentRef<typeof View>>(null);
  // Where the block sits on the page: its place on screen when measured, plus the scroll then.
  const [top, setTop] = useState<number | null>(null);
  const near = useScroll((s) => top !== null && top <= s.y + s.height * 2);
  // Once near, it stays drawn (set while drawing: React's way to keep state that follows a value).
  const [shown, setShown] = useState(false);
  if (near && !shown) setShown(true);
  const measure = () => ref.current?.measureInWindow((_x: number, wy: number) => setTop(wy + useScroll.getState().y));
  return (
    <View ref={ref} onLayout={shown ? undefined : measure} style={shown ? undefined : { minHeight: placeholder }}>
      {shown ? children : null}
    </View>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    slot: { position: "absolute", left: 0, right: 0, alignItems: "center" },
    pill: {
      flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: c.card, borderWidth: 1, borderColor: c.line, borderRadius: t.radius.pill,
      paddingHorizontal: 14, minHeight: t.fs(36), shadowColor: c.shadow, shadowOpacity: 0.18, shadowRadius: 8, shadowOffset: { width: 0, height: 4 }, elevation: 4,
    },
    text: { fontSize: t.fs(13), fontWeight: "700", color: c.ink },
  }),
);

/** The floating Back to top pill: while scrolling back up, after the first two screens. */
export function BackToTopPill({ top, onPress }: { top: number; onPress: () => void }) {
  const s = useStyles();
  const { colors: c } = useTheme();
  const show = useScroll((st) => st.up && st.y > st.height * 2);
  if (!show) return null;
  return (
    <View style={[s.slot, { top }]} pointerEvents="box-none">
      <Pressable onPress={onPress} style={({ pressed }) => [s.pill, pressed && { opacity: 0.85 }]} accessibilityRole="button" accessibilityLabel={word("home.backToTop")}>
        <Ionicons name="arrow-up" size={14} color={c.ink} />
        <Text style={s.text}>{word("home.backToTop")}</Text>
      </Pressable>
    </View>
  );
}
