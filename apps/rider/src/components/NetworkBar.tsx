import Ionicons from "@expo/vector-icons/Ionicons";
import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Typography } from "@/components/ui";
import { colors, radius, spacing } from "@/constants/theme";
import { useNetwork } from "@/lib/network";

/** A bar above the tabs while the internet is slow or off: taps go live and may not go through. */
export function NetworkBar() {
  const state = useNetwork((s) => s.state);
  const insets = useSafeAreaInsets();
  if (state === "ok") return null;
  const off = state === "offline";
  return (
    <View pointerEvents="none" style={[styles.bar, { bottom: insets.bottom + 64, backgroundColor: off ? colors.danger : colors.goldText }]} accessibilityLiveRegion="polite">
      <Ionicons name={off ? "cloud-offline" : "cellular"} size={18} color={colors.surface} />
      <Typography variant="label" style={{ color: colors.surface, flex: 1 }}>
        {off ? "No internet: your taps will not go through until it is back." : "Internet is slow: your taps may not go through."}
      </Typography>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { position: "absolute", left: spacing.md, right: spacing.md, flexDirection: "row", alignItems: "center", gap: spacing.sm, padding: spacing.md, borderRadius: radius.md },
});
