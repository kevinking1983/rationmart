import { useMemo } from "react";
import { Image, StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";

import { PIN_BOX, SCOOTER_BOX, SCOOTER_UNITS, horizontal, iconOnly, stacked, type Lockup } from "@/lib/brandGeometry";
import { useTheme } from "@/lib/theme";

// The trademark coin (the same file as apps/mobile/assets/images/logo.png): shown as it is, never
// recoloured, cropped, stretched or covered.
export const COIN = require("../../assets/images/logo.png");
// The thin line-art beside it, white in the files and tinted here (gold on green, darker gold on light).
export const GLYPH = {
  scooter: require("../../assets/images/brand/scooter.png"),
  speed: require("../../assets/images/brand/speed.png"),
  pin: require("../../assets/images/brand/pin.png"),
};
/** The symbols stay dry: thin and at about two thirds strength. */
export const LINE_OPACITY = 0.66;

export type BrandVariant = "horizontal" | "stacked" | "icon";

/** The geometry per version and size (pure, so built once per size). */
export function lockupFor(variant: BrandVariant, coin: number): Lockup {
  return variant === "stacked" ? stacked(coin) : variant === "icon" ? iconOnly(coin) : horizontal(coin);
}

/**
 * The delivery app's brand mark, "RationMart DELIVERY" (the approved mockups): the coin, the wordmark,
 * and a dotted route with a scooter and a pin beside it, all outside the coin's clear space.
 * - `horizontal`: the top bars (coin 32 to 40)
 * - `stacked`: login, Not a partner, the location notice (coin 64 to 96)
 * - `icon`: the coin and a tiny scooter, for small places (coin 32, never smaller)
 * `onDark` for the deep green bars (white and gold); otherwise green and dark gold on the light page.
 */
export function BrandMark({ variant = "horizontal", coin, onDark = true, style }: { variant?: BrandVariant; coin?: number; onDark?: boolean; style?: StyleProp<ViewStyle> }) {
  const size = Math.max(32, coin ?? (variant === "stacked" ? 72 : 32));
  const L = useMemo(() => lockupFor(variant, size), [variant, size]);
  const { colors: c } = useTheme();
  const line = onDark ? c.gold : c.goldInk;
  const name = onDark ? c.onPrimary : c.primaryInk;
  const sub = onDark ? c.goldOnGreen : c.goldInk;
  return (
    <View style={[{ width: L.W, height: L.H }, style]} accessible accessibilityRole="image" accessibilityLabel="RationMart Delivery">
      {L.wordmark ? <Wordmark L={L} name={name} sub={sub} centred={variant === "stacked"} /> : null}
      <RouteDots L={L} color={line} />
      <Scooter at={L.scooter} color={line} speed={L.scooter.speed} />
      {L.pin ? <Pin at={L.pin} color={line} /> : null}
      <Image source={COIN} style={{ position: "absolute", left: L.coinAt.x, top: L.coinAt.y, width: L.coin, height: L.coin }} resizeMode="contain" />
    </View>
  );
}

/** "RationMart" over "DELIVERY", fitted into the widths the mockups give them. */
export function Wordmark({ L, name, sub, centred, style }: { L: Lockup; name: string; sub: string; centred: boolean; style?: StyleProp<ViewStyle> }) {
  const w = L.wordmark!;
  // Place each line by its baseline (about 0.93 of the size below the line's top in the phone's font).
  const line = (text: string, y: number, fs: number, width: number, color: string, spacing: number) => (
    <Text
      key={text}
      numberOfLines={1}
      adjustsFontSizeToFit
      allowFontScaling={false}
      style={[
        s.word,
        {
          top: y - fs * 1.03,
          left: centred ? w.x - width / 2 - 8 : w.x,
          width: width + (centred ? 16 : 8),
          fontSize: fs,
          lineHeight: fs * 1.2,
          color,
          letterSpacing: spacing,
          textAlign: centred ? "center" : "left",
        },
      ]}
    >
      {text}
    </Text>
  );
  return (
    <View style={[StyleSheet.absoluteFill, style]} pointerEvents="none">
      {line("RationMart", w.y1, w.fs1, w.tw1, name, 0)}
      {line("DELIVERY", w.y2, w.fs2, w.tw2, sub, w.fs2 * 0.32)}
    </View>
  );
}

/** The route's round dots. */
export function RouteDots({ L, color }: { L: Lockup; color: string }) {
  const d = L.dot;
  return (
    <>
      {L.dots.map((p, i) => (
        <View key={i} style={{ position: "absolute", left: p.x - d / 2, top: p.y - d / 2, width: d, height: d, borderRadius: d / 2, backgroundColor: color, opacity: LINE_OPACITY }} />
      ))}
    </>
  );
}

/** The scooter (with its speed lines) standing on a point of the route, turned with it. */
export function Scooter({ at, color, speed }: { at: Lockup["scooter"]; color: string; speed: boolean }) {
  const k = at.w / SCOOTER_UNITS;
  const box = { position: "absolute" as const, left: SCOOTER_BOX.left * k, top: SCOOTER_BOX.top * k, width: SCOOTER_BOX.width * k, height: SCOOTER_BOX.height * k, tintColor: color, opacity: LINE_OPACITY };
  return (
    <View style={{ position: "absolute", left: at.x, top: at.y, width: 0, height: 0, transform: [{ rotate: `${at.ang}deg` }] }}>
      {speed ? <Image source={GLYPH.speed} style={box} resizeMode="stretch" /> : null}
      <Image source={GLYPH.scooter} style={box} resizeMode="stretch" />
    </View>
  );
}

/** The map pin whose head is a clock face (the 10-minute promise); (x, y) is its tip. */
export function Pin({ at, color }: { at: NonNullable<Lockup["pin"]>; color: string }) {
  const k = at.h / PIN_BOX.units;
  return (
    <Image
      source={GLYPH.pin}
      resizeMode="stretch"
      style={{ position: "absolute", left: at.x + PIN_BOX.left * k, top: at.y + PIN_BOX.top * k, width: PIN_BOX.width * k, height: PIN_BOX.height * k, tintColor: color, opacity: LINE_OPACITY }}
    />
  );
}

const s = StyleSheet.create({
  // System font at its heaviest: the wordmark is bold, as in the mockups. No colour here (theme only).
  word: { position: "absolute", fontWeight: "800", includeFontPadding: false },
});
