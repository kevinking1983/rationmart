import { router } from "expo-router";
import { useEffect } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";

import { Screen, Typography } from "@/components/ui";
import { makeStyles, useTheme } from "@/lib/theme";

/**
 * Deep-link landing for the photo page's way back (morning build, 0144). The browser session that
 * opened the photo page reads the link and closes; on Android the app can also receive the link
 * itself: step back to the round instead of jumping elsewhere.
 */
export default function MorningPhotoReturnScreen() {
  const s = useStyles();
  const { colors: c } = useTheme();
  useEffect(() => {
    if (router.canGoBack()) router.back();
    else router.replace("/(tabs)");
  }, []);
  return (
    <Screen>
      <View style={s.box} accessibilityLiveRegion="polite">
        <ActivityIndicator color={c.primaryInk} />
        <Typography variant="heading" center>Back from the photo</Typography>
      </View>
    </Screen>
  );
}

const useStyles = makeStyles((_c, t) =>
  StyleSheet.create({
    box: { flex: 1, alignItems: "center", justifyContent: "center", gap: t.space.md, padding: t.space.xl },
  }),
);
