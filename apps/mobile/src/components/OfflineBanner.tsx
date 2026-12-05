import Ionicons from "@expo/vector-icons/Ionicons";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Typography } from "@/components/ui";
import { radius, spacing } from "@/constants/theme";
import { checkOnline, useOnline } from "@/lib/online";
import { makeStyles, useTheme } from "@/lib/theme";
import { word } from "@ration/shared/src/words";

/** Test builds (EXPO_PUBLIC_TEST_NUMBERS=on) show why the app could not reach RATION, for the developer. */
const SHOW_REASON = process.env.EXPO_PUBLIC_TEST_NUMBERS === "on";

/** "No internet": over every screen while the app cannot reach RATION; goes by itself once it can. */
export function OfflineBanner() {
  const styles = useStyles();
  const { colors: c } = useTheme();
  const online = useOnline((s) => s.online);
  const checking = useOnline((s) => s.checking);
  const reason = useOnline((s) => s.reason);
  const insets = useSafeAreaInsets();
  if (online) return null;
  return (
    <View pointerEvents="box-none" style={[styles.wrap, { top: insets.top + spacing.xs }]}>
      <View style={styles.banner} accessibilityRole="alert" accessibilityLiveRegion="polite">
        <Ionicons name="cloud-offline-outline" size={20} color={c.onPrimary} />
        <View style={{ flex: 1 }}>
          <Typography variant="label" weight="semibold" tone="onDark">{word("common.noInternetConnection")}</Typography>
          <Typography variant="caption" tone="onDark" style={{ opacity: 0.85 }}>{word("offlineBanner.yourCartIsSafe")}</Typography>
          {SHOW_REASON && reason ? <Typography variant="caption" tone="onDark" style={{ opacity: 0.7 }}>{word("common.testBuild")}{reason}</Typography> : null}
        </View>
        <Pressable onPress={() => void checkOnline()} disabled={checking} hitSlop={10} style={styles.retry} accessibilityRole="button" accessibilityLabel={word("common.tryAgain")} accessibilityState={{ busy: checking }}>
          {checking ? <ActivityIndicator size="small" color={c.onPrimary} /> : <Typography variant="label" weight="bold" tone="onDark">{word("common.retry")}</Typography>}
        </Pressable>
      </View>
    </View>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    wrap: { position: "absolute", left: spacing.md, right: spacing.md },
    banner: {
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.sm,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      borderRadius: radius.lg,
      // Deep green with white text in both looks (ink would turn light in dark).
      backgroundColor: c.primaryDark,
      shadowColor: c.shadow,
      shadowOpacity: 0.2,
      shadowRadius: 8,
      shadowOffset: { width: 0, height: 2 },
      elevation: 4,
    },
    retry: { minWidth: 48, minHeight: 36, alignItems: "center", justifyContent: "center" },
  }),
);
