import Ionicons from "@expo/vector-icons/Ionicons";
import { router } from "expo-router";
import { useEffect } from "react";
import { StyleSheet, View } from "react-native";

import { Button, Screen, Typography } from "@/components/ui";
import { spacing } from "@/constants/theme";
import { isNetworkError } from "@/lib/online";
import { makeStyles, useTheme } from "@/lib/theme";
import { word } from "@ration/shared/src/words";

/**
 * What the customer sees when a screen crashes (the root layout's error boundary): a plain
 * message, "Try again" and a way home, instead of a blank or red screen. The cart is on the phone,
 * so nothing is lost. The technical message shows only in development builds.
 */
export function ScreenError({ error, retry }: { error: Error; retry: () => Promise<void> }) {
  const styles = useStyles();
  const { colors: c } = useTheme();
  useEffect(() => {
    console.error("Screen crashed", error);
  }, [error]);
  const offline = isNetworkError(error);
  const home = () => {
    void retry().then(() => router.replace("/(tabs)"));
  };
  return (
    <Screen edges={["top", "bottom"]} style={styles.screen}>
      <View style={styles.body}>
        <Ionicons name={offline ? "cloud-offline-outline" : "alert-circle-outline"} size={52} color={c.primaryInk} />
        <Typography variant="title" center accessibilityRole="header">{offline ? word("common.noInternetConnection") : word("screenError.somethingWentWrong")}</Typography>
        <Typography tone="muted" center>
          {offline ? word("screenError.checkYourConnectionAnd") : word("screenError.sorryThisScreenRan")}
        </Typography>
        {__DEV__ ? <Typography variant="caption" tone="danger" center>{error.message}</Typography> : null}
        <Button title={word("common.tryAgain")} variant="accent" size="lg" fullWidth onPress={() => void retry()} />
        <Button title={word("screenError.goToTheShop")} variant="ghost" fullWidth onPress={home} />
      </View>
    </Screen>
  );
}

const useStyles = makeStyles((c, t) =>
  StyleSheet.create({
    screen: { justifyContent: "center" },
    body: { alignItems: "center", gap: spacing.md, padding: spacing.lg },
  }),
);
