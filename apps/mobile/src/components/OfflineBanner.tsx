import Ionicons from "@expo/vector-icons/Ionicons";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Typography } from "@/components/ui";
import { colors, radius, shadow, spacing } from "@/constants/theme";
import { checkOnline, useOnline } from "@/lib/online";

/** Test builds (EXPO_PUBLIC_TEST_NUMBERS=on) show why the app could not reach RATION, for the developer. */
const SHOW_REASON = process.env.EXPO_PUBLIC_TEST_NUMBERS === "on";

/** "No internet": over every screen while the app cannot reach RATION; goes by itself once it can. */
export function OfflineBanner() {
  const online = useOnline((s) => s.online);
  const checking = useOnline((s) => s.checking);
  const reason = useOnline((s) => s.reason);
  const insets = useSafeAreaInsets();
  if (online) return null;
  return (
    <View pointerEvents="box-none" style={[styles.wrap, { top: insets.top + spacing.xs }]}>
      <View style={styles.banner} accessibilityRole="alert" accessibilityLiveRegion="polite">
        <Ionicons name="cloud-offline-outline" size={20} color={colors.textOnDark} />
        <View style={{ flex: 1 }}>
          <Typography variant="label" weight="semibold" tone="onDark">No internet connection</Typography>
          <Typography variant="caption" tone="onDark" style={{ opacity: 0.85 }}>Your cart is safe. We will carry on when you are back online.</Typography>
          {SHOW_REASON && reason ? <Typography variant="caption" tone="onDark" style={{ opacity: 0.7 }}>Test build: {reason}</Typography> : null}
        </View>
        <Pressable onPress={() => void checkOnline()} disabled={checking} hitSlop={10} style={styles.retry} accessibilityRole="button" accessibilityLabel="Try again" accessibilityState={{ busy: checking }}>
          {checking ? <ActivityIndicator size="small" color={colors.textOnDark} /> : <Typography variant="label" weight="bold" tone="onDark">Retry</Typography>}
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: "absolute", left: spacing.md, right: spacing.md },
  banner: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.lg,
    backgroundColor: colors.text,
    ...shadow.card,
  },
  retry: { minWidth: 48, minHeight: 36, alignItems: "center", justifyContent: "center" },
});
