import * as SplashScreen from "expo-splash-screen";
import { setStatusBarStyle } from "expo-status-bar";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AccessibilityInfo, Animated, Easing, Image, Platform, Pressable, StyleSheet, View, useWindowDimensions } from "react-native";

import { COIN, GLYPH, LINE_OPACITY, Wordmark } from "@/components/BrandMark";
import { PIN_BOX, SCOOTER_BOX, SCOOTER_UNITS, stacked } from "@/lib/brandGeometry";
import { makeStyles, useTheme } from "@/lib/theme";

/**
 * The opening animation (the approved Open-Rider-Storyboard and preview-rider.html), about 0.9 s:
 * the coin stamps on deep green and shines once, the dotted route draws from beside it to the pin
 * while the scooter rides along, the speed lines flick, "Ready to ride" fades in, then the app.
 *
 * The rules on the storyboard:
 * - It starts from the phone's still start screen (the native splash, unchanged: the coin on deep
 *   green), which is hidden only once this first frame, drawn the same, is on screen.
 * - It never holds a ready app back: once the app is ready it goes straight to the app (if the
 *   animation is still running, it is cut short). If the animation ends first, its last frame waits.
 * - A tap skips it.
 * - Only on a fresh open: it lives in the root layout, which mounts once per start of the app
 *   (coming back from the background keeps the running app, so nothing plays).
 * - "Reduce motion" on the phone: nothing moves; the start screen fades into the app.
 * - React Native's own Animated only (no new packages); the coin is the image file, never changed.
 */

// The storyboard's timeline, in ms from the start.
const T = {
  startOut: 180,
  drop: [0, 60, 380, 460, 540],
  shine: [460, 610],
  draw: [450, 760],
  word: [480, 640],
  ride: [540, 600, 745],
  flick: [720, 750, 800],
  pin: [720, 770, 790],
  ready: [650, 860],
  end: 870,
};
const COIN_SIZE = 150;
// The native splash draws the coin at about 75 dp (splash-icon.png at 120 dp, the coin filling 62% of it).
const START_COIN = 75;

const native = Platform.OS !== "web";

/** CSS-style cubic-bezier easing (x1, y1, x2, y2), solved by bisection. */
function cubicBezier(x1: number, y1: number, x2: number, y2: number) {
  const at = (a: number, b: number, t: number) => 3 * a * t * (1 - t) ** 2 + 3 * b * t * t * (1 - t) + t ** 3;
  return (x: number) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (at(x1, x2, mid) < x) lo = mid;
      else hi = mid;
    }
    return at(y1, y2, (lo + hi) / 2);
  };
}
const drawEase = cubicBezier(0.45, 0.1, 0.35, 1);
const rideEase = cubicBezier(0.3, 0.6, 0.35, 1);

export function OpeningAnimation({ ready }: { ready: boolean }) {
  const s = useStyles();
  const { colors: c } = useTheme();
  const { width, height } = useWindowDimensions();
  const [done, setDone] = useState(false);
  const [reduce, setReduce] = useState<boolean | null>(null);
  const [clock] = useState(() => new Animated.Value(0));
  const [veil] = useState(() => new Animated.Value(1));
  // Where it is, without re-rendering: started playing, and leaving for the app.
  const flags = useRef({ started: false, leaving: false });
  const L = useMemo(() => stacked(COIN_SIZE), []);

  // Light status-bar icons on the deep green while it shows (the screens set their own afterwards).
  useEffect(() => {
    setStatusBarStyle("light");
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((r) => alive && setReduce(r))
      .catch(() => alive && setReduce(false));
    return () => {
      alive = false;
    };
  }, []);

  // Play once the phone said whether to reduce motion; the last frame waits if the app is not ready yet.
  useEffect(() => {
    if (reduce !== false || flags.current.started || flags.current.leaving) return;
    flags.current.started = true;
    Animated.timing(clock, { toValue: T.end, duration: T.end, easing: Easing.linear, useNativeDriver: native }).start();
  }, [reduce, clock]);

  // To the app: a short fade (a plain, slower one with reduce motion), then it is gone.
  const leave = useCallback(
    (slow: boolean) => {
      if (flags.current.leaving) return;
      flags.current.leaving = true;
      clock.stopAnimation();
      Animated.timing(veil, { toValue: 0, duration: slow ? 300 : 150, easing: Easing.out(Easing.quad), useNativeDriver: native }).start(() => setDone(true));
    },
    [clock, veil],
  );
  // The app is ready: straight to it, also mid-animation (it never holds a ready app back).
  useEffect(() => {
    if (ready && reduce !== null) leave(reduce);
  }, [ready, reduce, leave]);

  // A tap skips: to the app when it is ready, else to the last frame until it is.
  const skip = () => {
    if (ready) return leave(false);
    clock.stopAnimation();
    clock.setValue(T.end);
  };

  const parts = useMemo(() => {
    const at = (input: number[], output: number[]) => clock.interpolate({ inputRange: input, outputRange: output, extrapolate: "clamp" });
    const route = L.route!;
    // When the eased draw reaches each dot.
    const timeOf = (f: number) => {
      let lo = 0;
      let hi = 1;
      for (let i = 0; i < 20; i++) {
        const mid = (lo + hi) / 2;
        if (drawEase(mid) < f) lo = mid;
        else hi = mid;
      }
      return T.draw[0] + (T.draw[1] - T.draw[0]) * hi;
    };
    const dots = L.dots.map((d) => {
      const t = timeOf(d.f);
      return { ...d, opacity: at([t - 16, t], [0, LINE_OPACITY]) };
    });
    // The scooter's path while it rides: sampled positions, eased as on the storyboard.
    const times: number[] = [];
    const xs: number[] = [];
    const ys: number[] = [];
    const angs: string[] = [];
    for (let i = 0; i <= 16; i++) {
      const t = T.ride[0] + ((T.ride[2] - T.ride[0]) * i) / 16;
      const f = t <= T.ride[1] ? 0.44 + 0.05 * rideEase((t - T.ride[0]) / (T.ride[1] - T.ride[0])) : 0.49 + ((L as ReturnType<typeof stacked>).rest - 0.49) * rideEase((t - T.ride[1]) / (T.ride[2] - T.ride[1]));
      const p = route.at(f);
      times.push(t);
      xs.push(p.x);
      ys.push(p.y - 0.6);
      angs.push(`${p.ang.toFixed(2)}deg`);
    }
    const k = L.scooter.w / SCOOTER_UNITS;
    return {
      startOpacity: at([0, T.startOut], [1, 0]),
      coin: {
        opacity: at(T.drop.slice(0, 3), [0, 0.8, 1]),
        scale: at(T.drop, [2, 1.9, 0.9, 1.04, 1]),
        rotate: at(T.drop.slice(0, 4), [-160, -140, 4, 0]).interpolate({ inputRange: [-360, 360], outputRange: ["-360deg", "360deg"] }),
      },
      shine: at(T.shine, [-COIN_SIZE * 0.9, COIN_SIZE * 0.9]),
      shineOpacity: at([T.shine[0] - 1, T.shine[0], T.shine[1], T.shine[1] + 1], [0, 1, 1, 0]),
      word: { opacity: at(T.word, [0, 1]), y: at(T.word, [4, 0]) },
      dots,
      scooter: {
        opacity: at(T.ride.slice(0, 2), [0, 1]),
        x: at(times, xs),
        y: at(times, ys),
        rotate: clock.interpolate({ inputRange: times, outputRange: angs, extrapolate: "clamp" }),
      },
      speed: { opacity: at(T.flick.slice(0, 2), [0, 1]), x: at(T.flick, [4 * k, -2 * k, 0]) },
      pin: { opacity: at([T.pin[0], T.pin[1]], [0, 1]), scale: at(T.pin, [0.4, 1.08, 1]) },
      ready: { opacity: at(T.ready, [0, 1]), y: at(T.ready, [8, 0]) },
    };
  }, [clock, L]);

  if (done) return null;

  // The coin sits a little above the middle (the storyboard), the lockup around it.
  const coinCentreY = height * 0.44;
  const box = { left: width / 2 - (L.coinAt.x + COIN_SIZE / 2), top: coinCentreY - (L.coinAt.y + COIN_SIZE / 2) };
  const k = L.scooter.w / SCOOTER_UNITS;
  const glyph = { position: "absolute" as const, left: SCOOTER_BOX.left * k, top: SCOOTER_BOX.top * k, width: SCOOTER_BOX.width * k, height: SCOOTER_BOX.height * k, tintColor: c.gold, opacity: LINE_OPACITY };
  const pin = L.pin!;
  const pk = pin.h / PIN_BOX.units;
  const moving = reduce === false;

  return (
    <Animated.View
      style={[StyleSheet.absoluteFill, s.screen, { opacity: veil }]}
      onLayout={() => void SplashScreen.hideAsync().catch(() => undefined)}
    >
      <Pressable style={StyleSheet.absoluteFill} onPress={skip} accessibilityRole="button" accessibilityLabel="RationMart Delivery. Ready to ride" accessibilityHint="Tap to skip to the app">
        {/* The still start screen's coin, as the phone showed it. */}
        <Animated.View style={[s.centre, { opacity: moving ? parts.startOpacity : 1 }]}>
          <Image source={COIN} style={{ width: START_COIN, height: START_COIN }} resizeMode="contain" />
        </Animated.View>
        {moving ? (
          <View style={[s.box, { left: box.left, top: box.top, width: L.W, height: L.H }]}>
            <Animated.View style={[StyleSheet.absoluteFill, { opacity: parts.word.opacity, transform: [{ translateY: parts.word.y }] }]}>
              <Wordmark L={L} name={c.onPrimary} sub={c.goldOnGreen} centred />
            </Animated.View>
            {parts.dots.map((d, i) => (
              <Animated.View key={i} style={[s.dot, { left: d.x - L.dot / 2, top: d.y - L.dot / 2, width: L.dot, height: L.dot, borderRadius: L.dot / 2, opacity: d.opacity }]} />
            ))}
            <Animated.Image
              source={GLYPH.pin}
              resizeMode="stretch"
              style={{
                position: "absolute",
                left: pin.x + PIN_BOX.left * pk,
                top: pin.y + PIN_BOX.top * pk,
                width: PIN_BOX.width * pk,
                height: PIN_BOX.height * pk,
                tintColor: c.gold,
                opacity: Animated.multiply(parts.pin.opacity, LINE_OPACITY),
                transformOrigin: "50% 92%",
                transform: [{ scale: parts.pin.scale }],
              }}
            />
            <Animated.View style={[s.origin, { opacity: parts.scooter.opacity, transform: [{ translateX: parts.scooter.x }, { translateY: parts.scooter.y }, { rotate: parts.scooter.rotate }] }]}>
              <Animated.Image source={GLYPH.speed} resizeMode="stretch" style={[glyph, { opacity: Animated.multiply(parts.speed.opacity, LINE_OPACITY), transform: [{ translateX: parts.speed.x }] }]} />
              <Image source={GLYPH.scooter} resizeMode="stretch" style={glyph} />
            </Animated.View>
            <Animated.View
              style={[s.coin, { left: L.coinAt.x, top: L.coinAt.y, opacity: parts.coin.opacity, transform: [{ scale: parts.coin.scale }, { rotate: parts.coin.rotate }] }]}
            >
              <Image source={COIN} style={s.coinImage} resizeMode="contain" />
              {/* A light passing over the coin once: soft bands, clipped to the coin, never a change to it. */}
              <Animated.View style={[s.shineClip, { opacity: parts.shineOpacity }]} pointerEvents="none">
                <Animated.View style={[s.shine, { transform: [{ translateX: parts.shine }, { rotate: "15deg" }] }]}>
                  {[0.12, 0.28, 0.45, 0.28, 0.12].map((o, i) => (
                    <View key={i} style={[s.band, { opacity: o }]} />
                  ))}
                </Animated.View>
              </Animated.View>
            </Animated.View>
          </View>
        ) : null}
        {moving ? (
          <Animated.Text style={[s.ready, { top: box.top + L.H + 18, opacity: parts.ready.opacity, transform: [{ translateY: parts.ready.y }] }]} allowFontScaling={false}>
            Ready to ride
          </Animated.Text>
        ) : null}
      </Pressable>
    </Animated.View>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    // Above everything, the same deep green as the phone's start screen.
    screen: { backgroundColor: c.primaryDark, zIndex: 1000, elevation: 1000 },
    centre: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, alignItems: "center", justifyContent: "center" },
    box: { position: "absolute" },
    dot: { position: "absolute", backgroundColor: c.gold },
    origin: { position: "absolute", left: 0, top: 0, width: 0, height: 0 },
    coin: { position: "absolute", width: COIN_SIZE, height: COIN_SIZE },
    coinImage: { width: COIN_SIZE, height: COIN_SIZE },
    shineClip: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, borderRadius: COIN_SIZE / 2, overflow: "hidden" },
    shine: { position: "absolute", top: -COIN_SIZE * 0.2, left: COIN_SIZE / 2 - 30, height: COIN_SIZE * 1.4, width: 60, flexDirection: "row" },
    band: { flex: 1, backgroundColor: c.cream },
    ready: { position: "absolute", left: 0, right: 0, textAlign: "center", color: c.onPrimary, fontSize: 30, fontWeight: "900" },
  }),
);
