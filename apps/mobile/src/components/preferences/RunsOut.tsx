import Ionicons from "@expo/vector-icons/Ionicons";
import { RUNS_OUT_TEXT, RUNS_OUT_TITLE } from "@ration/api";
import { View } from "react-native";

import { Typography } from "@/components/ui";
import { useWalletOn } from "@/lib/api/wallet";
import { useTheme } from "@/lib/theme";
import { word } from "@ration/shared/src/words";

/**
 * checkout build (0176, next-level review point 135): what happens when an item runs out while the
 * order is packed. Not a choice any more: the store always calls first (What RationMart remembers).
 */
export function RunsOut() {
  const { colors: c } = useTheme();
  const walletOn = useWalletOn();
  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Ionicons name="call-outline" size={20} color={c.primaryInk} />
        <Typography variant="heading" accessibilityRole="header" style={{ flex: 1 }}>{RUNS_OUT_TITLE}</Typography>
      </View>
      <Typography variant="caption" tone="muted">{RUNS_OUT_TEXT}</Typography>
      <Typography variant="caption" tone="muted">{word("preferences.moneyBackForMissing")}{walletOn ? word("preferences.orToYourRationmart") : ""}.</Typography>
    </View>
  );
}
