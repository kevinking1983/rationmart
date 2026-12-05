import { brandMark, COMPANY, lightColors } from "@ration/shared";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Animated, Easing, Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { word } from "@ration/shared/src/words";

/**
 * The opening animation (login build; mockup Open-Customer-Storyboard, working preview
 * preview-customer.html). Right after the phone's still start screen (the same deep green and coin,
 * so the hand-over is invisible): the ration slip unrolls, "Daily needs in minutes. Monthly ration
 * in two days." write themselves, the trademark coin stamps on and a gold shine passes over it (light
 * over the coin: the image itself is never changed), then everything folds away as Home appears.
 *
 * The rules: about 1.5 s; it ends as soon as the app is ready (if the app is still loading at the
 * end, the slip waits and folds the moment it is); a tap skips it; only on a fresh open (once per
 * start of the app, never when coming back from another app); "reduce motion" gives a plain fade;
 * React Native's own Animated only. The native still start screen is unchanged (it changes with the
 * next Play Store version).
 *
 * The slip and the coin are the brand's own paper and seal, the same in Light and Dark: they use the
 * light palette's values (tokens, never hand-written colours).
 */

/** Once per start of the app: a remount (the app reopened without a restart) does not play it again. */
let played = false;

const P = lightColors;
const COIN = require("../../assets/images/logo.png");
const START = require("../../assets/images/splash-icon.png");

// The timeline in milliseconds (the preview's keyframes).
const PLAYED_TO = 1300; // the slip is complete; it folds from here once the app is ready
const END = 1500;

export function OpeningAnimation({ ready }: { ready: boolean }) {
  const [show] = useState(() => !played);
  const [done, setDone] = useState(false);
  const [reduce, setReduce] = useState<boolean | null>(null);
  const [t] = useState(() => new Animated.Value(0));
  const [fade] = useState(() => new Animated.Value(1));
  const phase = useRef<"wait" | "play" | "hold" | "fold">("wait");
  const readyRef = useRef(ready);
  const { width: W, height: H } = useWindowDimensions();

  useEffect(() => {
    played = true;
    let gone = false;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((on) => !gone && setReduce(on))
      .catch(() => !gone && setReduce(false));
    return () => {
      gone = true;
    };
  }, []);

  const finish = () => setDone(true);

  // The end: the slip folds away (or, with reduce motion, everything fades), only once the app is ready.
  const maybeEnd = () => {
    if (!readyRef.current || phase.current !== "hold") return;
    phase.current = "fold";
    if (reduce) Animated.timing(fade, { toValue: 0, duration: 400, easing: Easing.linear, useNativeDriver: true }).start(finish);
    else Animated.timing(t, { toValue: END, duration: END - PLAYED_TO, easing: Easing.bezier(0.5, 0, 0.2, 1), useNativeDriver: true }).start(finish);
  };

  useEffect(() => {
    if (!show || reduce === null || phase.current !== "wait") return;
    if (reduce) {
      phase.current = "hold";
      maybeEnd();
      return;
    }
    phase.current = "play";
    Animated.timing(t, { toValue: PLAYED_TO, duration: PLAYED_TO, easing: Easing.linear, useNativeDriver: true }).start(({ finished }) => {
      if (!finished || phase.current !== "play") return;
      phase.current = "hold";
      maybeEnd();
    });
    // maybeEnd reads refs only; it runs again when ready changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show, reduce]);

  useEffect(() => {
    readyRef.current = ready;
    maybeEnd();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  // A tap skips: straight to the complete slip, which folds as soon as the app is ready.
  const skip = () => {
    if (phase.current === "play") {
      phase.current = "hold";
      t.stopAnimation();
      t.setValue(PLAYED_TO);
    } else if (phase.current === "wait") {
      phase.current = "hold";
      t.setValue(PLAYED_TO);
    }
    maybeEnd();
  };

  if (!show || done) return null;

  const at = <T extends number | string>(input: number[], output: T[]) => t.interpolate<T>({ inputRange: input, outputRange: output, extrapolate: "clamp" });

  // Sizes from the screen (the preview's 370 x 824 phone).
  const slipLeft = 20;
  const slipW = W - slipLeft * 2;
  const slipH = Math.min(372, Math.round(H * 0.45));
  const slipTop = Math.round(H * 0.18);
  const innerW = slipW - 36;
  const lineSize = Math.min(41, Math.floor(innerW / 7.4));
  const coinSize = Math.min(74, Math.round(slipW * 0.21));

  const rootOpacity = reduce ? fade : at([PLAYED_TO, END], [1, 0]);
  const reveal = (from: number, to: number) => ({ transform: [{ translateX: at([from, to], [0, innerW]) }] });

  return (
    <Animated.View
      style={[StyleSheet.absoluteFill, styles.root, { opacity: rootOpacity }]}
      // The first frame matches the still start screen, so the phone's own can go now.
      onLayout={() => void SplashScreen.hideAsync().catch(() => undefined)}
    >
      <StatusBar style="light" />
      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={skip}
        accessibilityRole="button"
        accessibilityLabel={word("common.rationmartDailyNeedsIn")}
        accessibilityHint={word("openingAnimation.tapToSkip")}
      >
        {/* The still start screen's coin, where the phone left it; it fades as the slip unrolls. */}
        <Animated.Image source={START} style={[styles.start, { left: (W - 200) / 2, top: (H - 200) / 2, opacity: reduce ? 1 : at([0, 220], [1, 0]) }]} />

        {reduce ? null : (
          <Animated.View
            style={[
              StyleSheet.absoluteFill,
              { opacity: at([PLAYED_TO, END], [1, 0]), transform: [{ translateY: at([PLAYED_TO, END], [0, -40]) }, { scale: at([PLAYED_TO, END], [1, 0.12]) }] },
            ]}
          >
            <View style={[styles.slipWrap, { left: slipLeft, width: slipW, top: slipTop, height: slipH }]}>
              <View style={[styles.slip, { height: slipH }]}>
                <Text style={styles.eyebrow}>{word("common.yourNeighbourhoodRation")}</Text>
                <View style={styles.lines}>
                  <Line text={word("common.dailyNeeds")} size={lineSize} color={P.primaryInk} cover={reveal(400, 560)} />
                  <Line text={word("common.inMinutes")} size={lineSize} color={P.primaryInk} italic cover={reveal(560, 720)} />
                  {/* The gold stroke under the first promise draws itself. */}
                  <View style={[styles.underlineTrack, { width: Math.min(200, innerW * 0.68) }]}>
                    <Animated.View style={[styles.underline, { transform: [{ translateX: at([700, 820], [-Math.min(200, innerW * 0.68), 0]) }] }]} />
                  </View>
                  <Line text={word("common.monthlyRation")} size={lineSize} color={P.goldInk} cover={reveal(760, 910)} />
                  <Line text={word("common.inTwoDays")} size={lineSize} color={P.goldInk} italic cover={reveal(910, 1050)} />
                </View>
                <View style={styles.made}>
                  <Text style={styles.madeBrand}>{brandMark(COMPANY)}</Text>
                  <Text style={styles.madeLine}>{word("common.madeWithCareIn")}</Text>
                </View>
                {/* The coin stamps on, then a shine passes over it as light. */}
                <Animated.View
                  style={[
                    styles.stamp,
                    {
                      width: coinSize,
                      height: coinSize,
                      opacity: at([1000, 1020], [0, 1]),
                      transform: [
                        { translateX: at([1000, 1020, 1180], [-60, -50, 0]) },
                        { translateY: at([1000, 1020, 1180], [-260, -220, 0]) },
                        { scale: at([1000, 1020, 1180, 1240, 1290], [2.4, 2.2, 0.9, 1.07, 1]) },
                        { rotate: at([1000, 1020, 1180, 1240], ["-200deg", "-170deg", "6deg", "1.2deg"]) },
                      ],
                    },
                  ]}
                >
                  <Animated.Image source={COIN} style={{ width: coinSize, height: coinSize }} accessibilityIgnoresInvertColors />
                  <View style={[styles.shineClip, { borderRadius: coinSize / 2 }]} pointerEvents="none">
                    <Animated.View
                      style={[
                        styles.shine,
                        {
                          width: coinSize * 0.35,
                          height: coinSize * 1.6,
                          top: -coinSize * 0.3,
                          opacity: at([1180, 1195, 1320, 1335], [0, 0.75, 0.75, 0]),
                          transform: [{ translateX: at([1180, 1335], [-coinSize * 0.6, coinSize * 1.2]) }, { rotate: "15deg" }],
                        },
                      ]}
                    />
                  </View>
                </Animated.View>
              </View>
              {/* The paper still rolled up: covered here, uncovered from the top as the roll goes down. */}
              <Animated.View style={[styles.cover, { height: slipH, transform: [{ translateY: at([0, 450], [0, slipH]) }] }]} />
            </View>
            <Animated.View
              style={[
                styles.roll,
                { left: slipLeft - 6, width: slipW + 12, top: slipTop - 12, opacity: at([450, 520], [1, 0]), transform: [{ translateY: at([0, 450], [0, slipH]) }] },
              ]}
            />
          </Animated.View>
        )}
      </Pressable>
    </Animated.View>
  );
}

/** One line of the slip, written left to right: a cover of paper slides off it. */
function Line({ text, size, color, italic, cover }: { text: string; size: number; color: string; italic?: boolean; cover: object }) {
  return (
    <View style={styles.line}>
      <Text numberOfLines={1} adjustsFontSizeToFit style={{ fontSize: size, lineHeight: size * 1.05, color, fontWeight: italic ? "800" : "900", fontStyle: italic ? "italic" : "normal", letterSpacing: -0.5 }}>
        {text}
      </Text>
      <Animated.View style={[styles.lineCover, cover]} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { backgroundColor: P.primaryDark, zIndex: 1000, elevation: 1000 },
  start: { position: "absolute", width: 200, height: 200 },
  slipWrap: { position: "absolute", overflow: "hidden", transform: [{ rotate: "-1.2deg" }] },
  slip: {
    backgroundColor: P.page,
    borderTopWidth: 3,
    borderStyle: "dashed",
    borderColor: P.gold,
    borderTopLeftRadius: 6,
    borderTopRightRadius: 6,
    borderBottomLeftRadius: 18,
    borderBottomRightRadius: 18,
    paddingTop: 22,
    paddingHorizontal: 18,
  },
  eyebrow: { fontSize: 10, fontWeight: "800", letterSpacing: 2.2, color: P.goldInk },
  lines: { marginTop: 12 },
  line: { overflow: "hidden", alignSelf: "stretch" },
  lineCover: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, backgroundColor: P.page },
  underlineTrack: { height: 6, marginTop: 2, marginBottom: 8, marginLeft: 4, overflow: "hidden", borderRadius: 3 },
  underline: { flex: 1, backgroundColor: P.gold, borderRadius: 3 },
  made: { position: "absolute", left: 18, bottom: 18 },
  madeBrand: { color: P.primaryInk, fontSize: 14, fontWeight: "800" },
  madeLine: { color: P.muted, fontSize: 11, lineHeight: 16 },
  stamp: { position: "absolute", right: 16, bottom: 14 },
  shineClip: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, overflow: "hidden" },
  shine: { position: "absolute", left: 0, backgroundColor: P.cream },
  cover: { position: "absolute", left: 0, right: 0, top: 0, backgroundColor: P.primaryDark },
  roll: {
    position: "absolute",
    height: 24,
    borderRadius: 12,
    backgroundColor: P.cream,
    borderTopWidth: 2,
    borderBottomWidth: 3,
    borderColor: P.gold,
    shadowColor: P.shadow,
    shadowOpacity: 0.35,
    shadowRadius: 7,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
});
