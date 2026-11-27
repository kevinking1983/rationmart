import Ionicons from "@expo/vector-icons/Ionicons";
import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Typography } from "@/components/ui";
import { useNetwork } from "@/lib/network";
import { makeStyles, useTheme } from "@/lib/theme";

/** A bar above the tabs while the internet is slow or off: taps go live and may not go through. */
export function NetworkBar() {
  const s = useStyles();
  const { colors: c } = useTheme();
  const state = useNetwork((st) => st.state);
  const insets = useSafeAreaInsets();
  if (state === "ok") return null;
  const off = state === "offline";
  // Red with white text when off; gold with dark ink when slow (the palette's pairs for those fills).
  const ink = off ? c.onPrimary : c.onGold;
  return (
    <View pointerEvents="none" style={[s.bar, { bottom: insets.bottom + 64, backgroundColor: off ? c.danger : c.gold }]} accessibilityLiveRegion="polite">
      <Ionicons name={off ? "cloud-offline" : "cellular"} size={18} color={ink} />
      <Typography variant="label" weight="bold" style={{ color: ink, flex: 1 }}>
        {off ? "No internet: your taps will not go through until it is back." : "Internet is slow: your taps may not go through."}
      </Typography>
    </View>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    bar: { position: "absolute", left: t.space.md, right: t.space.md, flexDirection: "row", alignItems: "center", gap: t.space.sm, padding: t.space.md, borderRadius: t.radius.card, shadowColor: c.shadow, shadowOpacity: 0.16, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 6 },
  }),
);
