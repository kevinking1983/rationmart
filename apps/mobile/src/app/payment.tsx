import { router } from "expo-router";
import { useEffect } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";

import { Screen, Typography } from "@/components/ui";
import { makeStyles, useTheme } from "@/lib/theme";
import { word } from "@ration/shared/src/words";

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    box: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12, padding: 24 },
    ring: { width: t.fs(64), height: t.fs(64), borderRadius: t.fs(32), backgroundColor: c.mint, alignItems: "center", justifyContent: "center" },
  }),
);

/**
 * Deep-link landing for ration://payment. The mock checkout (open-source test stack) redirects
 * here; the browser session that opened it reads the URL and closes. On Android the app can also
 * receive the link: step back to where the customer was (checkout) instead of jumping to home.
 * For the moment it shows, it says what is happening (in the theme's colours, light or dark).
 */
export default function PaymentReturnScreen() {
  const s = useStyles();
  const { colors: c } = useTheme();
  useEffect(() => {
    if (router.canGoBack()) router.back();
    else router.replace("/(tabs)");
  }, []);
  return (
    <Screen edges={["top", "bottom"]}>
      <View style={s.box} accessibilityLiveRegion="polite">
        <View style={s.ring}><ActivityIndicator color={c.primaryInk} /></View>
        <Typography variant="heading" weight="heavy" center>{word("payment.backFromYourPayment")}</Typography>
        <Typography tone="muted" center>{word("payment.takingYouToYour")}</Typography>
      </View>
    </Screen>
  );
}
