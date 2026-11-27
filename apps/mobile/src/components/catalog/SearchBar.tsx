import Ionicons from "@expo/vector-icons/Ionicons";
import { router } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";

import { Typography } from "@/components/ui";
import { colors, radius, spacing } from "@/constants/theme";
import { useAiFeature } from "@/lib/api/ai";
import { openWithLogin } from "@/lib/login";

/** Tappable search field on Home that opens the search screen; the microphone opens the shopping assistant. */
export function SearchBar() {
  const voice = useAiFeature("voice_order");
  return (
    <View style={styles.wrap}>
      <Pressable onPress={() => router.push("/search")} style={styles.bar} accessibilityRole="search" accessibilityLabel="Search for products">
        <Ionicons name="search" size={18} color={colors.textMuted} />
        <Typography tone="muted" style={{ flex: 1 }}>Search for atta, milk, chips…</Typography>
      </Pressable>
      {voice ? (
        <Pressable
          onPress={() => openWithLogin({ pathname: "/assistant", params: { listen: "1" } }, "Log in to talk to RationMart.")}
          style={styles.mic}
          accessibilityRole="button"
          accessibilityLabel="Talk to RationMart"
          accessibilityHint="Opens the shopping assistant and listens"
        >
          <Ionicons name="mic" size={24} color={colors.textOnPrimary} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginHorizontal: spacing.lg, marginBottom: spacing.md },
  bar: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    minHeight: 48,
    paddingHorizontal: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
  },
  mic: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center", backgroundColor: colors.primary },
});
